// v2.1 sync — three-way merge of an item changed on two devices since they last agreed ("base").
// Rules (nothing is ever dropped silently):
//  • only one side changed a value            → take that side
//  • both sides changed objects               → merge field by field
//  • both sides changed lists of things with an `id` (meetings, conversations…) → merge item by item;
//    lists without ids (pen strokes, tags, messages) are merged as sets: additions from both sides are kept,
//    an element is removed only if one side removed it and the other did not touch it
//  • an item edited on one side and deleted on the other is KEPT (edit wins) and reported
//  • both sides changed the same plain value differently → the other device's value is used and BOTH values
//    are reported in `conflicts`, so the app can show them and offer "keep mine"
//  • time stamps (at, savedAt, updatedAt, openedAt) take the later value without a conflict
import { stableJson } from './synccrypto.js';

const TIME_KEYS = new Set(['at', 'savedAt', 'updatedAt', 'openedAt', 'syncedAt']);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const eq = (a, b) => a === b || stableJson(a) === stableJson(b);
const hasIds = (arr) => arr.length > 0 && arr.every((x) => isObj(x) && (typeof x.id === 'string' || typeof x.id === 'number'));

export function merge3(base, local, remote) {
  const conflicts = [];
  const value = m(base, local, remote, '', conflicts);
  return { value, conflicts };
}

function m(b, l, r, path, out) {
  if (eq(l, r)) return l;
  if (eq(b, l)) return r;
  if (eq(b, r)) return l;
  if (isObj(l) && isObj(r)) {
    const bb = isObj(b) ? b : {};
    const o = {};
    for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) {
      let v;
      if (TIME_KEYS.has(k) && typeof l[k] === 'number' && typeof r[k] === 'number') v = Math.max(l[k], r[k]);
      else v = m(bb[k], l[k], r[k], path + '/' + k, out);
      if (v !== undefined) o[k] = v;
    }
    return o;
  }
  if (Array.isArray(l) && Array.isArray(r)) {
    const bb = Array.isArray(b) ? b : [];
    if ((hasIds(l) || l.length === 0) && (hasIds(r) || r.length === 0) && (hasIds(bb) || bb.length === 0) && (l.length || r.length)) return byId(bb, l, r, path, out);
    return asSet(bb, l, r);
  }
  // the same plain value changed differently on both devices
  out.push({ path, local: l, remote: r });
  return r === undefined ? l : r;
}

function byId(b, l, r, path, out) {
  const key = (x) => String(x.id);
  const B = new Map(b.map((x) => [key(x), x])), Lm = new Map(l.map((x) => [key(x), x])), R = new Map(r.map((x) => [key(x), x]));
  const order = [...r.map(key), ...l.map(key).filter((k) => !R.has(k))];
  const res = [];
  for (const k of order) {
    const bx = B.get(k), lx = Lm.get(k), rx = R.get(k);
    if (lx && rx) res.push(m(bx, lx, rx, `${path}[${k}]`, out));
    else if (lx) {                          // missing on the other device
      if (!bx) res.push(lx);                // added here
      else if (!eq(bx, lx)) { res.push(lx); out.push({ path: `${path}[${k}]`, kind: 'kept-edited', local: lx, remote: undefined }); }
      // else: deleted there, untouched here → deleted
    } else if (rx) {
      if (!bx) res.push(rx);
      else if (!eq(bx, rx)) { res.push(rx); out.push({ path: `${path}[${k}]`, kind: 'kept-edited', local: undefined, remote: rx }); }
    }
  }
  return res;
}

function asSet(b, l, r) {
  const s = (x) => stableJson(x);
  const count = (arr) => { const c = new Map(); for (const x of arr) c.set(s(x), (c.get(s(x)) || 0) + 1); return c; };
  const B = count(b), L = count(l), R = count(r);
  const res = [];
  const used = new Map();
  const want = (k) => {
    const bn = B.get(k) || 0, dl = (L.get(k) || 0) - bn, dr = (R.get(k) || 0) - bn;
    // each side's change relative to base is applied; the same change made on both sides counts once
    const d = dl > 0 && dr > 0 ? Math.max(dl, dr) : dl < 0 && dr < 0 ? Math.min(dl, dr) : dl + dr;
    return Math.max(0, bn + d);
  };
  for (const x of [...r, ...l]) {
    const k = s(x), n = used.get(k) || 0;
    if (n < want(k)) { res.push(x); used.set(k, n + 1); }
  }
  return res;
}

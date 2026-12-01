// Handwritten annotations (Note Pen / ប៊ិចកត់ត្រា). Strokes are stored in
// normalised page coordinates, so they stay aligned with the document when
// zooming, scrolling or rotating. They never trigger AI requests and stay on
// the device (cleared with the document).

export class Annotations extends EventTarget {
  constructor() {
    super();
    this.byPage = new Map();   // page -> [{id, pts, style}]
    this.undoStack = [];
    this.redoStack = [];
    this.next = 1;
  }

  clear() {
    const pages = [...this.byPage.keys()];
    this.byPage.clear();
    this.undoStack = [];
    this.redoStack = [];
    this._changed(pages);
  }

  /** Plain data for saving (coordinates rounded to keep it small). */
  serialize() {
    const out = [];
    const r = (v) => Math.round(v * 1e5) / 1e5;
    // `w` (relative width of a point: pressure / tilt / speed) exists only on v1.7 pen strokes; older apps ignore it
    for (const l of this.byPage.values()) for (const a of l) out.push({ page: a.page, style: a.style, pts: a.pts.map((q) => (q.w === undefined ? { nx: r(q.nx), ny: r(q.ny) } : { nx: r(q.nx), ny: r(q.ny), w: q.w })) });
    return out;
  }
  /** Replace everything with saved strokes (undo history starts empty). */
  load(list) {
    const pages = new Set(this.byPage.keys());
    this.byPage.clear(); this.undoStack = []; this.redoStack = [];
    for (const a of list || []) { if (!a || !Array.isArray(a.pts) || a.pts.length < 1) continue; this._insert({ id: this.next++, page: a.page, pts: a.pts, style: a.style || {} }); pages.add(a.page); }
    this._changed([...pages]);
  }

  forPage(page) { return this.byPage.get(page) || []; }
  get count() { let n = 0; for (const a of this.byPage.values()) n += a.length; return n; }

  add(page, pts, style, token = 0) {
    if (pts.length < 2) pts = [pts[0], { ...pts[0], nx: pts[0].nx + 0.0005, ny: pts[0].ny + 0.0005 }]; // a dot
    const a = { id: this.next++, page, pts, style: { ...style, eraser: false }, token };
    this._insert(a);
    this.undoStack.push({ type: 'add', items: [a] });
    this.redoStack = [];
    this._changed([page]);
  }

  /** Take back a stroke that turned out to be the resting hand (palm rejection). Leaves no undo step. */
  retract(token) {
    for (const [page, l] of this.byPage) {
      const a = l.find((x) => x.token && x.token === token);
      if (!a) continue;
      this._remove(a);
      this.undoStack = this.undoStack.filter((op) => !(op.type === 'add' && op.items.length === 1 && op.items[0] === a));
      this._changed([page]);
      return true;
    }
    return false;
  }

  /** One drag of the eraser = one undo step, however many strokes it removes or cuts. */
  beginBatch() { this._batch = { type: 'edit', removed: [], added: [] }; }
  endBatch() {
    const b = this._batch;
    this._batch = null;
    if (!b || (!b.removed.length && !b.added.length)) return;
    // a piece that was created and erased again within the same drag never existed for undo
    const temp = b.added.filter((a) => b.removed.includes(a));
    b.added = b.added.filter((a) => !temp.includes(a)); b.removed = b.removed.filter((a) => !temp.includes(a));
    this.undoStack.push(b);
    this.redoStack = [];
  }
  _record(removed, added) {
    if (this._batch) { this._batch.removed.push(...removed); this._batch.added.push(...added); return; }
    this.undoStack.push(added.length ? { type: 'edit', removed, added } : { type: 'erase', items: removed });
    this.redoStack = [];
  }

  /** Remove every stroke on `page` that the eraser path touches. */
  erase(page, pts, pageAspect = 1.414, radius = 0.012) {
    const list = this.forPage(page);
    const hit = list.filter((a) => touches(a.pts, pts, pageAspect, radius + (a.style.highlighter ? a.style.width * 2 : a.style.width / 2)));
    if (!hit.length) return 0;
    this.byPage.set(page, list.filter((a) => !hit.includes(a)));
    this._record(hit, []);
    this._changed([page]);
    return hit.length;
  }

  /**
   * Precise eraser: removes only the part of each stroke under the eraser; what is left of the
   * stroke stays as one or two shorter strokes.
   */
  erasePartial(page, pts, pageAspect = 1.414, radius = 0.008) {
    const list = this.forPage(page);
    const removed = [], added = [];
    for (const a of list) {
      const r = radius + (a.style.highlighter ? a.style.width * 2 : a.style.width / 2);
      if (!touches(a.pts, pts, pageAspect, r)) continue;
      const r2 = r * r;
      const keep = a.pts.map((q) => { for (let i = 0; i < pts.length; i++) { const e0 = pts[i], e1 = pts[Math.min(i + 1, pts.length - 1)]; if (segDist2(q.nx, q.ny * pageAspect, e0.nx, e0.ny * pageAspect, e1.nx, e1.ny * pageAspect) <= r2) return false; } return true; });
      removed.push(a);
      let run = [];
      const flush = () => { if (run.length >= 2) added.push({ id: this.next++, page, pts: run, style: a.style, token: 0 }); run = []; };
      a.pts.forEach((q, i) => { if (keep[i]) run.push(q); else flush(); });
      flush();
    }
    if (!removed.length) return 0;
    this.byPage.set(page, list.filter((a) => !removed.includes(a)));
    for (const a of added) this._insert(a);
    this._record(removed, added);
    this._changed([page]);
    return removed.length;
  }

  undo() {
    const op = this.undoStack.pop();
    if (!op) return false;
    if (op.type === 'edit') { for (const a of op.added) this._remove(a); for (const a of op.removed) this._insert(a); }
    else if (op.type === 'add') for (const a of op.items) this._remove(a);
    else for (const a of op.items) this._insert(a);
    this.redoStack.push(op);
    this._changed((op.items || [...op.removed, ...op.added]).map((a) => a.page));
    return true;
  }

  redo() {
    const op = this.redoStack.pop();
    if (!op) return false;
    if (op.type === 'edit') { for (const a of op.removed) this._remove(a); for (const a of op.added) this._insert(a); }
    else if (op.type === 'add') for (const a of op.items) this._insert(a);
    else for (const a of op.items) this._remove(a);
    this.undoStack.push(op);
    this._changed((op.items || [...op.removed, ...op.added]).map((a) => a.page));
    return true;
  }

  _insert(a) {
    const l = this.byPage.get(a.page) || [];
    l.push(a);
    l.sort((x, y) => x.id - y.id);
    this.byPage.set(a.page, l);
  }

  _remove(a) {
    const l = this.byPage.get(a.page) || [];
    this.byPage.set(a.page, l.filter((x) => x.id !== a.id));
  }

  _changed(pages) { this.dispatchEvent(new CustomEvent('change', { detail: { pages: [...new Set(pages)] } })); }
}

/** Does stroke A come within `r` (page-width units) of path B? Height is scaled by the page aspect. */
export function touches(a, b, aspect, r) {
  const r2 = r * r;
  for (const p of b) {
    for (let i = 0; i < a.length; i++) {
      const q = a[i], q2 = a[Math.min(i + 1, a.length - 1)];
      if (segDist2(p.nx, p.ny * aspect, q.nx, q.ny * aspect, q2.nx, q2.ny * aspect) <= r2) return true;
    }
  }
  return false;
}

function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return x * x + y * y;
}

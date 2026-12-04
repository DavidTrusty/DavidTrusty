#!/usr/bin/env node
// Signed updates (v3.1) — release signing tool. Standard algorithms only: SHA-256 file hashes, ECDSA P-256 / SHA-256
// signature (WebCrypto, IEEE P1363 format), the same primitives the browser checks with.
//
//   node tools/sign-release.mjs --gen-key <dir>
//       Makes a new key pair: <dir>/release-private.jwk (KEEP OFFLINE — never commit, never upload to the server)
//       and <dir>/release-public.jwk. Paste the printed public key line into RELEASE_KEY in public/assets/js/update.js.
//
//   node tools/sign-release.mjs --key <private.jwk> [--public <dir>] [--out <dir>]
//       Hashes every program file listed in public/sw.js (the offline shell) plus sw.js itself and writes
//       release-manifest.json + release-manifest.sig into --out (default: public/). Run it on the owner's own computer
//       right before making the release ZIP. The page HTML ("./") is produced by PHP per request and is NOT covered.
//
//   node tools/sign-release.mjs --verify <dir> --pub <public.jwk> [--public <dir>]
//       Checks a manifest + signature against the files (used by tests and before uploading).
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto as crypto } from 'node:crypto';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PUB = path.resolve(opt('--public') || path.join(ROOT, 'public'));
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIG = { name: 'ECDSA', hash: 'SHA-256' };
const hex = (b) => Buffer.from(b).toString('hex');

/** The shell list and version exactly as the service worker declares them. */
export function shellOf(swText) {
  const v = swText.match(/const VERSION = 'mas-v([^']+)'/);
  const m = swText.match(/const SHELL = \[([\s\S]*?)\];/);
  if (!v || !m) throw new Error('sw.js: VERSION or SHELL not found');
  const files = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).filter((f) => f !== './');
  return { version: v[1], files };
}

export async function buildManifest(pubDir) {
  const swText = fs.readFileSync(path.join(pubDir, 'sw.js'), 'utf8');
  const { version, files } = shellOf(swText);
  const out = {};
  for (const f of ['sw.js', ...files]) {
    const p = path.join(pubDir, f.replace(/\?.*$/, ''));
    out[f] = hex(await crypto.subtle.digest('SHA-256', fs.readFileSync(p)));
  }
  return { app: 'ChandyDocument', format: 1, version, created: new Date().toISOString().slice(0, 19) + 'Z', files: out };
}

const readJwk = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

async function main() {
  if (opt('--gen-key')) {
    const dir = path.resolve(opt('--gen-key'));
    fs.mkdirSync(dir, { recursive: true });
    const kp = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
    const priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
    const pp = path.join(dir, 'release-private.jwk');
    fs.writeFileSync(pp, JSON.stringify(priv), { mode: 0o600 });
    fs.writeFileSync(path.join(dir, 'release-public.jwk'), JSON.stringify(pub));
    console.log('Private key (keep offline, never commit or upload): ' + pp);
    console.log("Public key for update.js:  var RELEASE_KEY = { kty: 'EC', crv: 'P-256', x: '" + pub.x + "', y: '" + pub.y + "' };");
    return;
  }
  if (opt('--key')) {
    const key = await crypto.subtle.importKey('jwk', readJwk(opt('--key')), ALG, false, ['sign']);
    const man = await buildManifest(PUB);
    const text = JSON.stringify(man, null, 1);
    const sig = await crypto.subtle.sign(SIG, key, new TextEncoder().encode(text));
    const out = path.resolve(opt('--out') || PUB);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'release-manifest.json'), text);
    fs.writeFileSync(path.join(out, 'release-manifest.sig'), Buffer.from(sig).toString('base64'));
    console.log(`Signed ${Object.keys(man.files).length} files for version ${man.version} → ${out}`);
    return;
  }
  if (opt('--verify')) {
    const dir = path.resolve(opt('--verify'));
    const key = await crypto.subtle.importKey('jwk', readJwk(opt('--pub')), ALG, false, ['verify']);
    const text = fs.readFileSync(path.join(dir, 'release-manifest.json'));
    const sig = Buffer.from(fs.readFileSync(path.join(dir, 'release-manifest.sig'), 'utf8'), 'base64');
    if (!(await crypto.subtle.verify(SIG, key, sig, text))) { console.log('BAD SIGNATURE'); process.exit(2); }
    const man = JSON.parse(text);
    const now = await buildManifest(PUB);
    const diff = Object.keys(man.files).filter((f) => man.files[f] !== now.files[f]);
    const missing = Object.keys(now.files).filter((f) => !(f in man.files));
    if (diff.length || missing.length || man.version !== now.version) { console.log('MISMATCH', JSON.stringify({ diff, missing, version: [man.version, now.version] })); process.exit(3); }
    console.log(`OK: signature valid, ${diff.length} differences, version ${man.version}`);
    return;
  }
  console.log('Usage: --gen-key <dir> | --key <private.jwk> [--out <dir>] | --verify <dir> --pub <public.jwk>');
  process.exit(1);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main().catch((e) => { console.error(e.message); process.exit(1); });

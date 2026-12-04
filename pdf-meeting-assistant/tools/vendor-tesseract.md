# On-device OCR engine — vendored files (v2.2)

`public/assets/vendor/tesseract/` holds **unmodified** copies of these published npm packages (downloaded from the
npm registry on 2026-12-04, checked by SHA-256 below). They are served from this site only; the app never loads
them from a CDN (`ocr.js` sets `workerPath`, `corePath`, `langPath` to these local files and `workerBlobURL: false`).

| File | Package | Licence |
|---|---|---|
| `tesseract.esm.min.js`, `worker.min.js` (+ `*.LICENSE.txt`) | `tesseract.js@7.0.0` (`dist/`) | Apache-2.0 — `LICENSE-tesseract.js-Apache-2.0.md` |
| `core/tesseract-core-lstm.wasm.js`, `core/tesseract-core-simd-lstm.wasm.js`, `core/tesseract-core-relaxedsimd-lstm.wasm.js` | `tesseract.js-core@7.0.0` | Apache-2.0 — `LICENSE-tesseract.js-core-Apache-2.0.txt` |
| `lang/khm.traineddata.gz` | `@tesseract.js-data/khm@1.0.0` (`4.0.0_best_int/`) | package MIT; the trained data is Tesseract's `tessdata_best` (Apache-2.0) |
| `lang/eng.traineddata.gz` | `@tesseract.js-data/eng@1.0.0` (`4.0.0_best_int/`) | as above |

The engine picks one of the three `core` builds by the device's WebAssembly support (relaxed SIMD → SIMD → plain), so
all three are needed; a device downloads only one (~3.9 MB) plus the two language files (~4 MB). Nothing is
downloaded until OCR is switched on in Settings. The service worker keeps them in the cache
`mas-ocr-tesseract-7.0.0`, which survives app updates (rename it if these files are ever replaced).

```
eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680  core/tesseract-core-lstm.wasm.js
861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3  core/tesseract-core-relaxedsimd-lstm.wasm.js
c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38  core/tesseract-core-simd-lstm.wasm.js
45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91  lang/eng.traineddata.gz
f3aab6301b2570ee7cd6cd051094e1c4f075a0a7eeeb4ff111e7e67a9bc012c9  lang/khm.traineddata.gz
64871d76c75609fd5413b88a8171e2ef40deedd77d5875ba23df104b2d05eb29  tesseract.esm.min.js
576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d  worker.min.js
```

## Hosting notes

- `.gz` files: the worker checks the gzip magic bytes itself, so it works whether or not the server adds
  `Content-Encoding: gzip`.
- `.wasm.js` files are JavaScript with the WebAssembly embedded; no `.wasm` MIME type is needed on the server.
- The worker is a normal script file from this site, allowed by the existing CSP (`worker-src 'self' blob:`; static
  files carry no CSP of their own, as for the HEIC worker).

## Updating

Download the same three package names at the new version, copy the same files, update the checksums above, the
version in `sw.js` `OCR_CACHE`, and re-run `tests/e2e-ocr.cjs` on Chromium and WebKit.

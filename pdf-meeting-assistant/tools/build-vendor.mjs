// Rebuilds the self-hosted vendor bundles. Usage:
//   cd <dir with node_modules containing docx-preview@0.3.5 jszip@3.10.1 cfb@1.2.2 libheif-js@1.18.2 esbuild>
//   node <repo>/tools/build-vendor.mjs <repo>
import path from 'node:path';
import { createRequire } from 'node:module';
const repo = path.resolve(process.argv[2] || '.');
const require = createRequire(path.join(process.cwd(), 'package.json'));
const esbuild = require('esbuild');
const common = { bundle: true, format: 'esm', minify: true, target: ['safari15', 'chrome100'], legalComments: 'eof', nodePaths: [path.join(process.cwd(), 'node_modules')], charset: 'ascii' };
await esbuild.build({ ...common, entryPoints: [path.join(repo, 'tools/vendor-doclibs.js')], outfile: path.join(repo, 'public/assets/vendor/doclibs/doclibs.min.js') });
import fs from 'node:fs';
fs.copyFileSync(path.join(process.cwd(), 'node_modules/libheif-js/libheif-wasm/libheif-bundle.js'), path.join(repo, 'public/assets/vendor/heic/libheif-bundle.js'));
console.log('vendor bundles built');

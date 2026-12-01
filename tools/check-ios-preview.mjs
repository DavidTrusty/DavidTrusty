#!/usr/bin/env node
/**
 * Preflight for the private iPhone preview (EAS internal distribution + EAS Update).
 *   npm run preview:check
 * Reads local files only. It never contacts Expo, Apple or the network, and changes nothing.
 * See IPHONE_PREVIEW.md.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mobile = join(root, 'apps', 'mobile');
const results = [];
const ok = (msg) => results.push(['OK  ', msg]);
const fix = (msg, how) => results.push(['FIX ', `${msg}\n        → ${how}`]);
const note = (msg) => results.push(['NOTE', msg]);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

// Node
const [major, minor] = process.versions.node.split('.').map(Number);
if (major > 20 || (major === 20 && minor >= 19)) ok(`Node.js ${process.versions.node}`);
else fix(`Node.js ${process.versions.node} is too old`, 'Install the Node.js LTS from nodejs.org, then run npm install again.');

// Git (EAS Build uploads the files that git knows about)
const git = spawnSync('git', ['--version'], { encoding: 'utf8' });
if (git.status !== 0) fix('Git is not installed', 'Install "Git for Windows" from git-scm.com (default options), then open a NEW Command Prompt.');
else if (!existsSync(join(root, '.git'))) fix('This folder is not a git checkout', 'Follow IPHONE_PREVIEW.md Part B (clone the project with git) so EAS can upload it.');
else {
  ok(git.stdout.trim());
  const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  if (dirty) note('You have uncommitted changes. EAS Build only uploads committed files; EAS Update bundles what is on disk.');
}

// Dependencies
if (existsSync(join(root, 'node_modules', 'expo-updates', 'package.json'))) ok(`expo-updates ${readJson(join(root, 'node_modules', 'expo-updates', 'package.json')).version} installed`);
else fix('expo-updates is not installed', 'Run:  npm install');

// app.json
const app = readJson(join(mobile, 'app.json')).expo;
const projectId = app.extra?.eas?.projectId;
if (projectId) ok(`EAS project linked (${projectId})`);
else fix('The app is not linked to your Expo project yet', 'In apps\\mobile run:  eas init');
const url = app.updates?.url;
if (projectId && url === `https://u.expo.dev/${projectId}`) ok(`EAS Update URL ${url}`);
else fix('EAS Update is not configured', 'In apps\\mobile run:  eas update:configure   (after eas init)');
if (app.updates?.enabled === false) fix('updates.enabled is false in app.json', 'Set "enabled": true under "updates".');
const runtime = typeof app.runtimeVersion === 'string' ? app.runtimeVersion : app.runtimeVersion?.policy ? `policy:${app.runtimeVersion.policy}` : null;
if (runtime) ok(`Runtime version ${runtime} (app version ${app.version})`);
else fix('No runtimeVersion in app.json', 'Add  "runtimeVersion": "preview-1"  to app.json.');
if (app.ios?.bundleIdentifier) ok(`iOS bundle identifier ${app.ios.bundleIdentifier}`);
else fix('No iOS bundle identifier', 'Add ios.bundleIdentifier to app.json.');

// eas.json
const eas = readJson(join(mobile, 'eas.json'));
const preview = eas.build?.preview ?? {};
if (preview.distribution === 'internal' && preview.channel === 'preview' && preview.ios?.simulator !== true) ok('eas.json "preview" profile: internal distribution, channel "preview", real device');
else fix('eas.json "preview" profile is not set up for internal iPhone builds', 'Restore apps\\mobile\\eas.json from the project.');

// API address baked into bundles (the in-app setting still wins, but warn)
const envFile = join(mobile, '.env');
if (existsSync(envFile) && /^EXPO_PUBLIC_API_URL=\S+/m.test(readFileSync(envFile, 'utf8'))) {
  note('apps\\mobile\\.env sets EXPO_PUBLIC_API_URL. It is built into every update; an address saved in the app still takes priority.');
}

// LAN address to type into the app
const lan = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
note(lan.length ? `Server address to type in the app: ${lan[0]}:4000${lan.length > 1 ? `  (other addresses: ${lan.slice(1).join(', ')})` : ''}` : 'No Wi-Fi/LAN address found on this computer.');

console.log('\nKH GoPay — iPhone preview check (demo mode only; nothing is uploaded by this check)\n');
for (const [tag, msg] of results) console.log(`  ${tag} ${msg}`);
const failed = results.filter(([t]) => t === 'FIX ').length;
console.log(failed ? `\n${failed} item(s) to fix before building. See IPHONE_PREVIEW.md.\n` : '\nReady for:  eas build --profile preview --platform ios\n');
process.exit(failed ? 1 : 0);

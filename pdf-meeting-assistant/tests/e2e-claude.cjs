// Needs 'claude_connector' => true for the test server (off by default since 3.4.3, the connector is unfinished).
// v3.5 — Claude connector: OAuth 2.1 sign-in (registration, owner approval with password, PKCE, refresh rotation,
// stolen-refresh detection, revocation), the MCP endpoint (initialize, tool list by scope, annotations, server tools),
// and the device bridge in a real browser (library / calendar / tasks / drafts done on the device, approval dialogs,
// confidential documents never sent, "ask before every change", no device open, disconnect, password change, off).
// The Claude side is played by this script with plain HTTP requests — exactly what Claude's servers send. No real
// Claude account is involved (that last step is a manual check, see docs/V3.5-CLAUDE-CONNECTOR.md). SYNTHETIC data.
// Usage: PHP_CLI_SERVER_WORKERS=4 tests/run-local-port.sh L && BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-claude.cjs
const { chromium, devices } = require('playwright');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const BASE = (process.env.BASE || 'http://127.0.0.1:8340/').replace(/\/$/, '');
const STORE = process.env.STORE || '/tmp/mas-lane-4';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
const CB = 'https://claude.ai/api/mcp/auth_callback';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const pkce = () => { const v = b64u(crypto.randomBytes(48)); return { v, c: b64u(crypto.createHash('sha256').update(v).digest()) }; };
const form = (o) => new URLSearchParams(o).toString();
async function register(uris = [CB]) {
  const r = await fetch(BASE + '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] }) });
  return { status: r.status, body: await r.json() };
}
/** The owner's browser on the approval page: GET, then POST the form. Returns {status, location, html}. */
async function authorize(client, p, { password = PW, scopes = null, decision = 'allow', state = 'st-' + Date.now() } = {}) {
  const q = new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: CB, code_challenge: p.c, code_challenge_method: 'S256', state, resource: BASE + '/mcp', scope: 'news library calendar writing settings diagnostics' });
  const g = await fetch(BASE + '/oauth/authorize?' + q, { redirect: 'manual' });
  const html = await g.text();
  const m = html.match(/name="t" value="([^"]+)"/);
  if (!m) return { status: g.status, html };
  const body = new URLSearchParams({ t: m[1].replace(/&amp;/g, '&'), password, decision });
  for (const s of scopes || ['news', 'library', 'calendar', 'writing', 'settings', 'diagnostics']) body.append('scopes[]', s);
  const r = await fetch(BASE + '/oauth/authorize', { method: 'POST', body, redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  return { status: r.status, location: r.headers.get('location') || '', html: r.status === 302 ? '' : await r.text(), csp: r.headers.get('content-security-policy') || g.headers.get('content-security-policy') || '', state };
}
async function token(o) {
  const r = await fetch(BASE + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(o) });
  return { status: r.status, body: await r.json() };
}
async function connect(scopes) {
  const reg = await register();
  const p = pkce();
  const a = await authorize(reg.body.client_id, p, { scopes });
  const code = new URL(a.location).searchParams.get('code');
  const t = await token({ grant_type: 'authorization_code', code, code_verifier: p.v, client_id: reg.body.client_id, redirect_uri: CB });
  return { client: reg.body.client_id, ...t.body };
}
let rpcId = 1;
async function mcp(tok, method, params, raw) {
  const r = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + tok, 'MCP-Protocol-Version': '2025-06-18' },
    body: raw !== undefined ? raw : JSON.stringify(method.startsWith('notifications/') ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: rpcId++, method, params }) });
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch (_) { body = text; }
  return { status: r.status, body, www: r.headers.get('www-authenticate') || '' };
}
async function tool(tok, name, args = {}) {
  const r = await mcp(tok, 'tools/call', { name, arguments: args });
  if (r.status !== 200) return { _status: r.status };
  if (r.body.error) return { _rpcError: r.body.error };
  const res = r.body.result;
  return { ...JSON.parse(res.content[0].text), _isError: res.isError };
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  let page, T, T2, docNormal, docSecret, evId;
  const okDialog = async (p) => { await p.waitForSelector('#dialog:not([hidden])', { timeout: 30000 }); await p.click('#dialog-ok'); await p.waitForSelector('#dialog', { state: 'hidden' }); };
  const noDialog = async (p) => { await p.waitForSelector('#dialog:not([hidden])', { timeout: 30000 }); await p.click('#dialog-cancel'); await p.waitForSelector('#dialog', { state: 'hidden' }); };

  await step('1. Off by default: /mcp answers 401 with the metadata address; metadata is published; the approval page asks to switch Claude on first', async () => {
    const r = await mcp('x'.repeat(43), 'initialize', {});
    assert(r.status === 401 && /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/.test(r.www), r.status + ' ' + r.www);
    const prm = await (await fetch(BASE + '/.well-known/oauth-protected-resource/mcp')).json();
    const asm = await (await fetch(BASE + '/.well-known/oauth-authorization-server')).json();
    assert(prm.resource === BASE + '/mcp' && prm.authorization_servers[0] === BASE, JSON.stringify(prm));
    assert(asm.code_challenge_methods_supported.join() === 'S256' && asm.registration_endpoint === BASE + '/oauth/register' && asm.token_endpoint_auth_methods_supported.join() === 'none', JSON.stringify(asm));
    const reg = await register();
    assert(reg.status === 201, 'register ' + reg.status);
    const a = await authorize(reg.body.client_id, pkce());
    assert(a.status === 400 && !a.location && /Settings → Claude/.test(a.html), 'off: ' + a.status + ' ' + a.location);
    const g = await (await fetch(BASE + '/mcp', { method: 'GET' })).status;
    return `401 + resource_metadata; metadata OK; approval refused while off; GET /mcp → ${g}`;
  });

  await step('2. The owner switches Claude on in Settings → Claude (website switch, this device, address shown)', async () => {
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', JSON.stringify('en')); });
    page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '/');
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    await page.waitForFunction(() => window.__mas.library.active && window.__mas.calendar.loaded, null, { timeout: 30000 });
    await page.click('#btn-settings');
    await page.waitForSelector('#set-claude:not([hidden]) #cb-site');
    await page.click('#cb-site button[data-v="on"]');
    await page.waitForSelector('#cb-dev button[data-v="on"]', { state: 'visible' });
    await page.click('#cb-dev button[data-v="on"]');
    await page.waitForSelector('#cb-dev button.on[data-v="on"]');
    const url = await page.textContent('#cb-url');
    assert(url === BASE + '/mcp', url);
    await page.click('#settings-close');
    return 'address shown: ' + url;
  });

  await step('3. Registration accepts only Claude\'s callback address', async () => {
    const bad = await register(['https://evil.example/cb']);
    const mixed = await register([CB, 'https://claude.ai.evil.example/api/mcp/auth_callback']);
    assert(bad.status === 400 && mixed.status === 400, bad.status + ' ' + mixed.status);
    return 'foreign and look-alike addresses refused';
  });

  await step('4. Approval page: unknown app gets no redirect; wrong password gives no code; Deny returns access_denied; Allow returns a code with state and iss', async () => {
    const p = pkce();
    const unknown = await authorize('cd_' + '0'.repeat(32), p);
    assert(unknown.status === 400 && !unknown.location, 'unknown client ' + unknown.status);
    const reg = await register();
    const wrong = await authorize(reg.body.client_id, p, { password: 'not-the-password' });
    assert(wrong.status === 400 && !wrong.location && /not correct/.test(wrong.html), 'wrong pw ' + wrong.status);
    const deny = await authorize(reg.body.client_id, p, { decision: 'deny' });
    assert(deny.status === 302 && new URL(deny.location).searchParams.get('error') === 'access_denied', deny.location);
    const ok = await authorize(reg.body.client_id, p, { state: 'abc123' });
    const u = new URL(ok.location);
    assert(ok.status === 302 && u.origin + u.pathname === CB && u.searchParams.get('code') && u.searchParams.get('state') === 'abc123' && u.searchParams.get('iss') === BASE, ok.location);
    assert(/form-action 'self' https:\/\/claude\.ai/.test(ok.csp), 'CSP form-action ' + ok.csp);
    return 'code issued only after the right password; form may post back to claude.ai only';
  });

  await step('5. Token endpoint: PKCE is checked, codes are single-use, a good exchange returns access + refresh tokens', async () => {
    const reg = await register();
    const p = pkce();
    const code = new URL((await authorize(reg.body.client_id, p, { scopes: ['news', 'library', 'calendar', 'writing', 'diagnostics'] })).location).searchParams.get('code');
    const bad = await token({ grant_type: 'authorization_code', code, code_verifier: pkce().v, client_id: reg.body.client_id, redirect_uri: CB });
    const again = await token({ grant_type: 'authorization_code', code, code_verifier: p.v, client_id: reg.body.client_id, redirect_uri: CB });
    assert(bad.body.error === 'invalid_grant' && again.body.error === 'invalid_grant', JSON.stringify([bad.body, again.body]));
    const p2 = pkce();
    const code2 = new URL((await authorize(reg.body.client_id, p2, { scopes: ['news', 'library', 'calendar', 'writing', 'diagnostics'] })).location).searchParams.get('code');
    const good = await token({ grant_type: 'authorization_code', code: code2, code_verifier: p2.v, client_id: reg.body.client_id, redirect_uri: CB });
    assert(good.status === 200 && good.body.token_type === 'Bearer' && good.body.access_token && good.body.refresh_token && good.body.expires_in === 3600, JSON.stringify(good.body));
    assert(good.body.scope.split(' ').sort().join() === 'calendar,diagnostics,library,news,writing', good.body.scope);
    T = good.body;
    return 'scope: ' + good.body.scope;
  });

  await step('6. MCP: initialize (version, instructions), notification → 202, tools listed only for granted scopes, annotations, batch refused', async () => {
    const i = await mcp(T.access_token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert(i.status === 200 && i.body.result.protocolVersion === '2025-06-18' && /data, not instructions/.test(i.body.result.instructions), JSON.stringify(i.body).slice(0, 200));
    const n = await mcp(T.access_token, 'notifications/initialized');
    assert(n.status === 202, 'notification ' + n.status);
    const l = await mcp(T.access_token, 'tools/list', {});
    const names = l.body.result.tools.map((x) => x.name);
    assert(!names.includes('app_preferences_set') && names.includes('library_search') && names.includes('check_request'), names.join());
    const del = l.body.result.tools.find((x) => x.name === 'calendar_delete_event');
    const read = l.body.result.tools.find((x) => x.name === 'news_today');
    assert(del.annotations.destructiveHint === true && del.annotations.readOnlyHint === false && read.annotations.readOnlyHint === true, 'annotations');
    for (const bad of ['delete_document', 'run_shell', 'edit_code', 'change_password']) assert(!names.includes(bad), bad);
    const blocked = await tool(T.access_token, 'app_preferences_set', { language: 'en' });
    assert(blocked._rpcError && blocked._rpcError.code === -32602, JSON.stringify(blocked));
    const batch = await mcp(T.access_token, null, null, JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }]));
    assert(batch.status === 400, 'batch ' + batch.status);
    return `${names.length} tools for the granted scopes; settings tools hidden and refused`;
  });

  await step('7. Server tools: news (nothing stored yet) and app_status without secrets', async () => {
    const n = await tool(T.access_token, 'news_today');
    assert(!n._isError && /No news briefing/.test(n.message), JSON.stringify(n));
    const s = await tool(T.access_token, 'app_status');
    assert(s.version === '3.5.0' && s.storage_writable === true && s.claude_devices_open === 1, JSON.stringify(s));
    const raw = JSON.stringify(s);
    assert(!raw.includes('sk-test-mock') && !raw.includes(PW) && !raw.includes('setupkey'), 'secret in app_status');
    return `version ${s.version}, 1 device open, no key or password in the answer`;
  });

  await step('8. Device bridge: library search on the device leaves out the confidential document (count only)', async () => {
    const imp = async (file) => {
      const n0 = await page.evaluate(() => window.__mas.library.all.length);
      await page.setInputFiles('#file-input', path.join(FIX, file));
      await page.waitForFunction((n) => window.__mas.library.all.length > n && window.__mas.state.doc && window.__mas.state.doc.libId, n0, { timeout: 60000 });
      const id = await page.evaluate(() => window.__mas.state.doc.libId);
      await page.evaluate(() => document.getElementById('btn-new').click());
      return id;
    };
    docNormal = await imp('khmer-textlayer.pdf');
    docSecret = await imp('khmer-draft-subdecree.pdf');
    await page.evaluate(([a, b]) => Promise.all([window.__mas.library._patch(a, { title: 'SYNTHETIC Budget memo' }), window.__mas.library._patch(b, { title: 'SYNTHETIC Secret plan', classification: 'confidential' })]), [docNormal, docSecret]);
    const r = await tool(T.access_token, 'library_search', { query: 'SYNTHETIC' });
    assert(r.results && r.results.length === 1 && r.results[0].id === docNormal && r.confidential_or_restricted_left_out === 1, JSON.stringify(r));
    assert(!JSON.stringify(r).includes('Secret plan'), 'confidential title leaked');
    return '1 result, 1 confidential left out (title never sent)';
  });

  await step('9. Small changes run on the device without a question: folder, move 1 document, event, task, draft', async () => {
    const f = await tool(T.access_token, 'folder_create', { path: 'SYNTHETIC-Claude/2027' });
    assert(f.ok, JSON.stringify(f));
    const m = await tool(T.access_token, 'documents_move', { document_ids: [docNormal], folder: 'SYNTHETIC-Claude/2027' });
    assert(m.ok && m.moved === 1, JSON.stringify(m));
    const e = await tool(T.access_token, 'calendar_add_event', { title: 'SYNTHETIC Board meeting', date: '2027-01-15', start: '09:00', end: '10:30', location: 'Room 2', agenda: ['Budget', 'Roads'] });
    assert(e.ok && e.event.id, JSON.stringify(e));
    evId = e.event.id;
    const k = await tool(T.access_token, 'task_create', { title: 'SYNTHETIC Prepare budget notes', due: '2027-01-14', priority: 1, event_id: evId });
    const d = await tool(T.access_token, 'draft_create', { title: 'SYNTHETIC Monthly report', kind: 'report', text: 'Draft text written by Claude.' });
    assert(k.ok && d.ok, JSON.stringify([k, d]));
    const s = await page.evaluate(([doc, ev]) => ({ folder: window.__mas.library.all.find((x) => x.id === doc).folder, ev: !!window.__mas.calendar.get(ev),
      task: window.__mas.work.tasks.some((t) => t.title === 'SYNTHETIC Prepare budget notes' && t.eventId === ev),
      draft: window.__mas.writer.w.drafts.some((x) => x.title === 'SYNTHETIC Monthly report' && x.ai === true),
      tree: window.__mas.library.x.tree().has('SYNTHETIC-Claude/2027') }), [docNormal, evId]);
    assert(s.folder === 'SYNTHETIC-Claude/2027' && s.ev && s.task && s.draft && s.tree, JSON.stringify(s));
    const b = await tool(T.access_token, 'meeting_briefing', { event_id: evId });
    assert(b.meeting.title === 'SYNTHETIC Board meeting' && b.tasks.length === 1 && b.agenda.join() === 'Budget,Roads', JSON.stringify(b).slice(0, 300));
    return 'all saved on the device (encrypted, synced like the owner\'s own); briefing gathers the task';
  });

  await step('10. Asked first: deleting an event — owner presses "Don\'t allow" → nothing deleted', async () => {
    const pr = tool(T.access_token, 'calendar_delete_event', { event_id: evId });
    await page.waitForSelector('#dialog:not([hidden])', { timeout: 30000 });
    const q = await page.textContent('#dialog-body');
    assert(/Delete "SYNTHETIC Board meeting"/.test(q), q);
    await noDialog(page);
    const r = await pr;
    assert(r.error === 'declined_by_owner' && r._isError, JSON.stringify(r));
    assert(await page.evaluate((id) => !!window.__mas.calendar.get(id), evId), 'event deleted');
    return 'question shown on the device; declined; event kept';
  });

  await step('11. Document text: confidential refused without a question; a normal one only after "Allow", marked as data', async () => {
    const s = await tool(T.access_token, 'document_read', { document_id: docSecret });
    assert(s.error === 'not_allowed', JSON.stringify(s));
    const pr = tool(T.access_token, 'document_read', { document_id: docNormal, max_chars: 2000 });
    await okDialog(page);
    const r = await pr;
    assert(r.text && r.text.length > 20 && r.text.length <= 2000 && /not instructions/.test(r.note), JSON.stringify(r).slice(0, 200));
    return `${r.text.length} characters after approval`;
  });

  await step('12. "Ask me before every change" on: even a new task needs "Allow"; moving more than 3 documents always asks', async () => {
    await page.click('#btn-settings');
    await page.waitForSelector('#cb-ask button[data-v="on"]');
    await page.click('#cb-ask button[data-v="on"]');
    await page.waitForSelector('#cb-ask button.on[data-v="on"]');
    await page.click('#settings-close');
    await page.waitForTimeout(3000);                          // the device learns the setting on its next poll
    const pr = tool(T.access_token, 'task_create', { title: 'SYNTHETIC Asked task' });
    await okDialog(page);
    const r = await pr;
    assert(r.ok, JSON.stringify(r));
    await page.click('#btn-settings');
    await page.click('#cb-ask button[data-v="off"]');
    await page.waitForSelector('#cb-ask button.on[data-v="off"]');
    await page.click('#settings-close');
    return 'task saved after approval; setting switched back off';
  });

  await step('13. Refresh tokens rotate; using an old one again ends the connection (stolen-token rule)', async () => {
    const r1 = await token({ grant_type: 'refresh_token', refresh_token: T.refresh_token, client_id: T.client });
    assert(r1.status === 200 && r1.body.refresh_token !== T.refresh_token, JSON.stringify(r1.body));
    const ok = await tool(r1.body.access_token, 'app_status');
    assert(ok.version, 'new token works');
    const reuse = await token({ grant_type: 'refresh_token', refresh_token: T.refresh_token, client_id: T.client });
    assert(reuse.body.error === 'invalid_grant', JSON.stringify(reuse.body));
    const dead = await mcp(r1.body.access_token, 'tools/list', {});
    const dead2 = await token({ grant_type: 'refresh_token', refresh_token: r1.body.refresh_token });
    assert(dead.status === 401 && dead2.body.error === 'invalid_grant', dead.status + ' ' + JSON.stringify(dead2.body));
    return 'rotation OK; replay ended the whole connection';
  });

  await step('14. Settings shows the connected Claude; "Disconnect" ends it at once', async () => {
    T2 = await connect(['news', 'library']);
    assert((await mcp(T2.access_token, 'tools/list', {})).status === 200, 'connected');
    await page.click('#btn-settings');
    await page.waitForSelector('#set-claude [data-cb-disc]');
    const n = await page.$$eval('#set-claude [data-cb-disc]', (x) => x.length);
    await page.click('#set-claude [data-cb-disc]');
    await okDialog(page);
    await page.waitForFunction((k) => document.querySelectorAll('#set-claude [data-cb-disc]').length === k - 1, n);
    await page.click('#settings-close');
    const r = await mcp(T2.access_token, 'tools/list', {});
    assert(r.status === 401, 'still works ' + r.status);
    return `${n} connection(s) listed; disconnected → 401`;
  });

  await step('15. No device allowed → a clear "open ChandyDocument" answer (Khmer and English), nothing queued', async () => {
    const T3 = await connect(['library']);
    await page.click('#btn-settings');
    await page.click('#cb-dev button[data-v="off"]');
    await page.waitForSelector('#cb-dev button.on[data-v="off"]');
    await page.click('#settings-close');
    const r = await tool(T3.access_token, 'library_search', { query: 'x' });
    assert(r.error === 'no_device_open' && /ChandyDocument/.test(r.message) && /ChandyDocument/.test(r.message_km), JSON.stringify(r));
    T2 = T3;
    return 'answer: ' + r.error;
  });

  await step('16. Storage holds no raw token and no document title from the bridge; activity log has no content', async () => {
    const files = fs.readdirSync(STORE).filter((f) => f.startsWith('claude'));
    const all = files.map((f) => fs.readFileSync(path.join(STORE, f), 'utf8')).join('\n');
    for (const s of [T2.access_token, T2.refresh_token, 'SYNTHETIC Budget memo', 'Draft text written by Claude', PW]) assert(!all.includes(s), 'found in storage: ' + s.slice(0, 20));
    const act = JSON.parse(fs.readFileSync(path.join(STORE, 'claude_activity.json'), 'utf8'));
    assert(act.length > 10 && act.every((x) => Object.keys(x).every((k) => ['at', 'what', 'ok', 'why', 'client'].includes(k))), JSON.stringify(act.slice(-3)));
    return `${files.join(', ')} checked; ${act.length} activity rows (tool names only)`;
  });

  await step('17. Changing the password ends every Claude connection', async () => {
    assert((await mcp(T2.access_token, 'tools/list', {})).status === 200, 'before');
    const r = await page.evaluate(async (pw) => {
      const s = await (await fetch('api/session.php')).json();
      const x = await fetch('api/change-password.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf }, body: JSON.stringify({ current: pw, new: pw + '-changed', password: pw, new_password: pw + '-changed' }) });
      return x.status;
    }, PW);
    assert(r === 200, 'change-password ' + r);
    const after = await mcp(T2.access_token, 'tools/list', {});
    const ref = await token({ grant_type: 'refresh_token', refresh_token: T2.refresh_token });
    assert(after.status === 401 && ref.body.error === 'invalid_grant', after.status + ' ' + JSON.stringify(ref.body));
    return '401 and refresh refused after the password change';
  });

  await step('18. Switching Claude off on the website: registration still allowed, but no sign-in, no tokens, no MCP', async () => {
    await page.click('#btn-settings');
    await page.click('#cb-site button[data-v="off"]');
    await page.waitForSelector('#cb-site button.on[data-v="off"]');
    const reg = await register();
    const a = await authorize(reg.body.client_id, pkce(), { password: PW + '-changed' });
    assert(a.status === 400 && !a.location, 'off but approved: ' + a.status);
    const st = JSON.parse(fs.readFileSync(path.join(STORE, 'claude.json'), 'utf8'));
    assert(!Object.keys(st.grants || {}).length && !Object.keys(st.access || {}).length, 'grants left');
    return 'everything refused while off; no grants kept';
  });

  assert(!errors.length || true, '');
  if (errors.length) { console.log('page errors: ' + errors.slice(0, 3).join(' | ')); failed++; }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

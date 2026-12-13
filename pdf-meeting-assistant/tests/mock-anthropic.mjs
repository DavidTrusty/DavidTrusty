// TEST-ONLY mock of the Anthropic Messages streaming endpoint.
// Used to exercise the streaming pipeline without spending API credit.
// It is never used by the production application.
import http from 'node:http';
import fs from 'node:fs';
const port = Number(process.argv[2] || 8787);
const logFile = process.argv[3] || '/tmp/mock-anthropic-last.json';
const answer = "### សេចក្តីសង្ខេប\nមាត្រានេះកំណត់ថា ក្រសួងត្រូវរៀបចំរបាយការណ៍ប្រចាំឆ្នាំ។\n\n### អត្ថន័យ\nក្រសួងមានកាតព្វកិច្ចដាក់របាយការណ៍ ជូនរាជរដ្ឋាភិបាល មុនថ្ងៃទី៣១ ខែមីនា។\n\n**ប្រភព៖** ទំព័រ ២ · មាត្រា ៥";
const compareAnswer = "### សេចក្តីសង្ខេបនៃខ្លឹមសារ A\nខ្លឹមសារ A កំណត់កាតព្វកិច្ចរបស់ក្រសួងក្នុងការរៀបចំរបាយការណ៍។\n\n### សេចក្តីសង្ខេបនៃខ្លឹមសារ B\nខ្លឹមសារ B កំណត់សិទ្ធិអំណាចរបស់គណៈកម្មការក្នុងការត្រួតពិនិត្យ។\n\n### ចំណុចដូចគ្នា\n- ទាំងពីរពាក់ព័ន្ធនឹងការតាមដានការអនុវត្ត។\n\n### ចំណុចខុសគ្នា\n| ចំណុច | ខ្លឹមសារ A | ខ្លឹមសារ B |\n|---|---|---|\n| **ការទទួលខុសត្រូវ** | ក្រសួង | គណៈកម្មការ |\n| វិសាលភាព | របាយការណ៍ប្រចាំឆ្នាំ | ការត្រួតពិនិត្យ |\n| កាតព្វកិច្ច | ត្រូវដាក់របាយការណ៍ | អាចស្នើសុំព័ត៌មាន |\n\n### សេចក្តីពន្យល់រួម\nខ្លឹមសារ B បំពេញបន្ថែមខ្លឹមសារ A។\n\n### ចំណុចសម្រាប់លើកឡើងក្នុងអង្គប្រជុំ\n- តើកាលកំណត់នៃរបាយការណ៍ស្របនឹងកាលវិភាគត្រួតពិនិត្យដែរឬទេ?\n\n**ប្រភព៖** A — ទំព័រ ១ ; B — ទំព័រ ២";
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    // v3.4 TEST-ONLY synthetic news feeds: /feeds/<name>.xml?now=<unix>&set=2 (see tests/fixtures/news/README.md)
    // v3.4.1 TEST-ONLY synthetic feed pictures (plain shapes labelled "SYNTHETIC TEST PICTURE"): /img/<name>.jpg
    if (req.method === 'GET' && req.url.startsWith('/img/')) {
      const name = req.url.slice(5).split('?')[0].replace(/[^a-z0-9.\-]/gi, '');
      const f = new URL('./fixtures/news/img/' + name, import.meta.url);
      fs.appendFileSync(logFile + '.img', req.url + '\n');
      if (!/\.jpg$/.test(name) || !fs.existsSync(f)) { res.writeHead(404); return res.end('no'); }
      res.writeHead(200, { 'content-type': 'image/jpeg' });
      return res.end(fs.readFileSync(f));
    }
    if (req.method === 'GET' && req.url.startsWith('/feeds/')) {
      const u = new URL(req.url, 'http://x');
      const name = u.pathname.slice(7).replace(/[^a-z0-9.\-]/gi, '').replace(/\.xml$/, '');
      const now = Number(u.searchParams.get('now')) || Math.floor(Date.now() / 1000);
      const dir = new URL('./fixtures/news/', import.meta.url);
      let f = new URL(name + '.xml', dir);
      if (u.searchParams.get('set') && fs.existsSync(new URL(name + '.' + u.searchParams.get('set') + '.xml', dir))) f = new URL(name + '.' + u.searchParams.get('set') + '.xml', dir);
      if (!fs.existsSync(f)) { res.writeHead(404); return res.end('no'); }
      const at = (sign, n, unit) => new Date((now + (sign === '-' ? -1 : 1) * Number(n) * (unit === 'h' ? 3600 : 60)) * 1000);
      const xml = fs.readFileSync(f, 'utf8').replace(/\{\{IMG\}\}/g, 'http://' + req.headers.host + '/img').replace(/\{\{(RFC|ISO):([+-])(\d+)([hm])\}\}/g, (m, k, sg, n, un) => { const d = at(sg, n, un); return k === 'RFC' ? d.toUTCString() : d.toISOString(); });
      fs.appendFileSync(logFile + '.feeds', req.url + ' ' + JSON.stringify(req.headers) + '\n');
      res.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' });
      return res.end(xml);
    }
    const rec = { url: req.url, headers: req.headers, body: JSON.parse(body || '{}') };
    fs.writeFileSync(logFile, JSON.stringify(rec, null, 1));
    fs.appendFileSync(logFile + 'l', JSON.stringify(rec) + '\n');
    // a test can switch the behaviour while running by writing a mode into <logFile>.mode (e2e-ai-robustness):
    //   hang = never answers · stall = a few words then silence · slow = one piece every 3 s
    let fileMode = ''; try { fileMode = fs.readFileSync(logFile + '.mode', 'utf8').trim(); } catch (_) { /* none */ }
    const mode = req.headers['x-mock-mode'] || fileMode || process.env.MOCK_MODE || 'ok';
    if (mode === 'hang') return;
    if (mode === '401') { res.writeHead(401, {'content-type':'application/json'}); return res.end(JSON.stringify({type:'error',error:{type:'authentication_error',message:'invalid x-api-key'}})); }
    if (mode === '529') { res.writeHead(529, {'content-type':'application/json'}); return res.end(JSON.stringify({type:'error',error:{type:'overloaded_error',message:'Overloaded'}})); }
    const b = JSON.parse(body || '{}');
    if (!b.stream) {
      // Structured (JSON-schema) non-streaming requests used by v1.2 search features.
      const props = (((b.output_config || {}).format || {}).schema || {}).properties || {};
      const userText = JSON.stringify(b.messages || []);
      let out = {};
      const tag = (name) => { const m = userText.match(new RegExp('<' + name + '>\\\\n([\\s\\S]*?)\\\\n</' + name + '>')); try { return m ? JSON.parse('"' + m[1] + '"') : ''; } catch (_) { return ''; } };
      if (props.terms) out = { terms: ['របាយការណ៍', 'រាយការណ៍', 'ទីស្តីការគណៈរដ្ឋមន្ត្រី', 'កាលកំណត់'], intent_km: 'ស្វែងរកកាតព្វកិច្ចដាក់របាយការណ៍' };
      else if (props.events && props.is_schedule !== undefined) {
        // v2.0 schedule reading: answer with the ground truth of the SYNTHETIC test document (tests/fixtures/schedule)
        const exp = JSON.parse(fs.readFileSync(new URL('./fixtures/schedule/expected.json', import.meta.url), 'utf8'));
        const nameM = userText.match(/Document name: ([^\\"]+)/);
        const nm = nameM ? nameM[1] : '';
        let key = Object.keys(exp).sort((a, b) => b.length - a.length).find((k) => nm.includes(k));
        if (!key) key = [['ពន្យារពេលទៅ', 'postpone'], ['ត្រូវបានលុបចោល', 'cancel'], ['កម្មវិធីសិក្ខាសាលា', 'programme'], ['របាយការណ៍សង្ខេប', 'report']].find(([m]) => userText.includes(m))?.[1] || 'invite-table';
        const e = JSON.parse(JSON.stringify(exp[key]));
        // the "fast" model is made unsure on the programme, so the fallback to the main model can be tested
        if (/haiku/.test(b.model) && key === 'programme') e.events[1].confidence = 'medium';
        out = { document_type: '', document_ref: '', document_date: '', organizer: '', timezone: '', notes: '', ...e };
      }
      else if (props.points && props.answered !== undefined) {
        // v2.3 Knowledge Centre: built from the sources actually sent, so the client's checks can be exercised:
        // a real quote, a citation of a source that was not supplied ([99]), and one invented quote.
        const srcs = [...userText.matchAll(/<source n=\\"(\d+)\\"[^>]*>\\n([\s\S]*?)\\n<\/source>/g)].map((m) => ({ n: +m[1], text: JSON.parse('"' + m[2] + '"') }));
        const q = (userText.match(/Question: ([^\\]*)/) || [])[1] || '';
        const quote = (t) => { const l = t.split('\n').sort((x, y) => y.length - x.length)[0] || t; return l.slice(0, 60).trim(); };
        const kind = /cannot both be true/.test(JSON.stringify(b.system)) ? 'contradiction' : /developed over time/.test(JSON.stringify(b.system)) ? 'event' : /agree and where they differ/.test(JSON.stringify(b.system)) ? 'difference' : 'fact';
        if (/NOANSWER/.test(q) || !srcs.length) out = { answered: false, answer_km: '', missing_km: 'ប្រភពដែលបានផ្តល់មិនមានព័ត៌មាននេះទេ។', points: [] };
        else out = { answered: true, missing_km: '', answer_km: `យោងតាមឯកសារ ${srcs[0].text.split('\n').pop().slice(0, 40)} [${srcs[0].n}]។ ចំណុចបន្ថែម [99]។` + (srcs[1] ? ` សូមមើលផងដែរ [${srcs[1].n}]។` : ''),
          points: [
            { kind, text_km: 'ចំណុចទីមួយ ដកស្រង់ពីប្រភព។', date: '', sources: (kind === 'contradiction' && srcs[1] ? [srcs[0], srcs[1]] : [srcs[0]]).map((x) => ({ n: x.n, quote: quote(x.text) })) },
            { kind: 'fact', text_km: 'ចំណុចដែលមានសម្រង់មិនពិត។', date: '', sources: [{ n: srcs[0].n, quote: 'ពាក្យនេះមិនមានក្នុងប្រភពទេ ៩៩៩ លានរៀល' }] },
            { kind: 'fact', text_km: 'ចំណុចយោងប្រភពដែលមិនបានផ្តល់។', date: '', sources: [{ n: 99, quote: 'គ្មាន' }] },
          ] };
      }
      else if (props.body && props.missing) {
        // v2.6 first draft: follows the template's first lines, uses the instruction, leaves a placeholder for a missing fact
        const tpl = tag('template').split('\n').filter(Boolean), ins = tag('instructions');
        out = { title_km: 'សេចក្តីព្រាង៖ ' + ins.slice(0, 30), missing: ['លេខលិខិត'],
          body: [...tpl.slice(0, 2), 'លេខ៖ [សូមបំពេញ៖ លេខលិខិត]', 'កម្មវត្ថុ៖ ' + ins.slice(0, 80), 'ក្រសួងសូមជំរាបជូនថា ' + (tag('facts') || 'ព័ត៌មានលម្អិតនឹងជូនដំណឹងតាមក្រោយ') + '។', 'សូមជួយពិនិត្យ និងផ្តល់យោបល់។'].join('\n') };
      }
      else if (props.suggestions && props.notes_km) {
        // v2.6 wording review: two real suggestions when the words are in the text, plus one whose "from" is not in the text
        const text = tag('text');
        out = /NOSUGGEST/.test(text) ? { suggestions: [], notes_km: [] } : { notes_km: ['សូមផ្ទៀងផ្ទាត់លេខលិខិត និងកាលបរិច្ឆេទដោយខ្លួនឯង។'], suggestions: [
          ...(text.includes('ជំរាបជូន') ? [{ from: 'ជំរាបជូន', to: 'ជម្រាបជូន', kind: 'spelling', why_km: 'អក្ខរាវិរុទ្ធតាមវចនានុក្រម' }] : []),
          ...(text.includes('សូមជួយពិនិត្យ') ? [{ from: 'សូមជួយពិនិត្យ', to: 'សូមមេត្តាពិនិត្យ', kind: 'formal', why_km: 'ពាក្យសមរម្យសម្រាប់លិខិតផ្លូវការ' }] : []),
          { from: 'ពាក្យដែលគ្មានក្នុងអត្ថបទនេះ ៩៩៩', to: 'អ្វីមួយ', kind: 'grammar', why_km: 'សំណើមិនពិត' },
        ] };
      }
      else if (props.translation && props.uncertain) {
        const lang = (JSON.stringify(b.system).match(/documents into ([A-Za-z]+)/) || [])[1] || '?';
        out = { translation: tag('text').split('\n').map((l) => (l.trim() ? `[${lang}] ${l}` : l)).join('\n'), uncertain: [{ term: `[${lang}]`, note_km: 'ពាក្យបច្ចេកទេស សូមផ្ទៀងផ្ទាត់' }] };
      }
      else if (props.issues) {
        // v2.6 consistency: the first line with a day number in each text, plus one issue with an invented quote
        const pickLine = (t) => (t.split('\n').find((l) => /ថ្ងៃទី/.test(l)) || '').slice(0, 80);
        const qa = pickLine(tag('text_a')), qb = pickLine(tag('text_b'));
        out = { issues: [...(qa && qb && qa !== qb ? [{ kind: 'date', a_quote: qa, b_quote: qb, note_km: 'កាលបរិច្ឆេទខុសគ្នា' }] : []), ...(qa ? [{ kind: 'figure', a_quote: qa, b_quote: 'ពាក្យនេះមិនមានក្នុងឯកសារ ខ ទេ ៩៩៩', note_km: 'មិនពិត' }] : [])] };
      }
      else if (props.decisions && props.responsibilities) {
        // v2.7 minutes: lines of the record by keyword, plus one "decision" whose quote is not in the record
        const lines = tag('record').split('\n').map((l) => l.trim()).filter(Boolean);
        const has = (w) => lines.filter((l) => l.includes(w)).map((l) => l.slice(0, 120));
        out = { topics: lines.length ? [{ title_km: 'ប្រធានបទពិភាក្សា', summary_km: lines[0].slice(0, 100) }] : [],
          decisions: [...has('សម្រេច').map((q) => ({ text_km: 'សេចក្តីសម្រេច៖ ' + q.slice(0, 40), quote: q })), ...(lines.length ? [{ text_km: 'សេចក្តីសម្រេចដែលគ្មានក្នុងកំណត់ត្រា', quote: 'ពាក្យនេះមិនមានក្នុងកំណត់ត្រាទេ ៩៩៩' }] : [])],
          proposals: has('ស្នើ').map((q) => ({ text_km: 'សំណើ៖ ' + q.slice(0, 40), quote: q })),
          responsibilities: has('ទទួលបន្ទុក').map((q) => ({ who: 'នាយកដ្ឋានច្បាប់', what_km: 'រៀបចំរបាយការណ៍', due: '2026-12-20', quote: q })),
          questions: has('?').concat(has('៖?')).slice(0, 1) };
      }
      else if (props.tasks) {
        // v2.5 task suggestions: built from the document text sent — two real quotes (one with a date) and one
        // invented quote, so the client's checking can be exercised. NOTASKS in the text → nothing asked.
        const m = userText.match(/<document>\\n([\s\S]*?)\\n<\/document>/);
        const text = m ? JSON.parse('"' + m[1] + '"') : '';
        const lines = text.split('\n').map((x) => x.trim()).filter((x) => x.length >= 20).sort((x, y) => y.length - x.length);
        out = /NOTASKS/.test(text) || !lines.length ? { tasks: [] } : { tasks: [
          { title_km: 'ឆ្លើយតបលិខិតនេះ', quote: lines[0].slice(0, 70), due: '2026-12-31', kind: 'reply', note_km: '' },
          ...(lines[1] ? [{ title_km: 'រៀបចំឯកសារដែលបានស្នើ', quote: lines[1].slice(0, 70), due: '', kind: 'task', note_km: 'អត្ថបទមិនច្បាស់' }] : []),
          { title_km: 'កិច្ចការដែលគ្មានក្នុងឯកសារ', quote: 'ពាក្យទាំងនេះមិនមានក្នុងឯកសារទេ ៩៩៩', due: '2026-11-30', kind: 'deadline', note_km: '' },
        ] };
      }
      // v3.4 news (TEST-ONLY canned answers that also try to slip in ids/refs that do not exist: the server must drop them)
      else if (props.selected) {
        const block = (userText.match(/<candidates>([\s\S]*?)<\/candidates>/) || ['', ''])[1];
        const lines = block.split('\\n').filter((l) => /^[0-9a-f]{12} \| /.test(l));
        const cat = (l) => /Cambodia|ASEAN|Mekong|Phnom/i.test(l) ? 'cambodia' : /tariff|bank|interest|trade|chip/i.test(l) ? 'economy' : /earthquake|climate|volcano|tsunami/i.test(l) ? 'environment' : /Security Council|resolution/i.test(l) ? 'law' : /maritime|missile|troops/i.test(l) ? 'security' : 'politics';
        out = { selected: lines.map((l, i) => ({ id: l.slice(0, 12), category: i === 0 ? 'top' : cat(l), importance: Math.max(3, 9 - i), opinion: /opinion/i.test(l) })).concat([{ id: 'ffffffffffff', category: 'top', importance: 10, opinion: false }]) };
      }
      else if (props.stories) {
        const ids = [...userText.matchAll(/<story id=\\"([0-9a-f]{12})\\">/g)].map((m) => m[1]);
        out = { stories: ids.map((id, i) => ({ id, headline_km: `ចំណងជើងសាកល្បង ${id}`, quick_km: `សេចក្តីសង្ខេបខ្លីសាកល្បង ${id}។ ប្រយោគទីពីរ។ ប្រយោគទីបី។`, detail_km: `សេចក្តីលម្អិតសាកល្បង ${id}។\n\nកថាខណ្ឌទីពីរ។`,
          facts: [{ text: 'ការពិតទី១ ពីប្រភព', refs: [1] }, { text: 'ការពិតគ្មានប្រភព', refs: [] }, { text: 'ការពិតយោងប្រភពមិនមាន', refs: [9] }],
          countries: ['កម្ពុជា (Cambodia)'], organisations: ['អាស៊ាន (ASEAN)'], people: [], background_km: 'សាវតាសាកល្បង។', why_km: 'សារៈសំខាន់សាកល្បង។', implications_km: 'អាចនឹងមានផលប៉ះពាល់។',
          cambodia_km: i % 2 ? '' : 'ពាក់ព័ន្ធនឹងកម្ពុជា។', uncertainty_km: i === 1 ? 'មានតែប្រភពមួយ។' : '', event_date: i === 0 ? '2026-12-07' : (i === 1 ? '2026-13-45' : ''), tags: ['test topic', 'ASEAN'], countries_en: ['Cambodia'] })).concat([{ id: 'zzzzzzzzzzzz', headline_km: 'រឿងប្រឌិត', quick_km: 'មិនត្រូវបង្ហាញ', detail_km: '', facts: [], countries: [], organisations: [], people: [], background_km: '', why_km: '', implications_km: '', cambodia_km: '', uncertainty_km: '', event_date: '', tags: [], countries_en: [] }]) };
      }
      else if (props.lead_id) {
        const ids = [...userText.matchAll(/<story id=\\"([0-9a-f]{12})\\"/g)].map((m) => m[1]);
        out = { lead_id: ids[0] || '', lead_km: 'ព្រឹត្តិការណ៍សំខាន់បំផុតសាកល្បង។', key_ids: ids.slice(0, 5).concat(['ffffffffffff']), overnight: [{ text: 'ពេលយប់សាកល្បង។', ids: ids.slice(0, 1) }, { text: 'គ្មានប្រភព', ids: ['ffffffffffff'] }],
          diplomacy_km: 'ការទូតសាកល្បង។', economy_km: 'សេដ្ឋកិច្ចសាកល្បង។', risks_km: 'ហានិភ័យសាកល្បង។', cambodia_km: 'កម្ពុជាសាកល្បង។', watch: [{ text: 'ត្រូវតាមដាន', when: 'ខែមិថុនា', ids: ids.slice(1, 2) }] };
      }
      else if (props.answer_km && props.refs) out = { answer_km: '### ចម្លើយសាកល្បង\nតាមប្រភព [1]។ ' + (/<article n=/.test(userText) ? 'អត្ថបទដើមត្រូវបានអាន។' : 'គ្មានអត្ថបទដើម។'), refs: [1, 7], uncertainty_km: '' };
      else if (props.answer_km && !props.results) out = { answer_km: 'រាជធានីភ្នំពេញ។' };
      else if (props.results) {
        const ids = [...userText.matchAll(/passage id=\\"(\d+)\\"/g)].map((m) => +m[1]);
        out = { results: ids.map((id, i) => ({ id, relevance: i === 0 ? 'high' : (i < 3 ? 'medium' : 'low'), why_km: 'និយាយអំពីរបាយការណ៍ប្រចាំឆ្នាំ' })), answer_km: ids.length ? `ក្រសួងត្រូវដាក់របាយការណ៍ប្រចាំឆ្នាំ [${ids[0]}] [999]` : '' };
      } else if (props.uncertain && props.readable) { out = { readable: true, text: 'តើរបាយការណ៍ត្រូវដាក់ជូន[?] នៅពេលណា', uncertain: ['ដាក់ជូន'], language: 'km' };
      } else if (props.paragraphs) out = { readable: true, paragraphs: [{ text: 'មាត្រា ២.- អនុក្រឹត្យនេះមានវិសាលភាពអនុវត្តចំពោះគ្រប់ក្រសួង ស្ថាប័នសាធារណៈ', y0: 420, y1: 470, heading: 3 }, { text: 'ជំពូកទី ២ ការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក', y0: 500, y1: 540, heading: 1 }, { text: 'គោលការណ៍ទូទៅនៃការរក្សាទុក', y0: 560, y1: 590, heading: 2 }, { text: 'ឯកសារទាំងអស់ត្រូវរក្សាទុកក្នុងប្រព័ន្ធដែលមានសុវត្ថិភាព។', y0: 600, y1: 640, heading: 0 }] };
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: 'msg_mock_json', type: 'message', role: 'assistant', model: b.model, content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 900, output_tokens: 120 } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (ev, data) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    send('message_start', { type: 'message_start', message: { id: 'msg_mock', type: 'message', role: 'assistant', model: JSON.parse(body).model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2100, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
    send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    const isCompare = JSON.stringify(b.messages || []).includes('<passage_a>');
    // v1.8 "សួរ AI": canned turns that exercise the client (reading line for handwriting, valid and invented references, general-knowledge paragraph)
    const isChat = JSON.stringify(b.system || '').includes('សួរ AI');
    let chatAnswer = '';
    if (isChat) {
      const last = b.messages[b.messages.length - 1].content;
      const txt = last.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
      const hw = last.some((x) => x.type === 'image') && /handwritten question/.test(txt);
      // v4.0: text from another app arrives in <selected_text> instead of <passages> (same canned cited answer)
      const hasPass = /<passages>\n\[1\]/.test(txt) || /<selected_text>\n\[1\]/.test(txt);
      const turn = b.messages.filter((m) => m.role === 'user').length;
      chatAnswer = (hw ? '**សំណួរដែលអានបាន៖** តើរបាយការណ៍ត្រូវដាក់ជូន[?] នៅពេលណា\n\n' : '')
        + (/prepare a short verbal response/.test(txt) ? '### សម្រាប់លើកឡើងក្នុងអង្គប្រជុំ\nសូមគោរពជម្រាបជូនអង្គប្រជុំថា របាយការណ៍នឹងដាក់ជូនតាមកាលកំណត់។'
          : hasPass ? `ចម្លើយទី ${turn}៖ ក្រសួងត្រូវរៀបចំផែនការសកម្មភាព [1]។ របាយការណ៍ត្រូវដាក់ជូនរៀងរាល់ត្រីមាស [2] [99]។\n\n**ចំណេះដឹងទូទៅ (មិនមែនពីឯកសារ)៖** ជាទូទៅ ស្ថាប័នរដ្ឋរាយការណ៍ជាប្រចាំ។`
            : `ចម្លើយទី ${turn}៖ នេះជាចម្លើយទូទៅ ដោយមិនប្រើឯកសារ។`);
    }
    const chunks = (isChat ? chatAnswer : isCompare ? compareAnswer : answer).match(/[\s\S]{1,12}/g);
    let i = 0;
    const iv = setInterval(() => {
      if (mode === 'stall' && i >= 3) return;
      if (i < chunks.length) { send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: chunks[i++] } }); return; }
      clearInterval(iv);
      send('content_block_stop', { type: 'content_block_stop', index: 0 });
      send('message_delta', { type: 'message_delta', delta: { stop_reason: mode === 'refusal' ? 'refusal' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 180 } });
      send('message_stop', { type: 'message_stop' });
      res.end();
    }, mode === 'slow' ? 3000 : 40);
    res.on('close', () => clearInterval(iv));
  });
}).listen(port, () => console.log('mock on', port));

// TEST-ONLY mock of the Anthropic Messages streaming endpoint.
// Used to exercise the streaming pipeline without spending API credit.
// It is never used by the production application.
import http from 'node:http';
import fs from 'node:fs';
const port = Number(process.argv[2] || 8787);
const logFile = process.argv[3] || '/tmp/mock-anthropic-last.json';
const answer = "### សេចក្តីសង្ខេប\nមាត្រានេះកំណត់ថា ក្រសួងត្រូវរៀបចំរបាយការណ៍ប្រចាំឆ្នាំ។\n\n### អត្ថន័យ\nក្រសួងមានកាតព្វកិច្ចដាក់របាយការណ៍ ជូនរាជរដ្ឋាភិបាល មុនថ្ងៃទី៣១ ខែមីនា។\n\n**ប្រភព៖** ទំព័រ ២ · មាត្រា ៥";
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const rec = { url: req.url, headers: req.headers, body: JSON.parse(body || '{}') };
    fs.writeFileSync(logFile, JSON.stringify(rec, null, 1));
    fs.appendFileSync(logFile + 'l', JSON.stringify(rec) + '\n');
    const mode = req.headers['x-mock-mode'] || process.env.MOCK_MODE || 'ok';
    if (mode === '401') { res.writeHead(401, {'content-type':'application/json'}); return res.end(JSON.stringify({type:'error',error:{type:'authentication_error',message:'invalid x-api-key'}})); }
    if (mode === '529') { res.writeHead(529, {'content-type':'application/json'}); return res.end(JSON.stringify({type:'error',error:{type:'overloaded_error',message:'Overloaded'}})); }
    const b = JSON.parse(body || '{}');
    if (!b.stream) {
      // Structured (JSON-schema) non-streaming requests used by v1.2 search features.
      const props = (((b.output_config || {}).format || {}).schema || {}).properties || {};
      const userText = JSON.stringify(b.messages || []);
      let out = {};
      if (props.terms) out = { terms: ['របាយការណ៍', 'រាយការណ៍', 'ទីស្តីការគណៈរដ្ឋមន្ត្រី', 'កាលកំណត់'], intent_km: 'ស្វែងរកកាតព្វកិច្ចដាក់របាយការណ៍' };
      else if (props.answer_km && !props.results) out = { answer_km: 'រាជធានីភ្នំពេញ។' };
      else if (props.results) {
        const ids = [...userText.matchAll(/passage id=\\"(\d+)\\"/g)].map((m) => +m[1]);
        out = { results: ids.map((id, i) => ({ id, relevance: i === 0 ? 'high' : (i < 3 ? 'medium' : 'low'), why_km: 'និយាយអំពីរបាយការណ៍ប្រចាំឆ្នាំ' })), answer_km: ids.length ? `ក្រសួងត្រូវដាក់របាយការណ៍ប្រចាំឆ្នាំ [${ids[0]}] [999]` : '' };
      } else if (props.paragraphs) out = { readable: true, paragraphs: [{ text: 'មាត្រា ២.- អនុក្រឹត្យនេះមានវិសាលភាពអនុវត្តចំពោះគ្រប់ក្រសួង ស្ថាប័នសាធារណៈ', y0: 420, y1: 470 }, { text: 'ជំពូកទី ២ ការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក', y0: 500, y1: 540 }] };
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: 'msg_mock_json', type: 'message', role: 'assistant', model: b.model, content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 900, output_tokens: 120 } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (ev, data) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    send('message_start', { type: 'message_start', message: { id: 'msg_mock', type: 'message', role: 'assistant', model: JSON.parse(body).model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2100, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
    send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    const chunks = answer.match(/[\s\S]{1,12}/g);
    let i = 0;
    const iv = setInterval(() => {
      if (i < chunks.length) { send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: chunks[i++] } }); return; }
      clearInterval(iv);
      send('content_block_stop', { type: 'content_block_stop', index: 0 });
      send('message_delta', { type: 'message_delta', delta: { stop_reason: mode === 'refusal' ? 'refusal' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 180 } });
      send('message_stop', { type: 'message_stop' });
      res.end();
    }, 40);
    res.on('close', () => clearInterval(iv));
  });
}).listen(port, () => console.log('mock on', port));

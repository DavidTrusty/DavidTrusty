// v3.2 read aloud (pure rules). Synthetic text only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as SP from '../../public/assets/js/speak.js';

test('pieces: sentence ends (Khmer ។ and Latin), citation marks removed, long Khmer without spaces cut at the limit', () => {
  assert.deepEqual(SP.pieces('ប្រយោគទីមួយ។ ប្រយោគទីពីរ [3]។\nLine two. Done!'), ['ប្រយោគទីមួយ។', 'ប្រយោគទីពីរ ។', 'Line two.', 'Done!']);
  const long = 'ក'.repeat(500);
  const p = SP.pieces(long, 220);
  assert.equal(p.length, 3); assert.ok(p.every((x) => x.length <= 220)); assert.equal(p.join(''), long);
  assert.deepEqual(SP.pieces('   '), []);
});

test('language and voice: Khmer text → local Khmer voice only; network voices never chosen', () => {
  assert.equal(SP.langOf('សេចក្តីជូនដំណឹង ABC'), 'km');
  assert.equal(SP.langOf('Meeting notice ក'), 'en');
  const vs = [{ name: 'Net km', lang: 'km-KH', localService: false }, { name: 'Local en', lang: 'en-US', localService: true }];
  assert.equal(SP.pickVoice(vs, 'km'), null, 'a network Khmer voice is not used');
  assert.equal(SP.pickVoice(vs, 'en').name, 'Local en');
  assert.equal(SP.pickVoice([...vs, { name: 'Local km', lang: 'km_KH', localService: true }], 'km').name, 'Local km');
});

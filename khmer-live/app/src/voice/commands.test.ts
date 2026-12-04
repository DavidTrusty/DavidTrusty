import { describe, expect, it } from 'vitest';
import { needsConfirm, parseCommand } from './commands';

describe('voice commands', () => {
  it('understands Khmer and English', () => {
    expect(parseCommand('ចាប់ផ្តើមបកប្រែ')).toBe('start');
    expect(parseCommand('ចាប់ផ្ដើម')).toBe('start');
    expect(parseCommand('បញ្ឈប់ការបកប្រែ')).toBe('stop');
    expect(parseCommand('Stop translating')).toBe('stop');
    expect(parseCommand('ផ្អាក')).toBe('pause');
    expect(parseCommand('please continue')).toBe('resume');
    expect(parseCommand('និយាយយឺតៗ')).toBe('slower');
    expect(parseCommand('open the meeting')).toBe('open_meeting');
    expect(parseCommand('បើកឯកសារ')).toBe('open_documents');
  });
  it('does not guess', () => {
    expect(parseCommand('')).toBeNull();
    expect(parseCommand('hello there')).toBeNull();
  });
  it('asks before ending something', () => {
    expect(needsConfirm('stop')).toBe(true);
    expect(needsConfirm('start')).toBe(false);
  });
});

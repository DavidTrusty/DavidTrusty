/** Shared by the Word and HTML writers. */

/**
 * Characters that are not allowed in XML 1.0 (control characters, lone surrogates, U+FFFE/FFFF)
 * would make Word refuse the whole file, so they are removed. Tab and newline are kept.
 */
export function xmlSafe(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x0d) { // CR, CRLF → LF
      out += '\n';
      if (text.charCodeAt(i + 1) === 0x0a) i++;
    } else if (c < 0x20 && c !== 0x09 && c !== 0x0a) {
      // control character: dropped
    } else if (c === 0xfffe || c === 0xffff) {
      // not a character: dropped
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { out += text[i] + text[i + 1]; i++; } // a real pair
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      // lone low surrogate: dropped
    } else {
      out += text[i];
    }
  }
  return out;
}

/** Escape text for XML/HTML element content and double-quoted attributes. */
export function esc(text: string): string {
  return xmlSafe(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

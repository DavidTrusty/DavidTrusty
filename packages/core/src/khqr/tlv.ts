/**
 * EMVCo TLV parsing. Every data object is: 2-digit ID, 2-digit length, value of `length` characters.
 * Length counts characters (as the official Bakong SDK does), not UTF-8 bytes.
 */
export interface TlvField {
  tag: string;
  length: number;
  value: string;
}

export class TlvError extends Error {
  constructor(message: string, readonly position: number) {
    super(message);
    this.name = 'TlvError';
  }
}

export function parseTlv(input: string): TlvField[] {
  const fields: TlvField[] = [];
  let i = 0;
  while (i < input.length) {
    const tag = input.slice(i, i + 2);
    const lenStr = input.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag)) throw new TlvError(`Invalid tag "${tag}"`, i);
    if (!/^\d{2}$/.test(lenStr)) throw new TlvError(`Invalid length for tag ${tag}`, i + 2);
    const length = Number(lenStr);
    const value = input.slice(i + 4, i + 4 + length);
    if (value.length !== length) throw new TlvError(`Tag ${tag} is truncated`, i + 4);
    fields.push({ tag, length, value });
    i += 4 + length;
  }
  return fields;
}

export function encodeTlv(tag: string, value: string): string {
  if (value.length > 99) throw new Error(`Value for tag ${tag} exceeds 99 characters`);
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

export function toMap(fields: TlvField[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of fields) if (!map.has(f.tag)) map.set(f.tag, f.value);
  return map;
}

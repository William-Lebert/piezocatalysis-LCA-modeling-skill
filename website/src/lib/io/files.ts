import { visit } from 'jsonc-parser';
export const maxBytes = 1024 * 1024;
export const maxRows = 10000;
export type Cell = string | number | boolean | null;
export const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export function safeKey(key: string) {
  return !!key.trim() && !['__proto__', 'prototype', 'constructor'].includes(key);
}
// Compare decimal values as written, allowing equivalent exponent/trailing-zero notation.
export function decimalIdentity(token: string) {
  const [mantissa, exponent = '0'] = token.toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.replace(/^-/, '').split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  return (
    (mantissa.startsWith('-') ? '-' : '') +
    significant +
    'e' +
    (Number(exponent) - fraction.length + digits.length - significant.length)
  );
}
export function retainsPrecision(text: string, value: number) {
  return (
    Number.isFinite(value) &&
    (!Number.isInteger(value) || Number.isSafeInteger(value)) &&
    decimalIdentity(text.replace(/^\+/, '')) === decimalIdentity(String(value))
  );
}
export function readJson(text: string): unknown {
  const raw = text.replace(/^\uFEFF/, '');
  if (new TextEncoder().encode(raw).length > maxBytes) throw Error('limit');
  const objects: Set<string>[] = [];
  visit(
    raw,
    {
      onObjectBegin() {
        objects.push(new Set());
      },
      onObjectProperty(name, _offset, _length, line, col) {
        const keys = objects[objects.length - 1];
        if (!safeKey(name) || keys.has(name)) throw Error('key ' + (line + 1) + ' ' + (col + 1));
        keys.add(name);
      },
      onObjectEnd() {
        objects.pop();
      },
      onLiteralValue(value, offset, length, line, col) {
        if (typeof value !== 'number') return;
        if (!retainsPrecision(raw.slice(offset, offset + length), value))
          throw Error('precision ' + (line + 1) + ' ' + (col + 1));
      },
      onError(_err, _offset, _length, line, col) {
        throw Error('format ' + (line + 1) + ' ' + (col + 1));
      },
    },
    { disallowComments: true, allowTrailingComma: false },
  );
  return JSON.parse(raw);
}
export async function localText(file: File) {
  return (await localDocument(file)).text;
}
export async function localDocument(file: File) {
  if (file.size > maxBytes) throw Error('limit');
  const bytes = await file.arrayBuffer();
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), bytes };
  } catch {
    throw Error('encoding');
  }
}
export const jsonText = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
export function download(name: string, data: BlobPart, mime = 'application/json') {
  downloadBlob(name, new Blob([data], { type: mime }));
}
export function downloadBlob(name: string, blob: Blob) {
  if (!/^[\w.-]+$/.test(name) || name.startsWith('.') || name.includes('..'))
    throw Error('filename');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
export async function digest(input: string | ArrayBuffer) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      typeof input === 'string' ? new TextEncoder().encode(input) : input,
    ),
  );
  return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
}

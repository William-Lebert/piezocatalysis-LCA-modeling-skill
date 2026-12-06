export const maxBytes = 1024 * 1024;
export const maxRows = 10000;
export type Cell = string | number | boolean | null;
export const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function safeKey(key: string) {
  return !!key.trim() && !['__proto__','prototype','constructor'].includes(key);
}
export function readJson(text: string): unknown {
  return JSON.parse(text.replace(/^\uFEFF/, ''), (key, value: unknown) => {
    if (['__proto__','prototype','constructor'].includes(key) || (typeof value === 'number' && !Number.isFinite(value))) throw Error('format');
    return value;
  });
}
export async function localText(file: File) {
  if (file.size > maxBytes) throw Error('limit');
  return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
}
export const jsonText = (v:unknown) => JSON.stringify(v,null,2)+'\n';
export function download(name: string, text: string, mime = 'application/json') {
  if (!/^[\w.-]+$/.test(name) || name.startsWith('.') || name.includes('..')) throw Error('filename');
  const url = URL.createObjectURL(new Blob([text],{type:mime}));
  const link=document.createElement('a'); link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),0);
}
export async function digest(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
  return Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
}

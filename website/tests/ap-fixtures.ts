import { readFileSync } from 'node:fs';

// Recreate each browser upload, including the original BOM and CRLF, for SHA binding.
export function apUpload(variant: 'normal' | 'code' | 'late' | 'early' | 'separate' | 'firstOnly') {
  const lines = readFileSync('tests/fixtures/AP.csv', 'utf8').split(/\r?\n/);
  if (variant === 'code') {
    lines[2] = lines[2]
      .replace(',390,', ',690,')
      .replace('LAB-12,51.200,51.590', 'LAB-012,51.200,51.890');
  } else if (variant !== 'normal') {
    const id = variant === 'separate' ? 'LAB-17' : 'LAB-12';
    const early = variant === 'early' || variant === 'firstOnly';
    for (const i of variant === 'firstOnly' ? [1] : [1, 2, 3])
      lines[i] = lines[i]
        .replace(',390,', early ? ',405,' : ',420,')
        .replace('LAB-12,51.200,51.590', id + (early ? ',51.200,51.605' : ',51.200,51.620'));
  }
  return lines.join('\r\n');
}

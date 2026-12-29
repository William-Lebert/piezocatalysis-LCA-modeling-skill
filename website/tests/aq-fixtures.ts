import { readFileSync } from 'node:fs';
import Papa from 'papaparse';

export const aqLoading = 'Catalyst loading (mg·L⁻¹)';

export function aqUpload(short = false) {
  const rows = Papa.parse<Record<string, string>>(readFileSync('tests/fixtures/AQ.csv', 'utf8'), {
    header: true,
    skipEmptyLines: true,
  }).data;
  for (const row of rows) {
    row[aqLoading] = String((1000 * Number(row.catalyst_mg)) / Number(row.influent_volume_mL));
    delete row.catalyst_mg;
    if (short && row.prep_batch_id === 'B1001') row.yield_g = '1.0';
  }
  return '\uFEFF' + Papa.unparse(rows) + '\r\n';
}

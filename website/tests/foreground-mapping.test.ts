import { describe, expect, it } from 'vitest';
import { readTable } from '../src/lib/io/table';
import { targetMapping, mappingCSV, readLinks } from '../src/lib/workflows/foreground-mapping';

function foreground() {
  return {
    mass_check: { dry_yield_g: null },
    treatment: {
      functional_unit: { value: 90, unit: 'mg' },
      preparation_batches: null,
      treatment_runs: 3,
      flows: [
        {
          activity_id: 'water',
          flow_name: 'Water',
          direction: 'input',
          stage: 'treatment',
          original_value: 0,
          original_unit: 'mL',
          amount: 0,
          unit: 'L',
          source: 'synthetic',
        },
      ],
    },
  };
}

describe('target mapping', () => {
  it('uses original and target units independently and keeps zero separate from missing', () => {
    const m = targetMapping(foreground(), 'f'.repeat(64));
    if (!m) throw Error('missing mapping');
    const csv = readTable(mappingCSV(m), 'csv');
    const column = (k: string) => csv.rows.map((r) => r[csv.headers.indexOf(k)]);
    expect(column('target_amount')).toEqual(['0', '']);
    expect(column('original_unit')).toEqual(['mL', 'g']);
    expect(column('target_unit')).toEqual(['L', 'g']);
    expect(column('scale_factor')).toEqual(['3', '']);
  });
  it('requires distinct report rows for every expected exchange', () => {
    const m = targetMapping(foreground(), 'a'.repeat(64));
    if (!m) throw Error('missing mapping');
    const missing = {
      exchange_key: m.rows[0].key,
      status: 'not_checked',
      waste_output: false,
      selected_provider: null,
      actual_providers: [],
    };
    const report = {
      schema_version: 'piezolca.foreground-links/1',
      foreground_sha256: m.hash,
      system_name: 'Test',
      system_uuid: 'a55f4132-b412-48bc-b1ff-8d01ca61d834',
      exchanges: [missing, missing],
    };
    expect(() => readLinks(report, m)).toThrow();
    expect(() => readLinks({ ...report, exchanges: [missing] }, m)).toThrow();
  });
});

import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { digest } from '../src/lib/io/files';
import { saveProject, projectAudit } from '../src/lib/workflows/project';
import { catalystNote } from '../src/components/CatalystReview';
import { readTable } from '../src/lib/io/table';
import { defaultMapping, makeTaskInput, meterReview, type Preparation } from '../src/lib/workflows/table-input';
import { auditSummary, linkedAuditRun } from '../src/lib/workflows/audit';

const csv = readFileSync('tests/fixtures/AF.csv', 'utf8');
test('AF meter groups, aliases, ambiguous columns, and manual mapping', () => {
  for (const header of ['meter_id', 'meter_serial', 'Meter ID', '电表编号', '电表序列号']) {
    const table = readTable(csv.replace('meter_id', header), 'csv');
    const mapping = defaultMapping(table);
    expect(mapping.meter_id.column).toBe(header);
    expect(meterReview(table, mapping)).toMatchObject({
      issues: [],
      skipped: [],
      checked: 6,
    });
  }
  const table = readTable(csv.replace('calibration_id', 'meter_serial'), 'csv');
  const mapping = defaultMapping(table);
  expect(mapping.meter_id.column).toBe('');
  expect(meterReview(table, mapping)).toMatchObject({ checked: 0, ambiguous: true, issues: [] });
  mapping.meter_id.column = 'meter_id';
  expect(meterReview(table, mapping)?.issues).toEqual([]);
});
test('AF02 and AF04 repeated, missing ID, invalid reading and measured zero', () => {
  const table = readTable(
    csv.replace('4.136,4.173', '4.100,4.136').replace('4.173,4.207', '4.136,4.170'),
    'csv',
  );
  const mapping = defaultMapping(table);
  expect(meterReview(table, mapping)?.issues).toEqual([
    { first: 1, second: 3, meter: 'M-B', wh: 36, kind: 'repeat' },
  ]);
  table.rows[1][table.headers.indexOf('meter_id')] = '  ';
  expect(meterReview(table, mapping)).toMatchObject({
    checked: 5,
    skipped: [{ index: 1, reason: 'id' }],
    issues: [],
  });
  table.rows[2][table.headers.indexOf('meter_end_kWh')] = '';
  expect(meterReview(table, mapping)?.checked).toBe(4);
  table.rows[1][table.headers.indexOf('meter_id')] = 0;
  expect(meterReview(table, mapping)?.checked).toBe(5);
});
test('carry only the same audit row and dry dose, preserving missing vs zero and explicit disposal issues', () => {
  const table = readTable(csv, 'csv');
  const quick: Preparation = {
    input: { name: 'AF.csv', table, fileSha256: 'a'.repeat(64) },
    mapping: defaultMapping(table),
    row: -1,
    sourceLang: 'zh',
    study: {
      target: 135,
      production: 1000,
      uses: 3,
      energyMode: 'difference',
      source: 'AF',
      boundary: 'Lab',
      evidence: 'scenario',
    },
  };
  const campaigns = table.rows.map(([id]) => ({
    id,
    campaign: {
      cycle_count: 1,
      catalyst_mass_basis: 'dry',
      initial_catalyst_g: 0.3,
      final_recovered_g: id === 'AF05' ? 0 : id === 'AF02' ? 0.18 : null,
      unaccounted_catalyst_g: id === 'AF02' ? 0.12 : null,
      final_recovered_destination: id === 'AF02' ? 'disposed' : 'unknown',
    },
  }));
  const report = {
    campaigns,
    issues: [
      {
        campaign: 'AF02',
        field: 'disposal_mapping',
        status: 'final_catalyst_route_unconfirmed',
      },
    ],
  };
  const summary = auditSummary(report);
  expect(summary?.runs[4].balance?.recovered).toBe(0);
  expect(summary?.runs[3].balance?.recovered).toBeNull();
  const match = (input = quick.input, mapping = quick.mapping) =>
    linkedAuditRun(JSON.stringify(report), quick, input, mapping, 1);
  const run = match();
  if (!run) throw Error('Missing AF02 audit');
  expect(catalystNote(run, 'en').split('\n')).toEqual([
    'Single run · dose / recovered 300 mg / 180 mg',
    'Unaccounted catalyst 120 mg · Disposal mapping unconfirmed',
  ]);
  expect(catalystNote(run, 'zh')).toContain('未核清 120 mg · 处置映射未确认');
  expect(run.balance).toMatchObject({
    dose: 300,
    recovered: 180,
    unaccounted: 120,
    destination: 'disposed',
  });
  expect(match()?.gaps[0].field).toBe('disposal_mapping');
  expect(match({ ...quick.input, fileSha256: 'b'.repeat(64) })).toBeUndefined();
  expect(
    match(quick.input, {
      ...quick.mapping,
      catalyst_g: { column: 'yield_g', unit: 'g' },
    }),
  ).toBeUndefined();
  campaigns[1].campaign.catalyst_mass_basis = 'wet';
  expect(match()?.balance).toBeUndefined();
  campaigns.pop();
  expect(match()).toBeUndefined();
});

test('only a project bound to this exact plotted foreground can supply the single-run warning', async () => {
  const file = new File([csv], 'AF.csv');
  const table = readTable(csv, 'csv');
  const quick: Preparation = {
    input: { table, name: file.name, fileSha256: await digest(csv) },
    mapping: defaultMapping(table),
    row: 1,
    sourceLang: 'en',
    study: {
      energyMode: 'difference',
      source: 'AF',
      boundary: 'Lab',
      evidence: 'scenario',
      target: 135,
      production: 1000,
      uses: 3,
    },
  };
  const { input, mapping, study, row } = quick;
  const drafts = {
    quick: makeTaskInput(input, 'quick', row, mapping, study, 'en'),
    guided: makeTaskInput(input, 'guided', row, mapping, study, 'en'),
  };
  const hash = await digest('foreground');
  const reports = {
    quick: JSON.stringify({
      schema_version: 'piezolca.experimental-quality/1',
      status: 'evidence_gaps',
      input_sha256: await digest(drafts.quick),
      variables: [],
      issues: [
        { campaign: 'AF02', field: 'disposal_mapping', status: 'final_catalyst_route_unconfirmed' },
      ],
      campaigns: [
        {
          id: 'AF02',
          campaign: {
            cycle_count: 1,
            catalyst_mass_basis: 'dry',
            initial_catalyst_g: 0.3,
            final_recovered_g: 0.18,
            unaccounted_catalyst_g: 0.12,
            final_recovered_destination: 'disposed',
          },
        },
      ],
    }),
    guided: JSON.stringify({
      schema_version: 'piezolca.workflow-state/2',
      stage: 'foreground',
      status: 'PASS',
      dependencies: {
        stage: 'foreground',
        mode: 'foreground',
        review_required: false,
        run: 'runs/foreground-1',
        inputs: [{ ref: 'case.json', sha256: await digest(drafts.guided) }],
      },
      outputs: [
        { ref: 'runs/foreground-1/foreground.json', sha256: hash },
        { ref: 'runs/foreground-1/inventory.csv', sha256: await digest('inventory') },
      ],
    }),
  };
  const text = await saveProject(
    { active: 'guided', prepared: { quick, guided: quick }, review: false, drafts, reports },
    'a'.repeat(40),
  );
  const project = new File([text], 'project.json');
  expect((await projectAudit(project, file, 'zh', hash)).balance?.unaccounted).toBe(120);
  await expect(projectAudit(project, file, 'en', await digest('inventory'))).rejects.toThrow(
    'project',
  );
  await expect(
    projectAudit(project, new File([csv.replace('M-B', 'M-A')], file.name), 'en', hash),
  ).rejects.toThrow('sourceChanged');
});

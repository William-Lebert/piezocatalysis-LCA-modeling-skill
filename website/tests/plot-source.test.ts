import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import read from 'read-excel-file/browser';
import { expect, it } from 'vitest';
import { contributionBook, directSheet, header, worksheet } from '../src/lib/io/contributions';
import { scenarioBook } from '../src/lib/io/target-trend';
import { readJson } from '../src/lib/io/files';
import { reviewSource } from '../src/lib/io/plot-source';

const bytes = (file: string) => readFileSync('tests/fixtures/u/' + file);
const evidence = (file: string) => ({
  value: readJson(bytes(file).toString()),
  hash: createHash('sha256').update(bytes(file)).digest('hex'),
});
const book = contributionBook(await read(new Uint8Array(bytes('U02-openLCA.xlsx'))));
const foreground = evidence('foreground.json');
const links = evidence('system.json');
const legacy = evidence('impact-system-1.json');
function boundResult() {
  return {
    ...JSON.parse(bytes('impact-system-1.json').toString()),
    foreground_links_sha256: links.hash,
  };
}
const result = { ...legacy, value: boundResult() };

it('does not certify a legacy calculation or a different report for the same UUID', () => {
  expect(reviewSource(book, [foreground, links, legacy]).proof).toEqual({
    status: 'unverified',
    snapshot: 'unbound',
  });
  expect(
    reviewSource(book, [foreground, { ...links, hash: 'a'.repeat(64) }, result]).proof,
  ).toEqual({ status: 'mismatch', snapshot: 'stale' });
});

it('checks workbook content, independent of the process ordering', () => {
  const data = boundResult();
  data.impacts[0].contributions.reverse();
  expect(reviewSource(book, [foreground, links, { ...result, value: data }]).proof.status).toBe(
    'matched',
  );
});
it.each([
  ['Amount:', '1.0 service', '2.0 service'],
  ['Amount:', '2.0 service', '1.0 service'],
  ['Amount:', '1.0 service', '1.0 service'],
  ['Product system:', 'U02', 'Other system'],
  ['Impact method:', 'A', 'B'],
])('rejects repeated setup labels in both readers (%s %s / %s)', async (label, first, last) => {
  const sheets = await read(new Uint8Array(bytes('U02-openLCA.xlsx')));
  const row = header(worksheet(sheets, 'Calculation setup'), label);
  row[row.indexOf(label) + 1] = first;
  row.push(label, last);
  expect(() => contributionBook(sheets)).toThrow('duplicateSetting');
  expect(() => scenarioBook(sheets)).toThrow('duplicateSetting');
});

it('keeps blank locations and unrelated notes but rejects a second location label', async () => {
  const sheets = await read(new Uint8Array(bytes('U02-openLCA.xlsx')));
  const label = 'Reference process location:';
  const row = header(worksheet(sheets, 'Calculation setup'), label);
  row.push(null, 'Notes', 'U02');
  expect(scenarioBook(sheets).context[label]).toBe('');
  expect(contributionBook(sheets).referenceAmount).toBe('1.0 service');
  row.push(label, 'GLO');
  expect(() => scenarioBook(sheets)).toThrow('duplicateSetting');
});

it.each([
  ['Result', 0.07082],
  ['Impact category UUID', 'f0cc10cf-ba43-479e-ae88-72e45d7dc9d0'],
  ['Impact category', 'Other score'],
  ['Reference unit', 'kg'],
] as const)(
  'rejects duplicate %s columns in Impacts regardless of order',
  async (label, conflict) => {
    const sheets = await read(new Uint8Array(bytes('U02-openLCA.xlsx')));
    const totals = worksheet(sheets, 'Impacts');
    const labels = header(totals, 'Impact category UUID');
    const row = totals[totals.length - 1];
    const index = labels.indexOf(label);
    const original = row[index];
    labels.push(label);
    for (const [first, last] of [
      [original, conflict],
      [conflict, original],
      [original, original],
    ]) {
      row[index] = first;
      row[labels.length - 1] = last;
      expect(() => contributionBook(sheets)).toThrow('duplicateColumn');
      expect(() => scenarioBook(sheets)).toThrow('duplicateColumn');
    }
  },
);

it('checks direct category columns without restricting unrelated columns in Impacts', async () => {
  const sheets = await read(new Uint8Array(bytes('U02-openLCA.xlsx')));
  const totals = worksheet(sheets, 'Impacts');
  header(totals, 'Impact category UUID').push(null, 'Notes');
  totals[totals.length - 1].push(null, 'U02');
  expect(scenarioBook(sheets).results[0].value).toBe(0.08282);
  expect(reviewSource(contributionBook(sheets), [foreground, links, result]).proof.status).toBe(
    'matched',
  );
  const direct = worksheet(sheets, directSheet);
  header(direct, 'Impact category UUID').push('Impact category UUID');
  expect(() => contributionBook(sheets)).toThrow('duplicateColumn');
});

it('requires exactly the same category IDs in both sheets and the calculation', async () => {
  const sheets = await read(new Uint8Array(bytes('U02-openLCA.xlsx')));
  const totals = worksheet(sheets, 'Impacts');
  const direct = worksheet(sheets, directSheet);
  const data = boundResult();
  const check = () =>
    reviewSource(contributionBook(sheets), [foreground, links, { ...result, value: data }]);
  const id = 'f0cc10cf-ba43-479e-ae88-72e45d7dc9d0';
  for (const rows of [totals, direct]) {
    const extra = rows.at(-1)?.slice();
    if (!extra) throw Error('missing fixture row');
    extra[header(rows, 'Impact category UUID').indexOf('Impact category UUID')] = id;
    rows.push(extra);
    expect(check().proof.status).toBe('mismatch');
  }
  // A second category in the workbook must also occur exactly once in the report.
  const second = structuredClone(data.impacts[0]);
  data.impacts.unshift(second);
  expect(check().proof.status).toBe('mismatch');
  second.category['@id'] = 'f0cc10d0-ba43-479e-ae88-72e45d7dc9d0';
  expect(check().proof.status).toBe('mismatch');
  second.category['@id'] = id;
  expect(check().proof.status).toBe('matched');
  totals.pop();
  expect(check().proof.status).toBe('mismatch');
});
it('rejects a changed method, target UUID, unit or model reference amount', () => {
  const data = boundResult();
  const check = () => reviewSource(book, [foreground, links, { ...result, value: data }]);
  data.setup.amount = 2;
  expect(check().reason).toBe('amount');
  data.setup.amount = 1;
  data.unit_label_user_asserted = 'kg';
  expect(check().reason).toBe('amount');
  data.unit_label_user_asserted = 'service';
  data.impact_method.name += ' v2';
  expect(check().reason).toBe('method');
  data.setup.target['@id'] = data.impact_method['@id'];
  expect(check().reason).toBe('system');
});
it('rejects equal totals with swapped process amounts, zero changes, duplicate or missing providers', () => {
  const data = boundResult();
  const c = data.impacts[0].contributions;
  const check = () => reviewSource(book, [foreground, links, { ...result, value: data }]);
  [c[1].amount, c[2].amount] = [c[2].amount, c[1].amount];
  expect(check().reason).toBe('results');
  [c[1].amount, c[2].amount] = [c[2].amount, c[1].amount];
  c[0].amount = 1e-17;
  expect(check().reason).toBe('results');
  c[0].amount = 0;
  c[0].techFlow.provider = c[4].techFlow.provider;
  expect(check().reason).toBe('results');
  c.shift();
  expect(check().reason).toBe('results');
});
it('requires matching exchange keys and consistent providers even if all statuses say linked', () => {
  const data = JSON.parse(bytes('system.json').toString());
  const check = () => reviewSource(book, [foreground, { ...links, value: data }, result]);
  data.exchanges[0].actual_providers = ['wrong'];
  expect(check().reason).toBe('provider');
  data.exchanges[0].exchange_key = data.exchanges[1].exchange_key;
  expect(check().proof.status).toBe('mismatch');
});

it('keeps a quantity mismatch visible with all providers linked and checks the calculation basis', () => {
  const data = JSON.parse(bytes('system.json').toString());
  const { setup, unit_label_user_asserted } = JSON.parse(bytes('impact-system-1.json').toString());
  data.model_reference = {
    amount: setup.amount,
    unit: unit_label_user_asserted,
    unit_uuid: setup.unit['@id'],
    property_uuid: setup.flowProperty['@id'],
  };
  const first = data.exchanges.find(
    (r: { exchange_key: string }) => r.exchange_key === 'activity:precursor',
  );
  Object.assign(first, { model_unit: 'g', model_amount: 0.6 });
  const review = () => reviewSource(book, [foreground, { ...links, value: data }, result]);
  expect(review().proof).toMatchObject({
    status: 'mismatch',
    linked: 7,
    quantities_checked: 1,
    quantity_conflicts: [{ key: 'activity:precursor', model: 0.6 }],
  });
  first.model_amount = 0.9;
  expect(review().proof).toMatchObject({ status: 'matched', quantity_conflicts: [] });
  data.model_reference.amount = 2;
  expect(review().reason).toBe('amount');
  data.model_reference.amount = 1;
  first.model_unit = 'kg';
  expect(review().proof.status).toBe('mismatch');
});

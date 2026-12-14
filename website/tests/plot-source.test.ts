import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import read from 'read-excel-file/browser';
import { expect, it } from 'vitest';
import { contributionBook } from '../src/lib/io/contributions';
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
const result = evidence('impact-system-1.json');

it('checks workbook content, independent of the process ordering', () => {
  const data = JSON.parse(bytes('impact-system-1.json').toString());
  data.impacts[0].contributions.reverse();
  expect(reviewSource(book, [foreground, links, { ...result, value: data }]).proof.status).toBe(
    'matched',
  );
});
it('rejects a changed method, target UUID, unit or model reference amount', () => {
  const data = JSON.parse(bytes('impact-system-1.json').toString());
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
  const data = JSON.parse(bytes('impact-system-1.json').toString());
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

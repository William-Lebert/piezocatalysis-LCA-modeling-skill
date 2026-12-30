import { expect, test } from 'vitest';
import { citation } from '../src/lib/citation';

const concept = '10.5281/zenodo.23813629';
const doi = '10.5281/zenodo.25625835';
const released = 'version: 2.7.0\ndoi: ' + doi;
const pending = 'version: 2.8.0';
const badge = `[![DOI](https://zenodo.org/badge/DOI/${concept}.svg)](https://doi.org/${concept})`;
const current = `## 软件引用 / Software citation
Skill (v2.8.0) [Metadata](CITATION.cff)`;
const archive = `## 正式归档引用 / Archived software citation
Skill (v2.7.0). [版本 DOI / Version DOI](https://doi.org/${doi})
[Concept DOI](https://doi.org/${concept})`;
const before = [badge, current, archive].join('\n');
const after = [badge, archive].join('\n');

test('A pending citation keeps the DOI with its archived version', () => {
  expect(citation(pending, before)).toEqual({ version: '2.8.0', archive: '2.7.0', doi, concept });
});

test('An archived citation matches the CFF and README, also with CRLF', () => {
  expect(citation(released.replaceAll('\n', '\r\n'), after.replaceAll('\n', '\r\n'))).toEqual({
    version: '2.7.0',
    archive: '2.7.0',
    doi,
    concept,
  });
});

test.each([
  ['missing archive', pending, badge + '\n' + current],
  ['duplicate archive', pending, before + '\n' + archive],
  ['extra DOI link', pending, before + ' [extra](https://doi.org/' + doi + ')'],
  ['duplicate version', pending + '\n' + pending, before],
  ['missing current section', pending, after],
  ['unrelated version', pending, before.replace('v2.8.0', 'v2.9.0')],
  ['current section borrowing a DOI', pending, before.replace('Skill', 'Skill ' + doi)],
  ['pending CFF borrowing the archived DOI', pending + '\ndoi: ' + doi, before],
  ['empty DOI field', pending + '\ndoi: ', before],
  ['mismatched DOI', released + '1', after],
  ['duplicate DOI field', released + '\ndoi: ' + doi, after],
  ['concept DOI as version DOI', pending, before.replace(doi, concept)],
  ['version and DOI on different lines', pending, before.replace('0). [', '0).\n[')],
  ['unconfirmed archive', pending, before.replace('v2.7.0', 'v2.8.0')],
])('Reject %s', (_, cff, readme) => {
  expect(() => citation(cff, readme)).toThrow();
});

// Build-time allowlist. Expose only the named fields, never whole source documents.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import pkg from '../../package.json';
const read = (name: string) => readFileSync('../' + name, 'utf8');
function extract(text: string, re: RegExp) {
  const m = text.match(re);
  if (!m) throw Error('Missing published metadata: ' + re.source);
  return m[1];
}
const cff = read('CITATION.cff'),
  readme = read('README.md');
const archive = extract(cff, /^version: ([\d.]+)$/m),
  doi = extract(cff, /^doi: (10\.\d+\/zenodo\.\d+)$/m);
const concept = extract(readme, /badge\/DOI\/(10\.\d+\/zenodo\.\d+)\.svg/);
const development = extract(read('CHANGELOG.md'), /^## (\d+\.\d+\.\d+) /m);
if (
  !readme.includes('https://doi.org/' + doi) ||
  !cff.includes('license: MIT') ||
  !read('NOTICE.md').includes('commercial LCA database') ||
  !read('platforms/README.md').includes('openLCA 2.7.0')
)
  throw Error('Review source and licensing metadata.');
const status = read('docs/development/DEVELOPMENT_STATUS.md').split('## v')[0];
if (
  !/T-902 \*\*PARTIAL\*\*/.test(status) ||
  !status.split('\n').some((l) => l.includes('T-905') && l.includes('NOT_EVALUATED'))
)
  throw Error('Review scientific evidence before publishing.');
export const meta = {
  title: extract(cff, /^title: "([^"]+)"$/m),
  web: pkg.version,
  archive,
  doi,
  concept,
  development,
  license: 'MIT',
  sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  built: new Date().toISOString().slice(0, 10),
  author: extract(cff, /given-names: "([^"]+)"/) + ' ' + extract(cff, /family-names: "([^"]+)"/),
};

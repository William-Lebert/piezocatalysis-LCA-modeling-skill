import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const read = (path) => readFileSync(path, 'utf8');
const lock = JSON.parse(read('package-lock.json'));
// Include the installed production dependencies' distributed notices. Optional
// platform binaries absent on this host are listed with their declared licence.
const lines = [
  read('../LICENSE'),
  read('../NOTICE.md'),
  read('src/assets/footer-icons/NOTICES.txt'),
  '\nLocked production dependencies',
];
const sorted = Object.entries(lock.packages)
  .filter(([p, v]) => p && !v.dev)
  .sort(([a], [b]) => a.localeCompare(b));
for (const [path, entry] of sorted)
  lines.push(
    path.replaceAll('node_modules/', '') +
      ' ' +
      entry.version +
      ' · ' +
      (entry.license || 'See upstream package'),
  );
for (const [path] of sorted) {
  let names;
  try {
    names = readdirSync(path, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') continue;
    throw e;
  }
  for (const file of names.filter(
    (f) => f.isFile() && /^(licen[sc]e|copying|notice)([.\-]|$)/i.test(f.name),
  )) {
    lines.push('\n' + path + ' / ' + file.name, read(join(path, file.name)));
  }
}
writeFileSync('dist/third-party.txt', lines.join('\n') + '\n');

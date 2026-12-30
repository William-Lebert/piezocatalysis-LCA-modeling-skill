// Only the paired version and DOI in the archived citation identify a Zenodo record.
// CITATION.cff can describe a newer build whose DOI has not been assigned yet.
function one(text: string, pattern: RegExp) {
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1) throw Error('Missing or ambiguous citation: ' + pattern.source);
  return matches[0];
}

function section(readme: string, heading: string) {
  const parts = readme.split(/^## /m).filter((s) => s.startsWith(heading + '\n'));
  if (parts.length !== 1) throw Error('Expected one README section: ' + heading);
  return parts[0];
}

export function citation(cff: string, readme: string) {
  const [, version] = one(cff, /^version: (\d+\.\d+\.\d+)$/gm);
  const doc = readme.replaceAll('\r\n', '\n');
  const [, concept] = one(
    doc,
    /badge\/DOI\/(10\.5281\/zenodo\.\d+)\.svg\)\]\(https:\/\/doi\.org\/\1\)/g,
  );
  const archived = section(doc, '正式归档引用 / Archived software citation');
  const [, archive, doi] = one(
    archived,
    /\(v(\d+\.\d+\.\d+)\).*?\[版本 DOI \/ Version DOI\]\(https:\/\/doi\.org\/(10\.5281\/zenodo\.\d+)\)/g,
  );
  if (
    doi === concept ||
    (archived.match(/\]\(https:\/\/doi\.org\//g) ?? []).length !== 2 ||
    !archived.includes('](https://doi.org/' + concept + ')')
  )
    throw Error('The archive needs distinct version and concept DOIs.');

  const fields = cff.split(/\r?\n/).filter((line) => /^doi\s*:/.test(line));
  if (fields.length) {
    if (fields.length !== 1 || fields[0] !== 'doi: ' + doi || version !== archive)
      throw Error('CITATION.cff does not match the archived version and DOI.');
  } else {
    const current = section(doc, '软件引用 / Software citation');
    if (
      version.localeCompare(archive, 'en', { numeric: true }) <= 0 ||
      !current.includes('(v' + version + ')') ||
      !current.includes('](CITATION.cff)') ||
      current.includes('10.5281/zenodo.')
    )
      throw Error('Expected a separate software citation for the unarchived version.');
  }
  return { version, archive, doi, concept };
}

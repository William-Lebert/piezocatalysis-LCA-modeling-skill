import type { APIRoute } from 'astro';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { batchFiles } from '../../lib/workflows/handoff';
export const getStaticPaths = () =>
  batchFiles.map((file) => ({ params: { name: file.slice(0, -5) } }));
export const GET: APIRoute = async ({ params }) => {
  const file = params.name + '.json';
  if (!batchFiles.includes(file)) return new Response(null, { status: 404 });
  const url = resolve('../piezocatalysis-lca-modeling/assets/examples/synthetic-cycles', file);
  return new Response(await readFile(url), { headers: { 'Content-Type': 'application/json' } });
};

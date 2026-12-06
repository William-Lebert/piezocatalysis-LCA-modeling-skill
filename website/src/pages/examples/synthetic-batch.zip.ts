import type { APIRoute } from 'astro';
import { execFileSync } from 'node:child_process';
import { batchFiles } from '../../lib/workflows/handoff';

export const GET: APIRoute = () => {
  const archive = execFileSync(process.env.PYTHON || 'python', [
    'scripts/batch-archive.py',
    ...batchFiles,
  ]);
  return new Response(new Uint8Array(archive), { headers: { 'Content-Type': 'application/zip' } });
};

import type { Sheet } from 'read-excel-file/browser';
import { worksheet } from './contributions';
export type UpstreamNode = {
  row: number;
  name: string;
  parent: number | null;
  children: number[];
  amount: number | null;
  amountUnit: string | null;
  result: number | null;
  direct: number | null;
};
function numeric(value: unknown) {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('number');
  return value;
}
export function upstreamBook(sheets: Sheet[]) {
  const [title, labels, ...rows] = worksheet(sheets, 'Upstream tree');
  const prefix = 'Upstream contributions to: ';
  const heading = title?.[0];
  if (
    typeof heading !== 'string' ||
    !heading.startsWith(prefix) ||
    !heading.slice(prefix.length).trim() ||
    labels?.[0] !== 'Processes'
  )
    throw Error('format');
  const col = labels.indexOf('Required amount');
  const match = String(labels[col + 2]).match(/^Result \[(.+)\]$/);
  if (
    col < 1 ||
    labels[col + 1] !== 'Unit' ||
    !match ||
    labels[col + 3] !== 'Direct contribution [' + match[1] + ']'
  )
    throw Error('unit');
  const nodes: UpstreamNode[] = [];
  const path: number[] = [];
  for (const [index, r] of rows.entries()) {
    if (r.every((v) => v == null)) continue;
    const depth = r.slice(0, col).findIndex((v) => v != null);
    const name = r[depth];
    if (
      depth < 0 ||
      typeof name !== 'string' ||
      !name.trim() ||
      r.slice(depth + 1, col).some((v) => v != null) ||
      depth > path.length ||
      (depth === 0 && nodes.length)
    )
      throw Error('path');
    const quantityUnit = r[col + 1];
    if (quantityUnit != null && typeof quantityUnit !== 'string') throw Error('format');
    const parent = depth ? path[depth - 1] : null;
    const id = nodes.length;
    nodes.push({
      row: index + 3,
      name,
      parent,
      children: [],
      amount: numeric(r[col]),
      amountUnit: quantityUnit ?? null,
      result: numeric(r[col + 2]),
      direct: numeric(r[col + 3]),
    });
    if (parent !== null) nodes[parent].children.push(id);
    path.length = depth;
    path.push(id);
  }
  if (!nodes.length) throw Error('format');
  return { indicator: heading.slice(prefix.length), unit: match[1], nodes };
}
export type Part = { kind: 'upstream' | 'direct' | 'balance'; node: number; value: number | null };
export function breakdown(nodes: UpstreamNode[], id: number) {
  const node = nodes[id];
  const parts: Part[] = node.children.map((i) => ({
    kind: 'upstream',
    node: i,
    value: nodes[i].result,
  }));
  parts.push({ kind: 'direct', node: id, value: node.direct });
  // openLCA can leave direct contributions blank. Any visible imbalance remains unattributed.
  if (node.result === null || parts.some((p) => p.kind === 'upstream' && p.value === null))
    return { parts, complete: false };
  const sum = parts.reduce((s, p) => s + (p.value ?? 0), 0);
  const gross = parts.reduce((s, p) => s + Math.abs(p.value ?? 0), 0);
  const balance = node.result - sum;
  if (!Number.isFinite(gross) || !Number.isFinite(balance)) return { parts, complete: false };
  if (Math.abs(balance) > 1e-10 * Math.max(Math.abs(node.result), gross))
    parts.push({ kind: 'balance', node: id, value: balance });
  const drawableMagnitude = parts.reduce((s, p) => s + Math.abs(p.value ?? 0), 0);
  return { parts, complete: Number.isFinite(drawableMagnitude) };
}

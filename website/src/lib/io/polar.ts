import type { contributionBook, Series } from './contributions';

export type PlotBook = ReturnType<typeof contributionBook>;

export function radarData(book: PlotBook, axes: string[], processIds: string[]) {
  if (axes.length < 3 || axes.length > 8) throw Error('axes');
  const series = axes.map((id) => {
    try {
      const item = book.series(id);
      if (item.total <= 0 || item.rows.some((r) => r.amount < 0)) throw Error('signed');
      return item;
    } catch (e) {
      throw Error(e instanceof Error ? e.message : 'format', {
        cause: book.categories.find((c) => c.id === id)?.name,
      });
    }
  });
  // Workbook columns have stable process UUIDs. Each category sorts contributions independently.
  const profiles = processIds.map((id) => {
    const process = book.processes.find((p) => p.id === id);
    if (!process) throw Error('identity');
    const values = series.map((s) => {
      const row = s.rows.find((r) => r.id === id);
      if (!row) throw Error('identity');
      return { amount: row.amount, share: row.amount / s.total };
    });
    return { ...process, values };
  });
  return {
    kind: 'radar' as const,
    normalization: 'direct contribution / Impacts result',
    axes: series.map((s) => ({ id: s.id, name: s.name, unit: s.unit, total: s.total })),
    profiles,
  };
}

export function roseData(series: Series, processes: PlotBook['processes']) {
  // Keep the Excel column order even as the selected category changes.
  const byId = new Map(series.rows.map((row) => [row.id, row.amount]));
  const max = Math.max(...series.rows.map((r) => Math.abs(r.amount)));
  const sectors = processes.map((p) => {
    const amount = byId.get(p.id);
    if (amount === undefined) throw Error('identity');
    return { ...p, amount, radius: max === 0 ? 0 : Math.sqrt(Math.abs(amount) / max) };
  });
  return {
    kind: 'rose' as const,
    normalization: 'equal angles, area proportional to absolute direct contribution',
    id: series.id,
    name: series.name,
    unit: series.unit,
    total: series.total,
    sectors,
  };
}
export type PolarData = ReturnType<typeof radarData> | ReturnType<typeof roseData>;

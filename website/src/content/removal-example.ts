// Common volume (L) and exact influent/effluent concentrations (mg/L).
export const removalExample = { volume: '1', cin: '20', cout: '5' };

export function exampleEffluent(value: string | null) {
  return value !== null &&
    /^(0|[1-9]\d*)$/.test(value) &&
    Number(value) <= Number(removalExample.cin)
    ? value
    : removalExample.cout;
}

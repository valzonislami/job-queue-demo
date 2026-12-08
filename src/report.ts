export type Sale = { sku: string; units: number; unitCents: number };
export class InputError extends Error {}

export function parseSales(value: unknown): Sale[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100)
    throw new InputError("Provide an array of 1 to 100 sales.");
  return value.map((row) => {
    if (
      !row ||
      typeof row.sku !== "string" ||
      !/^[A-Z0-9-]{1,32}$/.test(row.sku) ||
      !Number.isInteger(row.units) ||
      row.units < 1 ||
      row.units > 10000 ||
      !Number.isInteger(row.unitCents) ||
      row.unitCents < 0 ||
      row.unitCents > 1000000
    )
      throw new InputError(
        "Each sale needs a SKU, 1–10000 units and a unit price of 0–1000000 cents.",
      );
    return { sku: row.sku, units: row.units, unitCents: row.unitCents };
  });
}

export function summarize(sales: Sale[]) {
  const bySku = new Map<string, number>();
  for (const { sku, units, unitCents } of sales)
    bySku.set(sku, (bySku.get(sku) ?? 0) + units * unitCents);
  return {
    totalCents: [...bySku.values()].reduce((a, b) => a + b, 0),
    bySku: [...bySku]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([sku, revenueCents]) => ({ sku, revenueCents })),
  };
}

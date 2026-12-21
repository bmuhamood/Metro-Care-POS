// Barcodes printed by price-computing / label scales (EAN-13 starting with 2):
//   2 PPPPPP WWWWW C   -> P = product code (6 digits), W = weight in grams (5 digits), C = check digit.
// The product's "barcode" field holds the 6-digit product code (or those 6 digits with the leading 2).

export interface ScaleBarcode {
  plu: string;
  grams: number;
}

export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function parseScaleBarcode(code: string): ScaleBarcode | null {
  const c = (code || '').trim();
  if (!/^2\d{12}$/.test(c)) return null;
  if (ean13CheckDigit(c.slice(0, 12)) !== Number(c[12])) return null;
  return { plu: c.slice(1, 7), grams: Number(c.slice(7, 12)) };
}

/** Quantity in the product's base unit for a weight in grams (kg, g supported). */
export function gramsToBaseQty(grams: number, baseUnit: string): number | null {
  const u = (baseUnit || '').toLowerCase();
  if (u === 'kg') return Number((grams / 1000).toFixed(3));
  if (u === 'g') return grams;
  return null;
}

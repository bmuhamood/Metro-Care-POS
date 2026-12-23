// Internal barcode generation for products that don't already have a real
// manufacturer barcode. We generate Code 128 (not EAN-13): Code 128 can encode
// any letters and digits, needs no GS1 prefix allocation, and is what every
// label printer and USB/camera scanner reads natively, so there is no risk of
// accidentally minting a number that collides with a real retail product.

/** A short, readable internal code, e.g. "MC-00001234". Not a real GS1 number. */
export function generateInternalCode(existing: Iterable<string>, prefix = 'MC'): string {
  const taken = new Set(existing);
  let n = 1;
  const make = (k: number) => `${prefix}-${String(k).padStart(8, '0')}`;
  while (taken.has(make(n))) n += 1;
  return make(n);
}

/** True for codes this app generated itself (so the UI can label them as "internal"). */
export function isInternalCode(code: string): boolean {
  return /^MC-\d{8}$/.test((code || '').trim());
}

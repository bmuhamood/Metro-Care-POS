// International retail barcode/POS decode rules (GS1 GTIN check digit + duplicate-read suppression).
// A physical barcode presentation must produce exactly ONE sale action, while a deliberate
// rescan of the same item is allowed and asks for confirmation before adding another unit.

/** Ignore repeated identical decodes from one camera presentation (GS1/retail POS practice: 1-2s). */
export const SAME_CODE_COOLDOWN_MS = 1500;
/** Settle debounce between two different decodes so a single shaky frame cannot fire twice. */
export const ANY_CODE_COOLDOWN_MS = 250;

/**
 * Clean invisible characters/whitespace added by OCR or camera decode wrappers, and
 * unwrap GS1 Digital Link QR URLs to their GTIN.
 * Example: https://gs1kenya.org/01/6161116390073?3103=000500 -> 6161116390073
 * 14-digit GTINs with a leading indicator "0" normalize to their 13-digit EAN/UPC form
 * (the mod-10 check digit is identical). Plain barcodes / alphanumeric SKUs are unchanged.
 */
export function normalizeBarcode(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF\u0000-\u001F\u007F]/g, '')
    .trim();
  const gs1 = /(?:^|\/)\s*01\s*\/\s*(\d{8,14})(?=$|[/?\s])/.exec(cleaned);
  if (gs1) {
    const gtin = gs1[1];
    if (/^0\d{13}$/.test(gtin)) return gtin.slice(1);
    return gtin;
  }
  return cleaned;
}

/** Keys a code can match under when looking up products (handles stored URLs, case and leading 0). */
export function barcodeMatchKeys(raw: unknown): string[] {
  const cleaned = String(raw ?? '').replace(/[\u200B-\u200D\uFEFF\u0000-\u001F\u007F]/g, '').trim().toLowerCase();
  const norm = normalizeBarcode(raw).toLowerCase();
  const keys = new Set<string>();
  if (cleaned) keys.add(cleaned);
  if (norm) keys.add(norm);
  if (/^0\d{13}$/.test(norm)) keys.add(norm.slice(1));
  if (/^\d{13}$/.test(norm)) keys.add(`0${norm}`);
  return [...keys];
}

export function barcodesMatch(a: unknown, b: unknown): boolean {
  const ka = barcodeMatchKeys(a);
  if (!ka.length) return false;
  const set = new Set(barcodeMatchKeys(b));
  return ka.some((k) => set.has(k));
}

/** True for a UNIQUE violation on the product SKU (never for barcode/name duplicates). */
export function isSkuConflictError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || '');
  if (!/sku/i.test(msg)) return false;
  if (/barcode/i.test(msg) && !/products_[a-z0-9_]*sku/i.test(msg)) return false;
  return /already used|duplicate|\b23505\b|unique|already exists/i.test(msg);
}

/**
 * GS1 mod-10 check digit verification for GTIN-8 (EAN-8), GTIN-12 (UPC-A),
 * GTIN-13 (EAN-13) and GTIN-14 (ITF-14). Rejects corrupted/misread GTINs.
 * Other symbologies (Code 128/39, UPC-E, QR, internal alphanumeric SKUs) are
 * passed through: they have no single universal check digit at this layer.
 */
export function isValidBarcodeDecode(raw: string): boolean {
  const code = normalizeBarcode(raw);
  if (!code) return false;
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return true;
  const body = code.slice(0, -1);
  let sum = 0;
  let weight = 3;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

/** Stateful camera decode filter shared by the native and in-app scanners. */
export function createDecodeFilter() {
  let lastCode = '';
  let lastAt = 0;
  return {
    accept(raw: unknown, now: number = Date.now()): string | null {
      const code = normalizeBarcode(raw);
      if (!code || !isValidBarcodeDecode(code)) return null;
      if (code === lastCode && now - lastAt < SAME_CODE_COOLDOWN_MS) return null;
      if (code !== lastCode && now - lastAt < ANY_CODE_COOLDOWN_MS) return null;
      lastCode = code;
      lastAt = now;
      return code;
    },
    reset() {
      lastCode = '';
      lastAt = 0;
    },
  };
}

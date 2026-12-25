// International retail barcode/POS decode rules (GS1 GTIN check digit + duplicate-read suppression).
// A physical barcode presentation must produce exactly ONE sale action, while a deliberate
// rescan of the same item is allowed and asks for confirmation before adding another unit.

/** Ignore repeated identical decodes from one camera presentation (GS1/retail POS practice: 1-2s). */
export const SAME_CODE_COOLDOWN_MS = 1500;
/** Settle debounce between two different decodes so a single shaky frame cannot fire twice. */
export const ANY_CODE_COOLDOWN_MS = 250;

/** Clean invisible characters/whitespace added by OCR or camera decode wrappers. */
export function normalizeBarcode(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF\u0000-\u001F\u007F]/g, '')
    .trim();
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

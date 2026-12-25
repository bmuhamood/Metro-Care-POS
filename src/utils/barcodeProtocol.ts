// International retail barcode/POS decode rules (GS1 GTIN check digit + duplicate-read suppression).
// Mirrors mobile scanner logic: one physical presentation = one action; deliberate rescans
// are allowed after cooldown and handled by POS confirmation.

/** Ignore repeated identical decodes from one camera presentation (GS1/retail POS practice: ~1.5s). */
export const SAME_CODE_COOLDOWN_MS = 1500;
/** Settle debounce between two different decodes so a single shaky frame cannot fire twice. */
export const ANY_CODE_COOLDOWN_MS = 250;

export function normalizeBarcode(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF\u0000-\u001F\u007F]/g, '')
    .trim();
}

/**
 * GS1 mod-10 check digit verification for GTIN-8/12/13/14.
 * Rejects corrupted/misread GTINs. Other symbologies (Code 128/39, UPC-E, QR,
 * internal alphanumeric SKUs) are passed through.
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

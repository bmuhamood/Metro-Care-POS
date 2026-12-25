// Deterministic, collision-resistant SKU generation (never random, never a barcode).
// Tenant-scoped uniqueness is enforced by the database unique index (tenant_id, sku).

const SKU_RE = /^MC-(\d{6})-(\d{4,})$/i;

export function skuDatePart(date = new Date()): string {
  const y = String(date.getFullYear()).slice(-2);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/** Next free sequential SKU for this business, e.g. MC-261224-0017. */
export function generateUniqueSku(existingSkus: Iterable<string>, date = new Date()): string {
  const used = new Set<string>();
  let maxSeq = 0;
  for (const raw of existingSkus) {
    const s = String(raw || '').trim();
    if (!s) continue;
    used.add(s.toLowerCase());
    const match = s.toUpperCase().match(SKU_RE);
    if (match) {
      const seq = Number(match[2]);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  const day = skuDatePart(date);
  let n = maxSeq + 1;
  let candidate = `MC-${day}-${String(n).padStart(4, '0')}`;
  while (used.has(candidate.toLowerCase())) {
    n += 1;
    candidate = `MC-${day}-${String(n).padStart(4, '0')}`;
  }
  return candidate;
}

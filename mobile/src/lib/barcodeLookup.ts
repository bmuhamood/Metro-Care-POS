// Optional, best-effort barcode product-name lookup. Scanning and entry never wait
// for the network: this only fills an empty name when a confident public match exists.
// Local Ugandan products are often not listed, so an empty result is completely normal.

export type BarcodeProductInfo = { name: string };

const cache = new Map<string, BarcodeProductInfo | null>();
const TIMEOUT_MS = 2500;

export function isLookupBarcode(code: string): boolean {
  return /^\d{8,14}$/.test(code);
}

export async function lookupProductName(code: string): Promise<BarcodeProductInfo | null> {
  const key = code.trim();
  if (!isLookupBarcode(key)) return null;
  if (cache.has(key)) return cache.get(key) || null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(key)}.json?fields=product_name,brands`,
      { signal: controller.signal, headers: { Accept: 'application/json' } },
    );
    if (!res.ok) throw new Error('Lookup unavailable');
    const json: any = await res.json();
    const p = json?.product;
    const name = String(p?.product_name || p?.product_name_en || '').trim();
    const info: BarcodeProductInfo | null = json?.status === 1 && name ? { name: name.slice(0, 120) } : null;
    cache.set(key, info);
    return info;
  } catch {
    // Offline, slow or not found: silently continue without blocking the cashier.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

import type { Sale, Product, BranchStock } from '../types';

export interface NegotiatedSummary {
  /** Number of sale lines sold at a price different from the catalog price. */
  lines: number;
  /** Number of sales containing at least one negotiated price. */
  sales: number;
  /** Total shillings given off catalog price (positive difference). */
  given: number;
  /** Total shillings charged above catalog price (positive magnitude). */
  extra: number;
  /** given - extra (negative means total concessions). */
  netImpact: number;
  todayLines: number;
  todayGiven: number;
  todayExtra: number;
  /** Recent negotiated lines for display in dashboards. */
  recent: { saleId: string; invoiceNumber: string; productName: string; qty: number; catalogPrice: number; soldPrice: number; diff: number; createdAt: string }[];
}

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * A negotiated price is any sale line whose unit price differs from the catalog price
 * for that product/unit/branch at the time of sale. This works with historical sales
 * because it derives the expected price from the preserved unit_price, quantity,
 * conversion_factor and current product/branch catalog.
 */
export function summarizeNegotiated(
  sales: Sale[],
  products: Product[],
  branchStocks: BranchStock[],
): NegotiatedSummary {
  const today = localDay(new Date());
  const result: NegotiatedSummary = { lines: 0, sales: 0, given: 0, extra: 0, netImpact: 0, todayLines: 0, todayGiven: 0, todayExtra: 0, recent: [] };
  const productById = new Map(products.map((p) => [p.id, p]));
  const stockKey = (branchId: string, productId: string) => `${branchId}::${productId}`;
  const stockByKey = new Map(branchStocks.map((bs) => [stockKey(bs.branchId, bs.productId), bs]));
  const negotiatedSaleIds = new Set<string>();

  for (const sale of sales) {
    if (sale.isReturned) continue;
    for (const item of sale.items || []) {
      const product = productById.get(item.productId);
      if (!product) continue;
      const factor = item.conversionFactor != null && item.conversionFactor > 0
        ? item.conversionFactor
        : (product.sellingUnits || []).find((u) => item.unitLabel && u.label === item.unitLabel)?.factorToBase || 1;
      const stock = stockByKey.get(stockKey(sale.branchId, item.productId));
      const basePrice = stock?.sellingPrice != null && stock.sellingPrice > 0 ? stock.sellingPrice : product.sellingPrice;
      const unitCatalog = (product.sellingUnits || []).find(
        (u) => Math.abs(u.factorToBase - factor) < 1e-6 && u.price != null && u.price > 0,
      )?.price ?? Math.round(basePrice * factor * 100) / 100;
      if (Math.abs(item.unitPrice - unitCatalog) < 0.5) continue;

      const diff = Math.round((unitCatalog - item.unitPrice) * item.quantity * 100) / 100;
      const isToday = localDay(new Date(sale.createdAt)) === today;
      result.lines += 1;
      result.netImpact += diff;
      if (diff > 0) result.given += diff; else result.extra += -diff;
      negotiatedSaleIds.add(sale.id);
      if (isToday) {
        result.todayLines += 1;
        if (diff > 0) result.todayGiven += diff; else result.todayExtra += -diff;
      }
      result.recent.push({
        saleId: sale.id,
        invoiceNumber: sale.invoiceNumber,
        productName: product.name,
        qty: item.quantity,
        catalogPrice: unitCatalog,
        soldPrice: item.unitPrice,
        diff,
        createdAt: sale.createdAt,
      });
    }
  }
  result.sales = negotiatedSaleIds.size;
  result.recent.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return result;
}

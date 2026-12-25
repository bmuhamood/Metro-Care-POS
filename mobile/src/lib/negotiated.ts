import type { Sale, Product, BranchStock } from './api';

export interface NegotiatedSummary {
  lines: number;
  sales: number;
  given: number;
  extra: number;
  netImpact: number;
  todayLines: number;
  todayGiven: number;
  todayExtra: number;
}

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Counts sale lines whose unit price differs from the catalog price for that product/unit/branch. */
export function summarizeNegotiated(sales: Sale[], products: Product[], branchStocks: BranchStock[]): NegotiatedSummary {
  const today = localDay(new Date());
  const result: NegotiatedSummary = { lines: 0, sales: 0, given: 0, extra: 0, netImpact: 0, todayLines: 0, todayGiven: 0, todayExtra: 0 };
  const productById = new Map(products.map((p) => [p.id, p]));
  const stockByKey = new Map(branchStocks.map((bs) => [`${bs.branchId}::${bs.productId}`, bs]));
  const negotiatedSaleIds = new Set<string>();

  for (const sale of sales) {
    if (sale.isReturned) continue;
    for (const item of sale.items || []) {
      const product = productById.get(item.productId);
      if (!product) continue;
      const factor = item.conversionFactor != null && item.conversionFactor > 0
        ? item.conversionFactor
        : (product.sellingUnits || []).find((u) => item.unitLabel && u.label === item.unitLabel)?.factorToBase || 1;
      const stock = stockByKey.get(`${sale.branchId}::${item.productId}`);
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
    }
  }
  result.sales = negotiatedSaleIds.size;
  return result;
}

import React from 'react';
import { canSeeCosts } from '../../services/api';
import {
  X,
  Edit2,
  Package as PackageIcon,
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  CalendarClock,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity } from '../../data/seedData';
import { Product } from '../../types';
import { ProductThumb } from '../ui/ProductThumb';
import { can } from '../../utils/permissions';
import { PackageBarcodes } from './PackageBarcodes';

interface Props {
  product: Product | null;
  onClose: () => void;
  onEdit: (product: Product) => void;
}

const MOVEMENT_LABELS: Record<string, { label: string; color: string }> = {
  sale: { label: 'Sale', color: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
  return: { label: 'Return', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' },
  manual_add: { label: 'Stock Added', color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' },
  manual_reduce: { label: 'Stock Reduced', color: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' },
  adjustment: { label: 'Adjustment', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' },
  transfer_in: { label: 'Transfer In', color: 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400' },
  transfer_out: { label: 'Transfer Out', color: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400' },
  initial: { label: 'Initial Stock', color: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300' },
};

export const ProductDetails: React.FC<Props> = ({ product, onClose, onEdit }) => {
  const { branches, branchStocks, sales, stockMovements, users, categories, suppliers, currentUser } = useStore();

  if (!product) return null;

  const canManage = can(currentUser, 'products.manage');
  const category = categories.find((c) => c.id === product.categoryId);
  const supplier = suppliers.find((s) => s.id === product.supplierId);

  const branchRows = branchStocks
    .filter((bs) => bs.productId === product.id)
    .map((bs) => ({
      branchId: bs.branchId,
      quantity: bs.quantity,
      updatedAt: bs.lastUpdated,
    }));

  const totalStock = branchRows.reduce((sum, r) => sum + r.quantity, 0);
  const isLowStock = totalStock > 0 && totalStock <= product.minimumStock;
  const isOutOfStock = totalStock === 0;

  const profitPerUnit = product.sellingPrice - product.buyingPrice;
  const marginPercent = product.buyingPrice > 0
    ? Math.round((profitPerUnit / product.buyingPrice) * 1000) / 10
    : null;

  // Product sales (newest first)
  const prodSales = sales
    .filter((s) => s.items.some((i) => i.productId === product.id))
    .map((s) => ({
      sale: s,
      item: s.items.find((i) => i.productId === product.id)!,
    }))
    .sort((a, b) => b.sale.createdAt.localeCompare(a.sale.createdAt))
    .slice(0, 8);

  const totalUnitsSold = sales
    .filter((s) => !s.isReturned)
    .reduce(
      (sum, s) =>
        sum +
        s.items
          .filter((i) => i.productId === product.id)
          .reduce((itemSum, i) => itemSum + i.quantity, 0),
      0
    );

  const totalSalesValue = sales
    .filter((s) => !s.isReturned)
    .reduce(
      (sum, s) =>
        sum +
        s.items
          .filter((i) => i.productId === product.id)
          .reduce((itemSum, i) => itemSum + i.total, 0),
      0
    );

  const prodMovements = stockMovements
    .filter((m) => m.productId === product.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8);

  // Expiry info
  let expiryLabel: string | null = null;
  let expiryColor = '';
  if (product.expiryDate) {
    const days = Math.ceil(
      (new Date(product.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );
    if (days < 0) {
      expiryLabel = `Expired ${Math.abs(days)} day(s) ago`;
      expiryColor = 'text-red-600 dark:text-red-400';
    } else if (days === 0) {
      expiryLabel = 'Expires today';
      expiryColor = 'text-red-600 dark:text-red-400';
    } else if (days <= 30) {
      expiryLabel = `${days} day(s) left`;
      expiryColor = 'text-yellow-600 dark:text-yellow-400';
    } else {
      expiryLabel = `${days} day(s) left`;
      expiryColor = 'text-emerald-600 dark:text-emerald-400';
    }
  }

  const userNameFor = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : 'System';
  };

  const branchNameFor = (id: string) =>
    branches.find((b) => b.id === id)?.name || 'Unknown Branch';

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

  const fmtDateTime = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0"
        onClick={onClose}
      />
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col relative">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <ProductThumb src={product.imageUrl} alt={product.name} className="w-16 h-16 rounded-xl" iconClassName="w-8 h-8" />
            <div className="min-w-0">
              <h3 className="text-xl font-semibold text-slate-800 dark:text-white break-words">
                {product.name}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {category?.name || 'No category'} · {supplier?.name || 'No supplier'}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${
                  product.isActive
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-400'
                }`}>
                  {product.isActive ? 'Active' : 'Inactive'}
                </span>
                <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${
                  isOutOfStock
                    ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                    : isLowStock
                    ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                }`}>
                  {formatQuantity(totalStock)} unit(s) in stock
                </span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg shrink-0"
          >
            <X size={20} className="text-slate-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Key figures */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-3 border border-slate-200 dark:border-slate-600">
              <p className="text-xs text-slate-500 uppercase tracking-wider">Selling Price</p>
              <p className="text-lg font-semibold text-slate-800 dark:text-white mt-1">
                {formatCurrency(product.sellingPrice)}
              </p>
            </div>
            {canSeeCosts() && (<>
            <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-3 border border-slate-200 dark:border-slate-600">
              <p className="text-xs text-slate-500 uppercase tracking-wider">Buying Price</p>
              <p className="text-lg font-semibold text-slate-800 dark:text-white mt-1">
                {formatCurrency(product.buyingPrice)}
              </p>
            </div>
            <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-3 border border-slate-200 dark:border-slate-600">
              <p className="text-xs text-slate-500 uppercase tracking-wider">Profit / Margin</p>
              <p className="text-lg font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
                {formatCurrency(profitPerUnit)}
                {marginPercent !== null && (
                  <span className="text-xs font-normal text-slate-500 ml-1">
                    ({marginPercent}%)
                  </span>
                )}
              </p>
            </div>
            </>)}
            <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-3 border border-slate-200 dark:border-slate-600">
              <p className="text-xs text-slate-500 uppercase tracking-wider">Units Sold</p>
              <p className="text-lg font-semibold text-slate-800 dark:text-white mt-1">
                {totalUnitsSold}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {formatCurrency(totalSalesValue)} revenue
              </p>
            </div>
          </div>

          {/* Details */}
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-700">
            {product.description && (
              <div className="p-4">
                <p className="text-sm text-slate-700 dark:text-slate-300">{product.description}</p>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4">
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs text-slate-500 uppercase tracking-wider">SKU</p>
                <p className="text-sm font-medium text-slate-800 dark:text-white mt-1 break-all">{product.sku}</p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs text-slate-500 uppercase tracking-wider">Barcode</p>
                <p className="text-sm font-medium text-slate-800 dark:text-white mt-1 break-all">{product.barcode || '-'}</p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs text-slate-500 uppercase tracking-wider">VAT</p>
                <p className="text-sm font-medium text-slate-800 dark:text-white mt-1">{product.vatPercent}%</p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs text-slate-500 uppercase tracking-wider">Min Stock Level</p>
                <p className="text-sm font-medium text-slate-800 dark:text-white mt-1">{product.minimumStock}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-2 gap-4 p-4">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider flex items-center gap-1">
                  <CalendarClock size={12} /> Expiry Date
                </p>
                <p className={`text-sm font-medium mt-1 ${expiryColor || 'text-slate-800 dark:text-white'}`}>
                  {product.expiryDate ? `${fmtDate(product.expiryDate)} (${expiryLabel})` : 'No expiry set'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wider">Added On</p>
                <p className="text-sm font-medium text-slate-800 dark:text-white mt-1">
                  {product.createdAt ? fmtDate(product.createdAt) : '-'}
                </p>
              </div>
            </div>
          </div>

          {/* Multiple package barcodes (e.g. bottle vs carton) */}
          {canManage && <PackageBarcodes product={product} />}

          {/* Stock per branch */}
          <div>
            <h4 className="font-semibold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
              <PackageIcon size={16} className="text-emerald-500" />
              Stock by Branch
            </h4>
            {branchRows.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center bg-slate-50 dark:bg-slate-700/30 rounded-xl border border-dashed border-slate-300 dark:border-slate-600">
                No stock recorded in any branch.
              </p>
            ) : (
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                  <thead className="bg-slate-50 dark:bg-slate-700/50">
                    <tr>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Branch</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Quantity</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Status</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden sm:table-cell">Last Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {branchRows.map((r) => {
                      const low = r.quantity > 0 && r.quantity <= product.minimumStock;
                      const out = r.quantity === 0;
                      return (
                        <tr key={r.branchId}>
                          <td className="px-4 py-3 text-sm font-medium text-slate-800 dark:text-white">
                            {branchNameFor(r.branchId)}
                          </td>
                          <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400">{formatQuantity(r.quantity)}</td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                              out
                                ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                                : low
                                ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                            }`}>
                              {out ? 'Out of stock' : low ? 'Low stock' : 'In stock'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 hidden sm:table-cell">
                            {fmtDate(r.updatedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                  </div>
              </div>
            )}
          </div>

          {/* Recent sales */}
          <div>
            <h4 className="font-semibold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
              <TrendingUp size={16} className="text-emerald-500" />
              Recent Sales
            </h4>
            {prodSales.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center bg-slate-50 dark:bg-slate-700/30 rounded-xl border border-dashed border-slate-300 dark:border-slate-600">
                No sales recorded for this product yet.
              </p>
            ) : (
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                  <thead className="bg-slate-50 dark:bg-slate-700/50">
                    <tr>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Invoice</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden sm:table-cell">Branch</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Qty</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Unit Price</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Total</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden md:table-cell">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {prodSales.map(({ sale, item }) => (
                      <tr key={sale.id}>
                        <td className="px-4 py-3 text-sm font-medium text-slate-800 dark:text-white whitespace-nowrap">
                          {sale.invoiceNumber}
                          {sale.isReturned && (
                            <span className="ml-2 inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                              Returned
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                          {branchNameFor(sale.branchId)}
                        </td>
                        <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400">{formatQuantity(item.quantity)}</td>
                        <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400">
                          {formatCurrency(item.unitPrice)}
                        </td>
                        <td className="px-4 py-3 text-sm font-semibold text-slate-800 dark:text-white whitespace-nowrap">
                          {formatCurrency(item.total)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 hidden md:table-cell">
                          {fmtDateTime(sale.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                  </div>
              </div>
            )}
          </div>

          {/* Stock movements */}
          <div>
            <h4 className="font-semibold text-slate-800 dark:text-white mb-3 flex items-center gap-2">
              <TrendingDown size={16} className="text-emerald-500" />
              Stock Movements
            </h4>
            {prodMovements.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center bg-slate-50 dark:bg-slate-700/30 rounded-xl border border-dashed border-slate-300 dark:border-slate-600">
                No stock movements recorded.
              </p>
            ) : (
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                  <thead className="bg-slate-50 dark:bg-slate-700/50">
                    <tr>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Type</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Change</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden sm:table-cell">Balance</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden lg:table-cell">By</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden md:table-cell">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {prodMovements.map((m) => {
                      const meta = MOVEMENT_LABELS[m.movementType] || {
                        label: m.movementType,
                        color: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
                      };
                      const delta = m.newStock - m.previousStock;
                      return (
                        <tr key={m.id}>
                          <td className="px-4 py-3">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${meta.color}`}>
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-sm font-medium">
                            <span className={delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                              {delta >= 0 ? '+' : ''}{formatQuantity(m.quantity)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                            {m.newStock}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 truncate hidden lg:table-cell max-w-[10rem]">
                            {userNameFor(m.userId)}
                            <span className="block text-slate-400">{branchNameFor(m.branchId)}</span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 hidden md:table-cell">
                            {fmtDateTime(m.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                  </div>
              </div>
            )}
          </div>

          {!product.isActive && (
            <div className="flex items-center gap-2 px-4 py-3 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-xl text-sm text-yellow-700 dark:text-yellow-400">
              <ShieldAlert size={16} />
              This product is inactive and hidden from the POS. Reactivate it to make it saleable again.
            </div>
          )}
        </div>

        {/* Footer */}
        {canManage && (
          <div className="p-5 border-t border-slate-200 dark:border-slate-700 flex justify-end">
            <button
              onClick={() => onEdit(product)}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2 transition-colors"
            >
              <Edit2 size={16} />
              Edit Product
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
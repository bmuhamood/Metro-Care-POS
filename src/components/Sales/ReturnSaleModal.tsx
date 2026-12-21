import React, { useMemo, useState } from 'react';
import { X, Undo2, AlertTriangle } from 'lucide-react';
import { formatCurrency, formatQuantity } from '../../data/seedData';
import { useStore } from '../../store/useStore';

interface Props {
  sale: any;
  onClose: () => void;
}

// Pick returned items and quantities for a sale that has already been paid for,
// then call the server RPC that restores stock and reverses profit for exactly
// what came back. Built for cashiers who may never have used a till before, so
// every line shows how much is left to return and the reason is required.
export const ReturnSaleModal: React.FC<Props> = ({ sale, onClose }) => {
  const { products, returnSale } = useStore();
  const [reason, setReason] = useState('');
  const [qtyByItem, setQtyByItem] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const lines = useMemo(
    () =>
      (sale.items as any[]).map((item) => {
        const product = products.find((p) => p.id === item.productId);
        const left = Math.max(0, Number(item.quantity) - Number(item.returnedQty || 0));
        const unitRefund = item.quantity > 0 ? item.total / item.quantity : 0;
        return { item, product, left, unitRefund };
      }),
    [sale, products]
  );

  const anyReturnable = lines.some((l) => l.left > 0.0001);

  const setQty = (itemId: string, value: string, max: number) => {
    const n = Number(value);
    if (value !== '' && (isNaN(n) || n < 0)) return;
    if (value !== '' && n > max) {
      setQtyByItem((q) => ({ ...q, [itemId]: String(max) }));
      return;
    }
    setQtyByItem((q) => ({ ...q, [itemId]: value }));
  };

  const totalRefund = lines.reduce((sum, l) => {
    const q = Number(qtyByItem[l.item.id] || 0);
    return sum + (q > 0 ? q * l.unitRefund : 0);
  }, 0);

  const selectedCount = lines.filter((l) => Number(qtyByItem[l.item.id] || 0) > 0).length;

  const handleSubmit = async () => {
    setError('');
    const returnItems = lines
      .filter((l) => Number(qtyByItem[l.item.id] || 0) > 0)
      .map((l) => ({
        saleItemId: l.item.id,
        quantity: Number(qtyByItem[l.item.id]),
      }));
    if (returnItems.length === 0) {
      setError('Choose at least one item to return.');
      return;
    }
    if (!reason.trim()) {
      setError('Say why this is being returned (e.g. damaged, wrong item, customer changed mind).');
      return;
    }
    setSubmitting(true);
    try {
      await returnSale(sale.id, reason.trim(), returnItems);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not process the return. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-800 z-10">
          <div>
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white flex items-center gap-2">
              <Undo2 size={18} className="text-red-500" /> Return items
            </h3>
            <p className="text-sm text-slate-500">{sale.invoiceNumber}</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
            <X size={20} className="text-slate-400" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!anyReturnable ? (
            <div className="flex items-start gap-2 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 p-3 rounded-lg text-sm">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <p>Every item on this sale has already been returned. There is nothing left to bring back.</p>
            </div>
          ) : (
            <>
              <p className="text-sm text-slate-500">
                Tap how many of each item the customer is bringing back. Stock goes back onto the shelf and the
                customer is refunded only for what you select here.
              </p>
              <div className="space-y-3">
                {lines.map(({ item, product, left, unitRefund }) => (
                  <div
                    key={item.id}
                    className={`border rounded-xl p-3 ${
                      left <= 0.0001
                        ? 'border-slate-100 dark:border-slate-700 opacity-50'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 dark:text-white text-sm truncate">
                          {product?.name || 'Unknown item'}
                        </p>
                        <p className="text-xs text-slate-500">
                          Sold {formatQuantity(item.quantity)} {item.unitLabel || ''}
                          {item.returnedQty > 0 && ` · already returned ${formatQuantity(item.returnedQty)}`}
                          {' · '}
                          {formatCurrency(unitRefund)} each
                        </p>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={left}
                        step="any"
                        disabled={left <= 0.0001}
                        placeholder="0"
                        value={qtyByItem[item.id] ?? ''}
                        onChange={(e) => setQty(item.id, e.target.value, left)}
                        className="w-24 text-right px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg disabled:cursor-not-allowed"
                      />
                    </div>
                    {left > 0.0001 && (
                      <button
                        type="button"
                        onClick={() => setQty(item.id, String(left), left)}
                        className="mt-2 text-xs font-medium text-emerald-600 hover:text-emerald-700"
                      >
                        Return all {formatQuantity(left)}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reason for return *
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. damaged, wrong item, customer changed mind"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                />
              </div>

              {selectedCount > 0 && (
                <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                  <span className="text-sm text-slate-600 dark:text-slate-300">Refund total</span>
                  <span className="font-bold text-slate-800 dark:text-white">{formatCurrency(totalRefund)}</span>
                </div>
              )}

              {error && (
                <div className="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-sm p-3 rounded-lg">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex gap-3 sticky bottom-0 bg-white dark:bg-slate-800">
          <button
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium transition-colors"
          >
            Cancel
          </button>
          {anyReturnable && (
            <button
              onClick={handleSubmit}
              disabled={submitting || selectedCount === 0}
              className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-colors"
            >
              <Undo2 size={16} />
              {submitting ? 'Processing...' : 'Confirm return'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

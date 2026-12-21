import React, { useMemo, useState } from 'react';
import { Plus, ShieldAlert, X, Receipt } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity, snapQty } from '../../data/seedData';
import { FormError } from '../ui/FormError';
import { api, canSeeCosts } from '../../services/api';
import { reportError } from '../../utils/errorBus';

export const AddStock: React.FC = () => {
  const {
    products,
    branches,
    branchStocks,
    stockAdditions,
    currentUser,
    refresh,
    addAuditLog,
    addExpense,
    addStockAddition,
  } = useStore();

  const [branchId, setBranchId] = useState(() => branches[0]?.id || '');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [reason, setReason] = useState('');
  const [unitId, setUnitId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);

  const isAdmin = currentUser?.role === 'admin';

  const activeProducts = useMemo(
    () => products.filter((product) => product.isActive),
    [products]
  );

  const selectedProduct = activeProducts.find((product) => product.id === productId);
  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const stockRow = branchStocks.find(
    (stock) => stock.productId === productId && stock.branchId === branchId
  );
  const currentStock = stockRow?.quantity || 0;
  const purchaseUnits = selectedProduct?.purchaseUnits || [];
  const chosenUnit = purchaseUnits.find((u) => u.id === unitId);
  const factor = chosenUnit?.factorToBase || 1;
  const unitName = chosenUnit?.label || (selectedProduct?.baseUnit || 'unit').toUpperCase();
  const showCost = canSeeCosts();
  const parsedQuantity = snapQty(Number(quantity) || 0);
  const baseQuantity = snapQty(parsedQuantity * factor);
  const effectiveUnitCost = unitCost === '' ? 0 : (Number(unitCost) || 0);
  const parsedUnitCost = effectiveUnitCost;
  const totalCost = Math.round(parsedQuantity * parsedUnitCost);
  const projectedStock = snapQty(currentStock + baseQuantity);

  const recentAdditions = useMemo(() => {
    return stockAdditions
      .filter((addition) => !branchId || addition.branchId === branchId)
      .sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''))
      .slice(0, 10);
  }, [stockAdditions, branchId]);

  const selectedReceipt = recentAdditions.find((a) => a.id === selectedReceiptId) || stockAdditions.find((a) => a.id === selectedReceiptId) || null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (!isAdmin || !currentUser) {
      setError('Only administrators can add stock.');
      return;
    }
    if (!branchId || !selectedBranch) {
      setError('Select the branch receiving the stock.');
      return;
    }
    if (!selectedProduct) {
      setError('Select a product.');
      return;
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      setError('Enter a quantity greater than zero. Fractions such as 1.5 are supported.');
      return;
    }
    if (!Number.isFinite(parsedUnitCost) || parsedUnitCost < 0) {
      setError('Enter a valid unit cost (0 if unknown).');
      return;
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError('Please provide a reason, for example "New delivery" or "Supplier return".');
      return;
    }

    const now = new Date().toISOString();
    const additionId = `sa-${Date.now()}`;
    const totalCostValue = Math.round(parsedQuantity * parsedUnitCost);

    setSaving(true);
    try {
      // One atomic server call: converts purchase units to base units, adds the stock, writes the ledger and the cost.
      await api.receiveStock({
        branchId,
        reference: trimmedReason,
        items: [{ productId: selectedProduct.id, unitId: chosenUnit?.id, qty: parsedQuantity, unitCost: showCost ? parsedUnitCost : undefined }],
      });
      await refresh(['branch_stock', 'stock_movements', 'audit_logs']);
    } catch (err) {
      reportError(err, 'Add stock');
      setError(err instanceof Error ? err.message : 'Could not add stock.');
      setSaving(false);
      return;
    }
    setSaving(false);

    addStockAddition({
      id: additionId,
      requestId: 'manual',
      branchId,
      addedBy: currentUser.id,
      items: [{ productId: selectedProduct.id, quantity: baseQuantity, unitCost: factor ? parsedUnitCost / factor : parsedUnitCost }],
      totalCost: totalCostValue,
      addedAt: now,
    });

    if (totalCostValue > 0) {
      addExpense({
        id: `exp-stock-${Date.now()}`,
        branchId,
        category: 'Stock Purchase',
        description: `Stock purchase: ${formatQuantity(parsedQuantity)} x ${selectedProduct.name} @ ${formatCurrency(parsedUnitCost)} (${trimmedReason})`,
        amount: totalCostValue,
        date: now.split('T')[0],
        recordedBy: currentUser.id,
        createdAt: now,
      });
    }

    addAuditLog({
      id: `audit-stock-add-${Date.now()}`,
      action: 'stock_added',
      module: 'Stock',
      description: `Added ${formatQuantity(parsedQuantity)} ${selectedProduct.name} to ${selectedBranch.name} (cost ${formatCurrency(totalCostValue)}). ${trimmedReason}. Stock ${formatQuantity(currentStock)} -> ${formatQuantity(projectedStock)}.`,
      userId: currentUser.id,
      branchId,
      metadata: {
        productId: selectedProduct.id,
        quantity: parsedQuantity,
        previousStock: currentStock,
        newStock: projectedStock,
        reason: trimmedReason,
        unitCost: parsedUnitCost,
        totalCost: totalCostValue,
        stockAdditionId: additionId,
      },
      createdAt: now,
    });

    setSuccess(`${formatQuantity(parsedQuantity)} ${selectedProduct.name} added to ${selectedBranch.name}. Cost ${formatCurrency(totalCostValue)} recorded and deducted from cash at hand.`);
    setQuantity('');
    setUnitCost('');
    setReason('');
  };

  if (!isAdmin) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center text-center gap-3">
        <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center">
          <ShieldAlert size={32} className="text-red-500" />
        </div>
        <h2 className="text-xl font-semibold text-slate-800 dark:text-white">Admin access only</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm">
          Adding stock directly is restricted to administrators. Ask an administrator to add stock or approve a stock request.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Add Stock</h2>
          <p className="text-slate-500">Admin-only: add new units to a branch inventory.</p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-800 rounded-xl p-4 sm:p-6 shadow-sm border border-slate-200 dark:border-slate-700 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="add-stock-branch">
              Branch *
            </label>
            <select
              id="add-stock-branch"
              value={branchId}
              onChange={(event) => { setBranchId(event.target.value); setSuccess(''); }}
              className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
            >
              <option value="">Select a branch</option>
              {branches.filter((branch) => branch.isActive).map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="add-stock-product">
              Product *
            </label>
            <select
              id="add-stock-product"
              value={productId}
              onChange={(event) => { setProductId(event.target.value); setUnitId(''); setSuccess(''); }}
              className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
            >
              <option value="">Select a product</option>
              {activeProducts.map((product) => (
                <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="add-stock-quantity">
              Quantity to add * <span className="font-normal text-slate-500">({unitName})</span>
            </label>
            {purchaseUnits.length > 0 && (
              <select
                value={unitId}
                onChange={(event) => setUnitId(event.target.value)}
                aria-label="Purchase unit"
                className="w-full mb-2 px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
              >
                <option value="">Base unit ({(selectedProduct?.baseUnit || 'piece').toUpperCase()})</option>
                {purchaseUnits.map((u) => (
                  <option key={u.id} value={u.id}>{u.label} = {u.factorToBase} {(selectedProduct?.baseUnit || '').toUpperCase()}</option>
                ))}
              </select>
            )}
            <input
              id="add-stock-quantity"
              type="number"
              min="0.0001"
              step="0.0001"
              value={quantity}
              onChange={(event) => { setQuantity(event.target.value); setSuccess(''); }}
              className="w-full px-4 py-2 text-xl font-bold text-center bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
              placeholder="0.0000"
            />
            <p className="text-xs text-slate-500 mt-1">{factor !== 1 && parsedQuantity > 0 ? `= ${formatQuantity(baseQuantity)} ${(selectedProduct?.baseUnit || '').toUpperCase()} of stock` : 'Supports fractions, e.g. 1.5 kg.'}</p>
          </div>
          {showCost ? (
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="add-stock-unit-cost">
              Unit cost (UGX) *
            </label>
            <input
              id="add-stock-unit-cost"
              type="number"
              min="0"
              step="0.01"
              value={unitCost}
              onChange={(event) => { setUnitCost(event.target.value); setSuccess(''); }}
              className="w-full px-4 py-2 text-xl font-bold text-center bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
              placeholder="0"
            />
            <p className="text-xs text-slate-500 mt-1">Cost per {unitName} for this purchase.</p>
          </div>
          ) : <div />}
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1" htmlFor="add-stock-reason">
              Reason *
            </label>
            <input
              id="add-stock-reason"
              type="text"
              value={reason}
              onChange={(event) => { setReason(event.target.value); setSuccess(''); }}
              className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
              placeholder="e.g. New delivery from supplier"
            />
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-slate-700/40 border border-slate-200 dark:border-slate-600 p-4">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {selectedProduct ? selectedProduct.name : 'Select a product to preview stock'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-slate-500 dark:text-slate-400">
            <span>Current: <strong className="text-slate-800 dark:text-white">{formatQuantity(currentStock)}</strong></span>
            <span>Adding: <strong className="text-emerald-600">{formatQuantity(parsedQuantity)}</strong></span>
            <span>New total: <strong className="text-slate-800 dark:text-white">{formatQuantity(projectedStock)}</strong></span>
            <span>Total cost: <strong className="text-red-600">{formatCurrency(totalCost)}</strong></span>
          </div>
          {selectedProduct && !stockRow && (
            <p className="text-xs text-slate-500 mt-2">No stock record exists yet; adding stock will create one.</p>
          )}
          <p className="text-xs text-slate-500 mt-2">Saving will record a stock purchase receipt and deduct the cost from cash at hand (as a Stock Purchase expense).</p>
        </div>

        <FormError message={error} />
        {success && (
          <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400" role="status">{success}</p>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-lg font-medium transition-colors"
          >
            <Plus size={18} />
            Add to Stock
          </button>
        </div>
      </form>

      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <h3 className="font-semibold text-slate-800 dark:text-white">Recent stock purchase receipts</h3>
          <p className="text-sm text-slate-500">Last 5 stock additions for {selectedBranch?.name || 'the selected branch'}. Cost is deducted from cash at hand.</p>
        </div>
        {recentAdditions.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No stock additions recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700">
            {recentAdditions.map((addition) => {
              const branch = branches.find((item) => item.id === addition.branchId);
              const names = addition.items.map((item) => {
                const product = products.find((p) => p.id === item.productId);
                return `${product?.name || item.productId} x ${formatQuantity(item.quantity)}`;
              }).join(', ');
              const source = addition.requestId === 'manual' ? 'Manual add' : `Request ${addition.requestId}`;
              return (
                <button
                  key={addition.id}
                  type="button"
                  onClick={() => setSelectedReceiptId(addition.id)}
                  className="w-full text-left p-4 flex flex-wrap items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-700/30"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-white">{names || 'Stock addition'}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {branch?.name} · {new Date(addition.addedAt).toLocaleString()} · {source}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-red-600">-{formatCurrency(addition.totalCost || 0)}</p>
                    <p className="text-xs text-emerald-600 mt-0.5 inline-flex items-center gap-1"><Receipt size={12} /> View receipt</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {selectedReceipt && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-800 dark:text-white">Stock Purchase Receipt</h3>
                <p className="text-xs text-slate-500 mt-0.5">Admin-only record. Cost deducted from cash at hand.</p>
              </div>
              <button onClick={() => setSelectedReceiptId(null)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                <X size={20} className="text-slate-400" />
              </button>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-slate-500">Receipt ID</p><p className="font-medium text-slate-800 dark:text-white break-all">{selectedReceipt.id}</p></div>
                <div><p className="text-slate-500">Date</p><p className="font-medium text-slate-800 dark:text-white">{new Date(selectedReceipt.addedAt).toLocaleString()}</p></div>
                <div><p className="text-slate-500">Branch</p><p className="font-medium text-slate-800 dark:text-white">{branches.find((b) => b.id === selectedReceipt.branchId)?.name || selectedReceipt.branchId}</p></div>
                <div><p className="text-slate-500">Source</p><p className="font-medium text-slate-800 dark:text-white">{selectedReceipt.requestId === 'manual' ? 'Manual stock add' : `Approved request ${selectedReceipt.requestId}`}</p></div>
              </div>

              <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-700/50 text-xs font-medium text-slate-500 uppercase">
                  <div className="col-span-5">Item</div>
                  <div className="col-span-2 text-right">Qty</div>
                  <div className="col-span-2 text-right">Unit cost</div>
                  <div className="col-span-3 text-right">Line cost</div>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-700">
                  {selectedReceipt.items.map((item, idx) => {
                    const product = products.find((p) => p.id === item.productId);
                    const line = (Number(item.quantity) || 0) * (Number(item.unitCost) || 0);
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 px-3 py-2 text-sm">
                        <div className="col-span-5 text-slate-800 dark:text-white">{product?.name || item.productId}</div>
                        <div className="col-span-2 text-right text-slate-600 dark:text-slate-300">{formatQuantity(item.quantity)}</div>
                        <div className="col-span-2 text-right text-slate-600 dark:text-slate-300">{formatCurrency(item.unitCost)}</div>
                        <div className="col-span-3 text-right font-medium text-slate-800 dark:text-white">{formatCurrency(line)}</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-red-50 dark:bg-red-900/20 rounded-lg p-3 flex items-center justify-between">
                <span className="text-sm font-medium text-red-700 dark:text-red-400">Total stock cost (deducted from cash at hand)</span>
                <span className="text-lg font-bold text-red-700 dark:text-red-400">{formatCurrency(selectedReceipt.totalCost || 0)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
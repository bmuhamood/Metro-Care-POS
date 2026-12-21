import React, { useState, useMemo } from 'react';
import { Zap, Plus, Edit2, Trash2, X, Save, Power } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity } from '../../data/seedData';
import { QuickSaleButton, QuickSaleItem, QuickButtonColor } from '../../types';
import { ConfirmDialog } from '../ui/ConfirmDialog';

const COLOR_OPTIONS: { key: QuickButtonColor; bg: string; ring: string; dot: string }[] = [
  { key: 'emerald', bg: 'bg-emerald-500', ring: 'ring-emerald-300', dot: 'bg-emerald-500' },
  { key: 'blue', bg: 'bg-blue-500', ring: 'ring-blue-300', dot: 'bg-blue-500' },
  { key: 'orange', bg: 'bg-orange-500', ring: 'ring-orange-300', dot: 'bg-orange-500' },
  { key: 'purple', bg: 'bg-purple-500', ring: 'ring-purple-300', dot: 'bg-purple-500' },
  { key: 'red', bg: 'bg-red-500', ring: 'ring-red-300', dot: 'bg-red-500' },
  { key: 'cyan', bg: 'bg-cyan-500', ring: 'ring-cyan-300', dot: 'bg-cyan-500' },
];

export const QuickSalesManager: React.FC = () => {
  const {
    quickSaleButtons,
    products,
    branches,
    branchStocks,
    currentUser,
    addQuickSaleButton,
    updateQuickSaleButton,
    deleteQuickSaleButton,
  } = useStore();

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<QuickSaleButton | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState({
    label: '',
    color: 'emerald' as QuickButtonColor,
    branchScope: 'all',
  });
  const [items, setItems] = useState<QuickSaleItem[]>([{ productId: '', quantity: 1 }]);

  const activeProducts = useMemo(() => products.filter((p) => p.isActive), [products]);

  const previewBranchId =
    editing?.branchScope && editing.branchScope !== 'all' ? editing.branchScope : undefined;
  const previewStockFor = (productId: string) =>
    previewBranchId
      ? branchStocks.find((bs) => bs.productId === productId && bs.branchId === previewBranchId)
      : undefined;
  const previewPrice = (productId: string) => {
    const p = products.find((x) => x.id === productId);
    if (!p) return 0;
    return previewStockFor(productId)?.sellingPrice ?? p.sellingPrice;
  };

  const buttonTotal = (btnItems: QuickSaleItem[]) =>
    btnItems.reduce((sum, it) => {
      const p = products.find((x) => x.id === it.productId);
      if (!p) return sum;
      const net = previewPrice(it.productId) * it.quantity;
      return sum + net + (net * p.vatPercent) / 100;
    }, 0);

  const openModal = (button?: QuickSaleButton) => {
    if (button) {
      setEditing(button);
      setForm({ label: button.label, color: button.color, branchScope: button.branchScope });
      setItems(button.items.map((i) => ({ ...i })));
    } else {
      setEditing(null);
      setForm({ label: '', color: 'emerald', branchScope: 'all' });
      setItems([{ productId: activeProducts[0]?.id || '', quantity: 1 }]);
    }
    setShowModal(true);
  };

  const handleItemChange = (index: number, field: keyof QuickSaleItem, value: string | number) => {
    setItems((prev) =>
      prev.map((it, i) =>
        i === index
          ? {
              ...it,
              [field]: field === 'quantity' ? parseFloat(String(value)) || 0 : value,
            }
          : it
      )
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter((i) => i.productId && i.quantity > 0);
    if (!form.label.trim() || validItems.length === 0) return;

    if (editing) {
      updateQuickSaleButton(editing.id, {
        label: form.label.trim(),
        color: form.color,
        branchScope: form.branchScope,
        items: validItems,
      });
    } else {
      addQuickSaleButton({
        id: `qb-${Date.now()}`,
        label: form.label.trim(),
        items: validItems,
        color: form.color,
        branchScope: form.branchScope,
        isActive: true,
        createdBy: currentUser?.id || '',
        createdAt: new Date().toISOString(),
      });
    }
    setShowModal(false);
  };

  const toggleActive = (id: string, isActive: boolean) => {
    updateQuickSaleButton(id, { isActive });
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Zap size={22} className="text-amber-500" />
            Quick Sale Buttons
          </h2>
          <p className="text-slate-500 text-sm">
            One-tap preset sales for cashiers. Each tap deducts stock, records the sale in history,
            and logs the audit trail automatically.
          </p>
        </div>
        <button
          onClick={() => openModal()}
          className="flex items-center justify-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors shadow-sm"
        >
          <Plus size={18} />
          New Quick Button
        </button>
      </div>

      {/* Preview strip — how cashiers will see the buttons */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500 mb-3">
          Cashier Preview (POS Quick Sale bar)
        </p>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {quickSaleButtons.filter((qb) => qb.isActive).length === 0 && (
            <p className="text-sm text-slate-400">No active quick buttons yet.</p>
          )}
          {quickSaleButtons
            .filter((qb) => qb.isActive)
            .map((qb) => {
              const color = COLOR_OPTIONS.find((c) => c.key === qb.color) || COLOR_OPTIONS[0];
              return (
                <div
                  key={qb.id}
                  className={`${color.bg} text-white rounded-xl px-4 py-2.5 text-sm font-semibold whitespace-nowrap shadow-sm`}
                >
                  <Zap size={16} className="inline-block mr-1 -mt-0.5" />{qb.label}
                  <span className="ml-2 text-xs opacity-80">{formatCurrency(Math.round(buttonTotal(qb.items)))}</span>
                </div>
              );
            })}
        </div>
      </div>

      {/* Buttons list */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {quickSaleButtons.map((qb) => {
          const color = COLOR_OPTIONS.find((c) => c.key === qb.color) || COLOR_OPTIONS[0];
          const scopeLabel =
            qb.branchScope === 'all'
              ? 'All branches'
              : branches.find((b) => b.id === qb.branchScope)?.name || qb.branchScope;
          return (
            <div
              key={qb.id}
              className={`bg-white dark:bg-slate-800 rounded-xl shadow-sm border overflow-hidden transition-opacity ${
                qb.isActive
                  ? 'border-slate-200 dark:border-slate-700'
                  : 'border-slate-200 dark:border-slate-700 opacity-55'
              }`}
            >
              <div className={`${color.bg} px-4 py-3 flex items-center justify-between`}>
                <span className="text-white font-bold flex items-center gap-2">
                  <Zap size={16} /> {qb.label}
                </span>
                <span className="text-white/90 text-sm font-semibold">
                  {formatCurrency(Math.round(buttonTotal(qb.items)))}
                </span>
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500 mb-2">Scope: {scopeLabel}</p>
                <div className="space-y-1 mb-3">
                  {qb.items.map((it, idx) => {
                    const p = products.find((x) => x.id === it.productId);
                    return (
                      <div key={idx} className="flex justify-between text-sm">
                        <span className="text-slate-600 dark:text-slate-400">{p?.name || 'Unknown'}</span>
                        <span className="font-medium text-slate-800 dark:text-white">× {formatQuantity(it.quantity)}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-700">
                  <button
                    onClick={() => toggleActive(qb.id, !qb.isActive)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      qb.isActive
                        ? 'bg-green-100 text-green-700 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-400'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    <Power size={13} />
                    {qb.isActive ? 'Active' : 'Inactive'}
                  </button>
                  <div className="flex gap-1">
                    <button
                      onClick={() => openModal(qb)}
                      className="p-2 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(qb.id)}
                      className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {quickSaleButtons.length === 0 && (
          <div className="col-span-full bg-white dark:bg-slate-800 rounded-xl p-10 text-center border border-slate-200 dark:border-slate-700">
            <Zap size={40} className="mx-auto text-slate-300 mb-3" />
            <p className="text-slate-500">No quick sale buttons yet. Create your first one.</p>
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-800">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-white">
                {editing ? 'Edit Quick Button' : 'New Quick Button'}
              </h3>
              <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                <X size={20} className="text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 md:p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Button Label *
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  placeholder="e.g. Coke 500ml, Drink Combo, Bleach x2"
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Color</label>
                <div className="flex gap-2">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setForm({ ...form, color: c.key })}
                      className={`w-9 h-9 rounded-full ${c.dot} transition-transform ${
                        form.color === c.key ? 'ring-4 ' + c.ring + ' scale-110' : 'opacity-60 hover:opacity-100'
                      }`}
                      aria-label={c.key}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Available At
                </label>
                <select
                  value={form.branchScope}
                  onChange={(e) => setForm({ ...form, branchScope: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                >
                  <option value="all">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Sale Contents * <span className="text-xs text-slate-400">(a bunch of items)</span>
                  </label>
                  <span className="text-sm font-semibold text-emerald-600">
                    Total: {formatCurrency(Math.round(buttonTotal(items.filter((i) => i.productId))))}
                  </span>
                </div>
                <div className="space-y-2">
                  {items.map((it, index) => {
                    const p = products.find((x) => x.id === it.productId);
                    return (
                      <div key={index} className="flex gap-2 items-center">
                        <select
                          value={it.productId}
                          onChange={(e) => handleItemChange(index, 'productId', e.target.value)}
                          className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                        >
                          <option value="">Select Product</option>
                          {activeProducts.map((prod) => (
                            <option key={prod.id} value={prod.id}>{prod.name}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="0.0001"
                          step="0.0001"
                          value={it.quantity}
                          onChange={(e) => handleItemChange(index, 'quantity', parseFloat(e.target.value) || 0)}
                          className="w-24 px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm text-center"
                        />
                        {p && (
                          <span className="text-xs text-slate-500 whitespace-nowrap hidden sm:block">
                            @ {formatCurrency(previewPrice(it.productId))}
                          </span>
                        )}
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setItems(items.filter((_, i) => i !== index))}
                            className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setItems([...items, { productId: activeProducts[0]?.id || '', quantity: 1 }])}
                  className="mt-3 text-sm text-emerald-500 hover:text-emerald-600 font-medium"
                >
                  + Add Another Item
                </button>
              </div>

              <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3 text-xs text-blue-700 dark:text-blue-400">
                When a cashier taps this button, the system will: check stock, deduct it from the
                branch, create a cash sale (paid in full), write it to Sales History, and log the
                audit trail.
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  {editing ? 'Update' : 'Create'} Button
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteId !== null}
        title="Delete Quick Sale Button?"
        message="This permanently removes this quick sale button. This cannot be undone."
        confirmLabel="Delete"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) deleteQuickSaleButton(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
};

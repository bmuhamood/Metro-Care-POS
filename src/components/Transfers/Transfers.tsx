import React, { useState, useMemo } from 'react';
import { ArrowLeftRight, Plus, Check, X, Clock, CheckCircle, ArrowRight } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { FormError } from '../ui/FormError';
import { formatQuantity, snapQty } from '../../data/seedData';

export const Transfers: React.FC = () => {
  const { stockTransfers, branches, products, currentUser, createTransfer, completeTransfer, cancelTransfer, branchStocks } = useStore();
  const [showNewTransfer, setShowNewTransfer] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [view, setView] = useState<ViewMode>('grid');
  const [error, setError] = useState('');
  const [formData, setFormData] = useState({
    fromBranchId: '',
    toBranchId: '',
    notes: '',
  });
  const [transferItems, setTransferItems] = useState<{ productId: string; quantity: number }[]>([
    { productId: '', quantity: 1 },
  ]);

  const getStock = (productId: string, branchId: string) => {
    const stock = branchStocks.find((s) => s.productId === productId && s.branchId === branchId);
    return stock?.quantity || 0;
  };

  const handleAddItem = () => {
    setTransferItems([...transferItems, { productId: '', quantity: 1 }]);
  };

  const handleRemoveItem = (index: number) => {
    setTransferItems(transferItems.filter((_, i) => i !== index));
  };

  const handleItemChange = (index: number, field: string, value: any) => {
    const newItems = [...transferItems];
    (newItems[index] as any)[field] = field === 'quantity' ? snapQty(Number(value)) : value;
    setTransferItems(newItems);
  };

  const handleCreateTransfer = () => {
    setError('');

    if (!formData.fromBranchId || !formData.toBranchId) {
      setError('Please select both the source and destination branches.');
      return;
    }
    if (formData.fromBranchId === formData.toBranchId) {
      setError('Source and destination branches cannot be the same.');
      return;
    }

    const validItems = transferItems.filter((item) => item.productId && item.quantity > 0);
    if (validItems.length === 0) {
      setError('Add at least one item with a quantity greater than zero.');
      return;
    }

    const duplicateProducts = new Set(validItems.map((i) => i.productId)).size !== validItems.length;
    if (duplicateProducts) {
      setError('Each product can only appear once in a transfer. Combine quantities or remove the duplicate.');
      return;
    }

    const insufficient = validItems.find(
      (item) => item.quantity > getStock(item.productId, formData.fromBranchId)
    );
    if (insufficient) {
      const productName = products.find((p) => p.id === insufficient.productId)?.name || 'Item';
      const available = getStock(insufficient.productId, formData.fromBranchId);
      setError(`Insufficient stock for "${productName}" — only ${formatQuantity(available)} available at the source branch.`);
      return;
    }

    createTransfer({
      id: `transfer-${Date.now()}`,
      fromBranchId: formData.fromBranchId,
      toBranchId: formData.toBranchId,
      items: validItems,
      status: 'pending',
      notes: formData.notes.trim(),
      createdBy: currentUser?.id || '',
      createdAt: new Date().toISOString(),
    });

    setShowNewTransfer(false);
    setTransferItems([{ productId: '', quantity: 1 }]);
    setFormData({ fromBranchId: '', toBranchId: '', notes: '' });
  };

  const handleTransferComplete = (transfer: any) => {
    const receivedQuantities: Record<string, number> = {};
    transfer.items.forEach((item: any) => {
      receivedQuantities[item.productId] = item.quantity;
    });
    completeTransfer(transfer.id, receivedQuantities);
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending':
        return <Clock size={16} className="text-yellow-500" />;
      case 'completed':
        return <CheckCircle size={16} className="text-green-500" />;
      case 'cancelled':
        return <X size={16} className="text-red-500" />;
      default:
        return null;
    }
  };

  const filteredTransfers = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return stockTransfers;
    return stockTransfers.filter((t) => {
      const from = branches.find((b) => b.id === t.fromBranchId)?.name || '';
      const to = branches.find((b) => b.id === t.toBranchId)?.name || '';
      const productNames = t.items
        .map((i: any) => products.find((p) => p.id === i.productId)?.name || '')
        .join(' ');
      return `${from} ${to} ${t.status} ${t.notes || ''} ${productNames}`.toLowerCase().includes(term);
    });
  }, [stockTransfers, searchTerm, branches, products]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Stock Transfers</h2>
          <p className="text-slate-500">Transfer inventory between branches</p>
        </div>
        <button
          onClick={() => setShowNewTransfer(true)}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors self-start sm:self-auto"
        >
          <Plus size={18} />
          New Transfer
        </button>
      </div>

      {/* Search + View Toggle */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by branch, status, or product..."
          />
          <ViewToggle view={view} onChange={setView} className="self-start sm:self-auto" />
        </div>
      </div>

      {view === 'list' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-700/50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Route</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Items</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filteredTransfers.map((transfer) => {
                  const fromBranch = branches.find((b) => b.id === transfer.fromBranchId);
                  const toBranch = branches.find((b) => b.id === transfer.toBranchId);
                  return (
                    <tr key={transfer.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-slate-800 dark:text-white">{fromBranch?.name}</span>
                          <ArrowRight size={14} className="text-slate-400" />
                          <span className="font-medium text-slate-800 dark:text-white">{toBranch?.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {new Date(transfer.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-4 text-slate-600 dark:text-slate-400">
                        {transfer.items.map((item: any) => products.find((p) => p.id === item.productId)?.name).filter(Boolean).join(', ')}
                      </td>
                      <td className="px-4 py-4">
                        <span className="inline-flex items-center gap-1 capitalize text-sm font-medium">
                          {getStatusIcon(transfer.status)}
                          <span className={
                            transfer.status === 'pending' ? 'text-yellow-600 dark:text-yellow-400' :
                            transfer.status === 'completed' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
                          }>{transfer.status}</span>
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right whitespace-nowrap">
                        {transfer.status === 'pending' && (
                          <>
                            <button
                              onClick={() => handleTransferComplete(transfer)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-medium mr-1"
                            >
                              <Check size={13} /> Complete
                            </button>
                            <button
                              onClick={() => setConfirmCancelId(transfer.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-500 hover:bg-red-600 text-white rounded-lg text-xs font-medium"
                            >
                              <X size={13} /> Cancel
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Transfers Card List */}
      {view === 'grid' && (
      <div className="space-y-4">
        {filteredTransfers.map((transfer) => {
          const fromBranch = branches.find((b) => b.id === transfer.fromBranchId);
          const toBranch = branches.find((b) => b.id === transfer.toBranchId);
          return (
            <div
              key={transfer.id}
              className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700"
            >
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
                    <ArrowLeftRight size={24} className="text-blue-600 dark:text-blue-400" />
                  </div>
                  <div>
                    <p className="font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                      {fromBranch?.name}
                      <ArrowRight size={16} className="text-slate-400" />
                      {toBranch?.name}
                    </p>
                    <p className="text-sm text-slate-500">
                      {new Date(transfer.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {getStatusIcon(transfer.status)}
                  <span className={`text-sm font-medium capitalize ${
                    transfer.status === 'pending' ? 'text-yellow-600' :
                    transfer.status === 'completed' ? 'text-green-600' : 'text-red-600'
                  }`}>
                    {transfer.status}
                  </span>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-700/30 rounded-lg p-3 mb-4">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Items:</p>
                <div className="space-y-1">
                  {transfer.items.map((item, index) => {
                    const product = products.find((p) => p.id === item.productId);
                    return (
                      <div key={index} className="flex justify-between text-sm">
                        <span className="text-slate-600 dark:text-slate-400">{product?.name}</span>
                        <span className="font-medium">{formatQuantity(item.quantity)} units</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {transfer.notes && (
                <p className="text-sm text-slate-500 mb-4">
                  <span className="font-medium">Notes:</span> {transfer.notes}
                </p>
              )}

              {transfer.status === 'pending' && (
                <div className="flex gap-3">
                  <button
                    onClick={() => handleTransferComplete(transfer)}
                    className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-sm"
                  >
                    <Check size={16} />
                    Mark Complete
                  </button>
                  <button
                    onClick={() => setConfirmCancelId(transfer.id)}
                    className="flex items-center gap-2 px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg text-sm"
                  >
                    <X size={16} />
                    Cancel
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      )}

      {/* New Transfer Modal */}
      {showNewTransfer && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-800 dark:text-white">New Stock Transfer</h3>
                <button onClick={() => setShowNewTransfer(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">From Branch</label>
                  <select
                    value={formData.fromBranchId}
                    onChange={(e) => setFormData({ ...formData, fromBranchId: e.target.value })}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">To Branch</label>
                  <select
                    value={formData.toBranchId}
                    onChange={(e) => setFormData({ ...formData, toBranchId: e.target.value })}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                  >
                    {branches.filter((b) => b.id !== formData.fromBranchId).map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Items</label>
                <div className="space-y-3">
                  {transferItems.map((item, index) => {
                    const availableStock = getStock(item.productId, formData.fromBranchId);
                    return (
                      <div key={index} className="flex gap-3 items-start">
                        <select
                          value={item.productId}
                          onChange={(e) => handleItemChange(index, 'productId', e.target.value)}
                          className="flex-1 px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                        >
                          <option value="">Select Product</option>
                          {products.filter((p) => p.isActive).map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="0.0001"
                          max={availableStock}
                          step="0.0001"
                          value={item.quantity}
                          onChange={(e) => handleItemChange(index, 'quantity', e.target.value)}
                          className="w-24 px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                          placeholder="0.0000"
                        />
                        {item.productId && (
                          <span className="text-xs text-slate-500 pt-2">Avail: {formatQuantity(availableStock)}</span>
                        )}
                        {transferItems.length > 1 && (
                          <button
                            onClick={() => handleRemoveItem(index)}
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
                  onClick={handleAddItem}
                  className="mt-3 text-sm text-emerald-500 hover:text-emerald-600 font-medium"
                >
                  + Add Another Item
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Notes</label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  rows={2}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg resize-none"
                />
              </div>

              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowNewTransfer(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button onClick={handleCreateTransfer} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg">
                  Create Transfer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmCancelId !== null}
        title="Cancel Transfer?"
        message="This transfer will be marked as cancelled and will not affect any stock. This cannot be undone."
        confirmLabel="Cancel Transfer"
        onCancel={() => setConfirmCancelId(null)}
        onConfirm={() => {
          if (confirmCancelId) cancelTransfer(confirmCancelId);
          setConfirmCancelId(null);
        }}
      />
    </div>
  );
};

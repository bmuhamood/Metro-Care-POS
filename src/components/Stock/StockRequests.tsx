import React, { useState, useMemo } from 'react';
import { Plus, X, Package, CheckCircle, XCircle, Clock, Send, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency } from '../../data/seedData';
import { StockRequest, StockRequestItem } from '../../types';
import { FormError } from '../ui/FormError';

const stockTypes = [
  'Chemical', 'Bottles', 'Tins', 'Kaveras', 'Drinks', 'Others', 'General'
];

export const StockRequests: React.FC = () => {
  const { stockRequests, products, branches, currentUser, createStockRequest, deleteStockRequest } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [error, setError] = useState('');
  const [formData, setFormData] = useState({
    notes: '',
    stockType: 'General',
  });
  const [requestItems, setRequestItems] = useState<StockRequestItem[]>([
    { productId: '', requestedQuantity: 1, unitCost: 0, totalCost: 0 },
  ]);

  const userBranchId = currentUser?.branchId || '';
  const isAdmin = currentUser?.role === 'admin';

  const filteredRequests = useMemo(() => {
    return stockRequests
      .filter((sr) => isAdmin || sr.branchId === userBranchId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [stockRequests, isAdmin, userBranchId]);

  const stats = useMemo(() => {
    const pending = filteredRequests.filter((sr) => sr.status === 'pending').length;
    const approved = filteredRequests.filter((sr) => sr.status === 'approved').length;
    const completed = filteredRequests.filter((sr) => sr.status === 'completed').length;
    return { pending, approved, completed };
  }, [filteredRequests]);

  const handleAddItem = () => {
    setRequestItems([...requestItems, { productId: '', requestedQuantity: 1, unitCost: 0, totalCost: 0 }]);
  };

  const handleRemoveItem = (index: number) => {
    if (requestItems.length > 1) {
      setRequestItems(requestItems.filter((_, i) => i !== index));
    }
  };

  const handleItemChange = (index: number, field: keyof StockRequestItem, value: any) => {
    const newItems = [...requestItems];
    const item = { ...newItems[index] };
    
    if (field === 'productId') {
      const product = products.find((p) => p.id === value);
      item.productId = value;
      item.unitCost = product?.buyingPrice || 0;
      item.totalCost = item.unitCost * item.requestedQuantity;
    } else if (field === 'requestedQuantity') {
      item.requestedQuantity = Number(value);
      item.totalCost = item.unitCost * item.requestedQuantity;
    } else if (field === 'unitCost') {
      item.unitCost = Number(value);
      item.totalCost = item.unitCost * item.requestedQuantity;
    }
    
    newItems[index] = item;
    setRequestItems(newItems);
  };

  const totalCost = requestItems.reduce((sum, item) => sum + item.totalCost, 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const validItems = requestItems.filter((item) => item.productId && item.requestedQuantity > 0);
    if (validItems.length === 0) {
      setError('Add at least one product with a quantity greater than zero.');
      return;
    }
    const duplicateProducts = new Set(validItems.map((i) => i.productId)).size !== validItems.length;
    if (duplicateProducts) {
      setError('Each product can only be requested once. Combine quantities or remove the duplicate.');
      return;
    }
    if (!Number.isFinite(totalCost) || totalCost < 0) {
      setError('Please check the quantities and costs of your requested items.');
      return;
    }

    const requestNumber = `REQ-${String(stockRequests.length + 1).padStart(5, '0')}`;
    
    const newRequest: StockRequest & { stockType: string } = {
      id: `sr-${Date.now()}`,
      requestNumber,
      branchId: userBranchId,
      requestedBy: currentUser?.id || '',
      items: validItems,
      totalCost,
      status: 'pending',
      notes: formData.notes.trim(),
      stockType: formData.stockType,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    createStockRequest(newRequest);
    setShowModal(false);
    setRequestItems([{ productId: '', requestedQuantity: 1, unitCost: 0, totalCost: 0 }]);
    setFormData({ notes: '', stockType: 'General' });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
            <CheckCircle size={12} /> Approved
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
            <XCircle size={12} /> Rejected
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
            <Package size={12} /> Completed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400">
            <Clock size={12} /> Pending
          </span>
        );
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white">Stock Requests</h2>
          <p className="text-slate-500 text-sm">{filteredRequests.length} requests</p>
        </div>
        {!isAdmin && (
          <button
            onClick={() => setShowModal(true)}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors"
          >
            <Plus size={18} />
            New Request
          </button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 md:gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs text-slate-500">Pending</p>
          <p className="text-xl font-bold text-yellow-600">{stats.pending}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs text-slate-500">Approved</p>
          <p className="text-xl font-bold text-green-600">{stats.approved}</p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs text-slate-500">Completed</p>
          <p className="text-xl font-bold text-blue-600">{stats.completed}</p>
        </div>
      </div>

      {/* Requests List */}
      <div className="space-y-3">
        {filteredRequests.length === 0 ? (
          <div className="bg-white dark:bg-slate-800 rounded-xl p-8 shadow-sm border border-slate-200 dark:border-slate-700 text-center">
            <Package size={48} className="mx-auto text-slate-300 mb-4" />
            <p className="text-slate-500">No stock requests yet</p>
          </div>
        ) : (
          filteredRequests.map((request) => {
            const branch = branches.find((b) => b.id === request.branchId);
            const requestedByUser = useStore.getState().getUserById(request.requestedBy);
            return (
              <div
                key={request.id}
                className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-semibold text-slate-800 dark:text-white">
                        {request.requestNumber}
                      </span>
                      {getStatusBadge(request.status)}
                    </div>
                    <p className="text-xs text-slate-500">
                      {branch?.name} • Requested by {requestedByUser?.firstName} {requestedByUser?.lastName}
                    </p>
                    {'stockType' in request && (
                      <span className="inline-block bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs px-2 py-0.5 rounded mt-1">
                        {(request as any).stockType || 'General'}
                      </span>
                    )}
                    <p className="text-xs text-slate-400">
                      {new Date(request.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="text-lg font-bold text-slate-800 dark:text-white">
                      {formatCurrency(request.totalCost)}
                    </p>
                    {isAdmin && (
                      <button
                        onClick={() => {
                          if (window.confirm(`Delete stock request ${request.requestNumber}? This cannot be undone.`)) {
                            deleteStockRequest(request.id);
                          }
                        }}
                        className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        title="Delete request"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-700/30 rounded-lg p-3 mb-3">
                  <p className="text-xs font-medium text-slate-500 mb-2">Items Requested:</p>
                  <div className="space-y-1">
                    {request.items.map((item, idx) => {
                      const product = products.find((p) => p.id === item.productId);
                      return (
                        <div key={idx} className="flex justify-between text-sm">
                          <span className="text-slate-600 dark:text-slate-400">
                            {product?.name} × {item.requestedQuantity}
                          </span>
                          <span className="text-slate-800 dark:text-white">
                            {formatCurrency(item.totalCost)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {request.notes && (
                  <p className="text-sm text-slate-500 mb-3">
                    <span className="font-medium">Notes:</span> {request.notes}
                  </p>
                )}

                {request.rejectionReason && (
                  <div className="bg-red-50 dark:bg-red-900/20 rounded-lg p-3 mb-3">
                    <p className="text-sm text-red-600">
                      <span className="font-medium">Rejection Reason:</span> {request.rejectionReason}
                    </p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* New Request Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  New Stock Request
                </h3>
                <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-4 md:p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Stock Type
                </label>
                <select
                  value={formData.stockType}
                  onChange={(e) => setFormData({ ...formData, stockType: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                >
                  {stockTypes.map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Request Items
                </label>
                <div className="space-y-3">
                  {requestItems.map((item, index) => (
                    <div key={index} className="flex gap-2 items-start">
                      <select
                        value={item.productId}
                        onChange={(e) => handleItemChange(index, 'productId', e.target.value)}
                        className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                      >
                        <option value="">Select Product</option>
                        {products.filter((p) => p.isActive).map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0.0001"
                        step="0.0001"
                        value={item.requestedQuantity}
                        onChange={(e) => handleItemChange(index, 'requestedQuantity', parseFloat(e.target.value) || 0)}
                        className="w-28 px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm text-center"
                        placeholder="Qty"
                      />
                      {item.unitCost > 0 && (
                        <span className="text-xs text-slate-500 pt-2 whitespace-nowrap">
                          @ {formatCurrency(item.unitCost)}
                        </span>
                      )}
                      {requestItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(index)}
                          className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="mt-3 text-sm text-emerald-500 hover:text-emerald-600 font-medium"
                >
                  + Add Another Item
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes / Justification
                </label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  rows={2}
                  placeholder="Why is this stock needed?"
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg resize-none"
                />
              </div>

              <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-4">
                <div className="flex justify-between items-center">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Total Estimated Cost:</span>
                  <span className="text-xl font-bold text-slate-800 dark:text-white">{formatCurrency(totalCost)}</span>
                </div>
              </div>

              <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3">
                <p className="text-sm text-blue-600 dark:text-blue-400">
                  <Send size={14} className="inline mr-1" />
                  This request will be sent to HQ for approval before stock can be added.
                </p>
              </div>

              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2"
                >
                  <Send size={18} />
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

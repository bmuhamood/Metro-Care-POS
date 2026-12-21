import React, { useState, useMemo } from 'react';
import { Check, X, Package, Clock, CheckCircle, XCircle, Plus, Minus, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, snapQty } from '../../data/seedData';
import { StockRequest, StockAddition } from '../../types';
import { FormError } from '../ui/FormError';

export const StockApproval: React.FC = () => {
  const { 
    stockRequests, 
    products, 
    branches, 
    currentUser,
    approveStockRequest, 
    rejectStockRequest, 
    completeStockRequest,
    updateBranchStock,
    addNotification,
    addExpense,
    addAuditLog,
    deleteStockRequest,
  } = useStore();
  
  const [selectedRequest, setSelectedRequest] = useState<StockRequest | null>(null);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvedQuantities, setApprovedQuantities] = useState<Record<string, number>>({});
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [error, setError] = useState('');

  const pendingRequests = useMemo(() => {
    return stockRequests
      .filter((sr) => sr.status === 'pending')
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [stockRequests]);

  const approvedRequests = useMemo(() => {
    return stockRequests
      .filter((sr) => sr.status === 'approved')
      .sort((a, b) => new Date(b.approvedAt || '').getTime() - new Date(a.approvedAt || '').getTime());
  }, [stockRequests]);

  // Filter by branch
  const filteredPending = useMemo(() => {
    if (selectedBranch === 'all') return pendingRequests;
    return pendingRequests.filter((sr) => sr.branchId === selectedBranch);
  }, [pendingRequests, selectedBranch]);

  const filteredApproved = useMemo(() => {
    if (selectedBranch === 'all') return approvedRequests;
    return approvedRequests.filter((sr) => sr.branchId === selectedBranch);
  }, [approvedRequests, selectedBranch]);

  // Group requests by branch
  const requestsByBranch = useMemo(() => {
    const grouped: Record<string, StockRequest[]> = {};
    branches.forEach((branch) => {
      grouped[branch.id] = pendingRequests.filter((sr) => sr.branchId === branch.id);
    });
    return grouped;
  }, [pendingRequests, branches]);

  const handleApprove = () => {
    setError('');
    if (!selectedRequest || !currentUser) return;

    for (const item of selectedRequest.items) {
      const qty = approvedQuantities[item.productId] ?? item.requestedQuantity;
      if (!Number.isFinite(qty) || qty <= 0) {
        setError('Every approved quantity must be a positive number.');
        return;
      }
      if (qty > item.requestedQuantity) {
        setError('Approved quantity cannot exceed the requested quantity.');
        return;
      }
    }

    approveStockRequest(selectedRequest.id, currentUser.id);
    
    addNotification({
      id: `notif-${Date.now()}`,
      type: 'system',
      title: 'Stock Request Approved',
      message: `Stock request ${selectedRequest.requestNumber} has been approved`,
      branchId: selectedRequest.branchId,
      isRead: false,
      createdAt: new Date().toISOString(),
    });

    setShowApproveModal(false);
    setSelectedRequest(null);
    setError('');
  };

  const handleReject = () => {
    setError('');
    if (!selectedRequest || !currentUser) return;

    const reason = rejectionReason.trim();
    if (!reason) {
      setError('Please provide a reason for rejecting this request.');
      return;
    }
    
    rejectStockRequest(selectedRequest.id, currentUser.id, reason);
    
    addNotification({
      id: `notif-${Date.now()}`,
      type: 'system',
      title: 'Stock Request Rejected',
      message: `Stock request ${selectedRequest.requestNumber} has been rejected. Reason: ${reason}`,
      branchId: selectedRequest.branchId,
      isRead: false,
      createdAt: new Date().toISOString(),
    });

    setShowRejectModal(false);
    setSelectedRequest(null);
    setRejectionReason('');
    setError('');
  };

  const handleComplete = () => {
    setError('');
    if (!selectedRequest || !currentUser) return;

    for (const item of selectedRequest.items) {
      const qty = approvedQuantities[item.productId] ?? item.approvedQuantity ?? item.requestedQuantity;
      if (!Number.isFinite(qty) || qty < 0) {
        setError('Quantities must be zero or a positive number.');
        return;
      }
    }

    const now = new Date().toISOString();
    const itemsAdded = selectedRequest.items.map((item) => {
      const approvedQty = approvedQuantities[item.productId] ?? item.approvedQuantity ?? item.requestedQuantity;
      return {
        productId: item.productId,
        quantity: approvedQty,
        unitCost: item.unitCost,
      };
    }).filter((item) => item.quantity > 0);

    const actualTotalCost = itemsAdded.reduce((sum, item) => sum + (item.quantity * item.unitCost), 0);

    // Add stock to branch
    itemsAdded.forEach((item) => {
      updateBranchStock(
        item.productId,
        selectedRequest.branchId,
        item.quantity,
        'manual_add',
        `Stock added from approved request ${selectedRequest.requestNumber} (cost ${formatCurrency(item.quantity * item.unitCost)})`
      );
    });

    // Create stock addition record (receipt/history)
    const addition: StockAddition = {
      id: `sa-${Date.now()}`,
      requestId: selectedRequest.id,
      branchId: selectedRequest.branchId,
      addedBy: currentUser.id,
      items: itemsAdded,
      totalCost: actualTotalCost,
      addedAt: now,
    };

    completeStockRequest(selectedRequest.id, addition);

    // Deduct stock purchase cost from cash at hand (recorded as expense)
    if (actualTotalCost > 0) {
      addExpense({
        id: `exp-stock-${Date.now()}`,
        branchId: selectedRequest.branchId,
        category: 'Stock Purchase',
        description: `Stock purchase (approved request ${selectedRequest.requestNumber})`,
        amount: actualTotalCost,
        date: now.split('T')[0],
        recordedBy: currentUser.id,
        createdAt: now,
      });
    }

    addAuditLog({
      id: `log-${Date.now()}`,
      action: 'stock_added',
      module: 'stock',
      description: `Approved stock request ${selectedRequest.requestNumber} completed. Stock added and ${formatCurrency(actualTotalCost)} deducted from cash at hand.`,
      userId: currentUser.id,
      branchId: selectedRequest.branchId,
      createdAt: now,
      metadata: { requestId: selectedRequest.id, requestNumber: selectedRequest.requestNumber, totalCost: actualTotalCost },
    });
    
    addNotification({
      id: `notif-${Date.now()}`,
      type: 'system',
      title: 'Stock Request Completed',
      message: `Stock added for ${selectedRequest.requestNumber}. Cost ${formatCurrency(actualTotalCost)} deducted from cash at hand.`,
      branchId: selectedRequest.branchId,
      isRead: false,
      createdAt: now,
    });

    setShowCompleteModal(false);
    setSelectedRequest(null);
    setError('');
  };

  const openApproveModal = (request: StockRequest) => {
    setError('');
    setSelectedRequest(request);
    const initialQuantities: Record<string, number> = {};
    request.items.forEach((item) => {
      initialQuantities[item.productId] = item.requestedQuantity;
    });
    setApprovedQuantities(initialQuantities);
    setShowApproveModal(true);
  };

  const openRejectModal = (request: StockRequest) => {
    setError('');
    setSelectedRequest(request);
    setRejectionReason('');
    setShowRejectModal(true);
  };

  const openCompleteModal = (request: StockRequest) => {
    setError('');
    setSelectedRequest(request);
    const initialQuantities: Record<string, number> = {};
    request.items.forEach((item) => {
      initialQuantities[item.productId] = item.approvedQuantity || item.requestedQuantity;
    });
    setApprovedQuantities(initialQuantities);
    setShowCompleteModal(true);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">
            <CheckCircle size={12} /> Approved
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
            <XCircle size={12} /> Rejected
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
            <Package size={12} /> Completed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">
            <Clock size={12} /> Pending
          </span>
        );
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white">Stock Approval (HQ)</h2>
          <p className="text-slate-500 text-sm">{pendingRequests.length} pending requests</p>
        </div>
      </div>

      {/* Branch Tabs */}
      <div className="flex flex-wrap gap-2 mb-4">
        <button
          onClick={() => setSelectedBranch('all')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            selectedBranch === 'all'
              ? 'bg-emerald-500 text-white'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
          }`}
        >
          All Branches ({pendingRequests.length})
        </button>
        {branches.map((branch) => (
          <button
            key={branch.id}
            onClick={() => setSelectedBranch(branch.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              selectedBranch === branch.id
                ? 'bg-emerald-500 text-white'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {branch.name.replace(' Shop', '')} ({requestsByBranch[branch.id]?.length || 0})
          </button>
        ))}
      </div>

      {/* Pending Requests */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <h3 className="font-semibold text-slate-800 dark:text-white flex items-center gap-2">
            <Clock size={18} className="text-yellow-500" />
            Pending Approval ({filteredPending.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-700">
          {filteredPending.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              No pending requests for {selectedBranch === 'all' ? 'any branch' : branches.find((b) => b.id === selectedBranch)?.name}
            </div>
          ) : (
            filteredPending.map((request) => {
              const branch = branches.find((b) => b.id === request.branchId);
              const requestedByUser = useStore.getState().getUserById(request.requestedBy);
              const stockType = (request as any).stockType;
              return (
                <div key={request.id} className="p-4 hover:bg-slate-50 dark:hover:bg-slate-700/30">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold text-slate-800 dark:text-white">
                          {request.requestNumber}
                        </span>
                        {getStatusBadge(request.status)}
                        {stockType && (
                          <span className="inline-block bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs px-2 py-0.5 rounded">
                            {stockType}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-500">
                        {branch?.name} • {requestedByUser?.firstName} {requestedByUser?.lastName}
                      </p>
                      <p className="text-xs text-slate-400">
                        {new Date(request.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-slate-800 dark:text-white">
                        {formatCurrency(request.totalCost)}
                      </span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => openApproveModal(request)}
                          className="px-3 py-1.5 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm flex items-center gap-1"
                        >
                          <Check size={14} /> Approve
                        </button>
                        <button
                          onClick={() => openRejectModal(request)}
                          className="px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white rounded-lg text-sm flex items-center gap-1"
                        >
                          <X size={14} /> Reject
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 text-sm text-slate-500">
                    {request.items.map((item, idx) => {
                      const product = products.find((p) => p.id === item.productId);
                      return (
                        <span key={idx} className="inline-block bg-slate-100 dark:bg-slate-700 rounded px-2 py-0.5 mr-2 mb-1">
                          {product?.name} × {item.requestedQuantity}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Approved Requests - Ready to Complete */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <h3 className="font-semibold text-slate-800 dark:text-white flex items-center gap-2">
            <CheckCircle size={18} className="text-green-500" />
            Approved - Ready to Add Stock ({filteredApproved.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-700">
          {filteredApproved.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              No approved requests for {selectedBranch === 'all' ? 'any branch' : branches.find((b) => b.id === selectedBranch)?.name}
            </div>
          ) : (
            filteredApproved.map((request) => {
              const branch = branches.find((b) => b.id === request.branchId);
              const stockType = (request as any).stockType;
              return (
                <div key={request.id} className="p-4 hover:bg-slate-50 dark:hover:bg-slate-700/30">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-semibold text-slate-800 dark:text-white">
                          {request.requestNumber}
                        </span>
                        {getStatusBadge(request.status)}
                        {stockType && (
                          <span className="inline-block bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs px-2 py-0.5 rounded">
                            {stockType}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-500">{branch?.name}</p>
                      <p className="text-xs text-slate-400">
                        Approved: {request.approvedAt ? new Date(request.approvedAt).toLocaleString() : '-'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-slate-800 dark:text-white">
                        {formatCurrency(request.totalCost)}
                      </span>
                      <button
                        onClick={() => openCompleteModal(request)}
                        className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-sm flex items-center gap-1"
                      >
                        <Package size={14} /> Add Stock
                      </button>
                      {currentUser?.role === 'admin' && (
                        <button
                          onClick={() => { if (window.confirm(`Delete approved request ${request.requestNumber}? This cannot be undone.`)) deleteStockRequest(request.id); }}
                          className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          title="Delete request"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Approve Modal */}
      {showApproveModal && selectedRequest && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  Approve Stock Request
                </h3>
                <button onClick={() => setShowApproveModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <p className="text-sm text-slate-500">
                Review and adjust quantities before approving:
              </p>
              {selectedRequest.items.map((item) => {
                const product = products.find((p) => p.id === item.productId);
                return (
                  <div key={item.productId} className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-slate-800 dark:text-white">{product?.name}</span>
                      <span className="text-sm text-slate-500">Requested: {item.requestedQuantity}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-sm text-slate-500">Approve qty:</label>
                      <button
                        onClick={() => setApprovedQuantities({
                          ...approvedQuantities,
                          [item.productId]: snapQty(Math.max(0, (approvedQuantities[item.productId] || item.requestedQuantity) - 0.5)),
                        })}
                        className="p-1 bg-slate-200 dark:bg-slate-600 rounded"
                      >
                        <Minus size={14} />
                      </button>
                      <input
                        type="number"
                        min="0"
                        max={item.requestedQuantity}
                        step="0.0001"
                        value={approvedQuantities[item.productId] || item.requestedQuantity}
                        onChange={(e) => setApprovedQuantities({
                          ...approvedQuantities,
                          [item.productId]: parseFloat(e.target.value) || 0,
                        })}
                        className="w-28 px-2 py-1 text-center border border-slate-300 dark:border-slate-600 rounded"
                        placeholder="0.0000"
                      />
                      <button
                        onClick={() => setApprovedQuantities({
                          ...approvedQuantities,
                          [item.productId]: snapQty(Math.min(item.requestedQuantity, (approvedQuantities[item.productId] || item.requestedQuantity) + 0.5)),
                        })}
                        className="p-1 bg-slate-200 dark:bg-slate-600 rounded"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowApproveModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button onClick={handleApprove} className="px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg flex items-center gap-2">
                  <Check size={18} /> Approve Request
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {showRejectModal && selectedRequest && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  Reject Stock Request
                </h3>
                <button onClick={() => setShowRejectModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reason for Rejection *
                </label>
                <textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  rows={3}
                  placeholder="Please provide a reason for rejecting this request..."
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg resize-none"
                  required
                />
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowRejectModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button
                  onClick={handleReject}
                  className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg flex items-center gap-2"
                >
                  <X size={18} /> Reject Request
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Complete Modal - Add Stock */}
      {showCompleteModal && selectedRequest && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  Add Stock to Inventory
                </h3>
                <button onClick={() => setShowCompleteModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <p className="text-sm text-slate-500">
                Confirm the quantities being added to inventory:
              </p>
              {selectedRequest.items.map((item) => {
                const product = products.find((p) => p.id === item.productId);
                return (
                  <div key={item.productId} className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-800 dark:text-white">{product?.name}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          step="0.0001"
                          value={approvedQuantities[item.productId] || item.approvedQuantity || item.requestedQuantity}
                          onChange={(e) => setApprovedQuantities({
                            ...approvedQuantities,
                            [item.productId]: parseFloat(e.target.value) || 0,
                          })}
                          className="w-28 px-2 py-1 text-center border border-slate-300 dark:border-slate-600 rounded"
                          placeholder="0.0000"
                        />
                        <span className="text-sm text-slate-500">units</span>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="bg-emerald-50 dark:bg-emerald-900/20 rounded-lg p-3 space-y-1">
                <p className="text-sm text-emerald-700 dark:text-emerald-400">
                  This will add stock to {branches.find((b) => b.id === selectedRequest.branchId)?.name}.
                </p>
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  Cost to deduct from cash at hand: {formatCurrency(selectedRequest.items.reduce((sum, item) => {
                    const qty = approvedQuantities[item.productId] ?? item.approvedQuantity ?? item.requestedQuantity;
                    return sum + (Number(qty) || 0) * (Number(item.unitCost) || 0);
                  }, 0))}
                </p>
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowCompleteModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button onClick={handleComplete} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Package size={18} /> Add to Inventory
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

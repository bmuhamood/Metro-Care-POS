import React, { useState, useMemo } from 'react';
import { Search, Edit2, AlertTriangle } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity, snapQty } from '../../data/seedData';
import { ProductThumb } from '../ui/ProductThumb';
import { FormError } from '../ui/FormError';

export const StockManagement: React.FC = () => {
  const { products, branchStocks, branches, updateBranchStock } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustingStock, setAdjustingStock] = useState<{
    productId: string;
    branchId: string;
    currentStock: number;
  } | null>(null);
  const [newQuantity, setNewQuantity] = useState(0);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const stockData = useMemo(() => {
    return products
      .filter((product) => product.isActive)
      .map((product) => {
        const stocks = branchStocks.filter((bs) => bs.productId === product.id);
        const totalStock = stocks.reduce((sum, s) => sum + s.quantity, 0);
        
        return {
          product,
          stocks,
          totalStock,
          isLowStock: stocks.some(
            (s) => s.quantity > 0 && s.quantity <= product.minimumStock
          ),
          isOutOfStock: stocks.some((s) => s.quantity === 0),
        };
      })
      .filter((item) => {
        const matchesSearch =
          item.product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          item.product.sku.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesBranch =
          selectedBranch === 'all' ||
          item.stocks.some((s) => s.branchId === selectedBranch);
        return matchesSearch && matchesBranch;
      });
  }, [products, branchStocks, searchTerm, selectedBranch]);

  const openAdjustModal = (productId: string, branchId: string, currentStock: number) => {
    setAdjustingStock({ productId, branchId, currentStock });
    setNewQuantity(currentStock);
    setReason('');
    setError('');
    setShowAdjustModal(true);
  };

  const handleAdjust = () => {
    setError('');

    if (!adjustingStock) return;

    if (!Number.isFinite(newQuantity) || newQuantity < 0) {
      setError('Quantity must be zero or a positive number.');
      return;
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError('Please provide a reason for this adjustment.');
      return;
    }

    updateBranchStock(
      adjustingStock.productId,
      adjustingStock.branchId,
      newQuantity,
      'adjustment',
      trimmedReason
    );
    setShowAdjustModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Stock Management</h2>
          <p className="text-slate-500">Manage inventory across branches</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="flex-1 min-w-0 relative">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search products..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
            />
          </div>
          <select
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
          >
            <option value="all">All Branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Stock Table */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50 dark:bg-slate-700/50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Product</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">SKU</th>
                {branches.map((branch) => (
                  <th key={branch.id} className="px-4 py-3 text-center text-xs font-medium text-slate-500 uppercase">
                    {branch.name.replace(' Shop', '')}
                  </th>
                ))}
                <th className="px-4 py-3 text-center text-xs font-medium text-slate-500 uppercase">Total</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-slate-500 uppercase">Min</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {stockData.map((item) => {
                const stockValue = item.stocks.reduce(
                  (sum, s) => sum + s.quantity * (s.sellingPrice ?? item.product.sellingPrice),
                  0
                );
                return (
                  <tr key={item.product.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <ProductThumb
                          src={item.product.imageUrl}
                          alt={item.product.name}
                          className="w-10 h-10 rounded-lg"
                          iconClassName="w-5 h-5"
                        />
                        <div>
                          <p className="font-medium text-slate-800 dark:text-white">{item.product.name}</p>
                          {item.isLowStock && (
                            <span className="text-xs text-yellow-600 dark:text-yellow-400 flex items-center gap-1">
                              <AlertTriangle size={12} /> Low Stock
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-sm text-slate-500">{item.product.sku}</td>
                    {branches.map((branch) => {
                      const stock = item.stocks.find((s) => s.branchId === branch.id);
                      const qty = stock?.quantity || 0;
                      return (
                        <td key={branch.id} className="px-4 py-4 text-center">
                          <button
                            onClick={() => openAdjustModal(item.product.id, branch.id, qty)}
                            className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-700 ${
                              qty === 0
                                ? 'text-red-600 dark:text-red-400'
                                : qty <= item.product.minimumStock
                                ? 'text-yellow-600 dark:text-yellow-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {formatQuantity(qty)}
                            <Edit2 size={12} />
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-4 py-4 text-center font-medium text-slate-800 dark:text-white">
                      {formatQuantity(item.totalStock)}
                    </td>
                    <td className="px-4 py-4 text-center text-slate-500">{item.product.minimumStock}</td>
                    <td className="px-4 py-4 text-right font-medium text-slate-800 dark:text-white">
                      {formatCurrency(stockValue)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjust Modal */}
      {showAdjustModal && adjustingStock && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                Adjust Stock
              </h3>
              <p className="text-sm text-slate-500 mt-1">
                {products.find((p) => p.id === adjustingStock.productId)?.name}
              </p>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Current Stock
                </label>
                <p className="text-2xl font-bold text-slate-800 dark:text-white">
                  {adjustingStock.currentStock}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  New Quantity
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  value={newQuantity}
                  onChange={(e) => setNewQuantity(snapQty(parseFloat(e.target.value) || 0))}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-2xl font-bold text-center"
                  placeholder="0.0000"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reason *
                </label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Enter reason for adjustment"
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button
                  onClick={() => setShowAdjustModal(false)}
                  className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAdjust}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg"
                >
                  Save Adjustment
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState, useMemo } from 'react';
import { Plus, Edit2, Trash2, X, Save } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency } from '../../data/seedData';
import { Expense } from '../../types';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { can } from '../../utils/permissions';

export const Expenses: React.FC = () => {
  const { expenses, branches, currentUser, addExpense, updateExpense, deleteExpense } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [branchFilter, setBranchFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [view, setView] = useState<ViewMode>('list');
  const [formData, setFormData] = useState({
    branchId: currentUser?.branchId || branches[0]?.id || '',
    category: '',
    description: '',
    amount: 0,
    date: new Date().toISOString().split('T')[0],
  });

  const expenseCategories = [
    'Rent', 'Utilities', 'Salary', 'Transport', 'Supplies', 'Maintenance', 'Marketing', 'Stock Purchase', 'Other'
  ];

  const isAdmin = currentUser?.role === 'admin';
  const canManageExpense = can(currentUser, 'expenses.manage');

  const filteredExpenses = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return expenses.filter((expense) => {
      const matchesBranch = branchFilter === 'all' || expense.branchId === branchFilter;
      const matchesDate = !dateFilter || expense.date === dateFilter;
      const expenseMonth = (expense.date || '').slice(0, 7);
      const matchesMonth = !monthFilter || expenseMonth === monthFilter;
      const matchesUserBranch = isAdmin || expense.branchId === currentUser?.branchId;
      const matchesSearch =
        !term ||
        expense.description.toLowerCase().includes(term) ||
        expense.category.toLowerCase().includes(term);
      return matchesBranch && matchesDate && matchesMonth && matchesUserBranch && matchesSearch;
    }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [expenses, branchFilter, dateFilter, monthFilter, isAdmin, currentUser, searchTerm]);

  const availableMonths = useMemo(() => {
    const keys = new Set<string>();
    expenses.forEach((expense) => {
      const matchesBranch = branchFilter === 'all' || expense.branchId === branchFilter;
      const matchesUserBranch = isAdmin || expense.branchId === currentUser?.branchId;
      if (!matchesBranch || !matchesUserBranch) return;
      const key = (expense.date || '').slice(0, 7);
      if (key) keys.add(key);
    });
    return Array.from(keys).sort().reverse();
  }, [expenses, branchFilter, isAdmin, currentUser]);

  const monthLabel = (key: string) => {
    const [y, m] = key.split('-').map(Number);
    if (!y || !m) return key;
    return new Date(y, m - 1, 1).toLocaleDateString('en-UG', { month: 'long', year: 'numeric' });
  };

  const totalExpenses = useMemo(() => {
    return filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
  }, [filteredExpenses]);

  const expensesByCategory = useMemo(() => {
    const byCategory: Record<string, number> = {};
    filteredExpenses.forEach((e) => {
      byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
    });
    return Object.entries(byCategory).sort(([, a], [, b]) => b - a);
  }, [filteredExpenses]);

  const openModal = (expense?: Expense) => {
    if (expense) {
      setEditingExpense(expense);
      setFormData({
        branchId: expense.branchId,
        category: expense.category,
        description: expense.description,
        amount: expense.amount,
        date: expense.date,
      });
    } else {
      setEditingExpense(null);
      setFormData({
        branchId: currentUser?.branchId || branches[0]?.id || '',
        category: '',
        description: '',
        amount: 0,
        date: new Date().toISOString().split('T')[0],
      });
    }
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingExpense) {
      updateExpense(editingExpense.id, formData);
    } else {
      addExpense({
        ...formData,
        id: `exp-${Date.now()}`,
        recordedBy: currentUser?.id || '',
        createdAt: new Date().toISOString(),
      });
    }
    setShowModal(false);
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white">Expenses</h2>
          <p className="text-slate-500 text-sm">{filteredExpenses.length} expenses recorded</p>
        </div>
        {canManageExpense && (
          <button
            onClick={() => openModal()}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors"
          >
            <Plus size={18} />
            Add Expense
          </button>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <p className="text-xs md:text-sm text-slate-500">Total Expenses</p>
          <p className="text-xl md:text-2xl font-bold text-red-600">{formatCurrency(totalExpenses)}</p>
        </div>
        {expensesByCategory.slice(0, 3).map(([category, amount]) => (
          <div key={category} className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
            <p className="text-xs md:text-sm text-slate-500">{category}</p>
            <p className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">{formatCurrency(amount)}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by description or category..."
          />
          {isAdmin && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          )}
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => { setMonthFilter(e.target.value); if (e.target.value) setDateFilter(''); }}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
            title="Filter by month"
          />
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => { setDateFilter(e.target.value); if (e.target.value) setMonthFilter(''); }}
            className="px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
            title="Filter by exact day"
          />
          <ViewToggle view={view} onChange={setView} className="self-start sm:self-auto" />
        </div>
        {availableMonths.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              onClick={() => setMonthFilter('')}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                !monthFilter
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
              }`}
            >
              All months
            </button>
            {availableMonths.map((key) => (
              <button
                key={key}
                onClick={() => { setMonthFilter(key); setDateFilter(''); }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  monthFilter === key
                    ? 'bg-emerald-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
                }`}
              >
                {monthLabel(key)}
              </button>
            ))}
          </div>
        )}
      </div>

      {view === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
          {filteredExpenses.map((expense) => {
            const branch = branches.find((b) => b.id === expense.branchId);
            return (
              <div
                key={expense.id}
                className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-white">{expense.description}</p>
                    <p className="text-xs text-slate-500">{new Date(expense.date).toLocaleDateString()}</p>
                  </div>
                  <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300 shrink-0">
                    {expense.category}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                  <span className="text-xs text-slate-500">{branch?.name?.replace(' Shop', '') || '-'}</span>
                  <span className="font-bold text-red-600">{formatCurrency(expense.amount)}</span>
                </div>
                <div className="flex items-center justify-end gap-1 mt-2">
                  {canManageExpense && (
                    <button
                      onClick={() => openModal(expense)}
                      className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                    >
                      <Edit2 size={14} />
                    </button>
                  )}
                  {canManageExpense && (
                    <button
                      onClick={() => setConfirmDeleteId(expense.id)}
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Expenses Table */}
      {view === 'list' && (
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-700/50">
              <tr>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Date</th>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Branch</th>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Category</th>
                <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Description</th>
                <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Amount</th>
                <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {filteredExpenses.map((expense) => {
                const branch = branches.find((b) => b.id === expense.branchId);
                return (
                  <tr key={expense.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-3 md:px-4 py-3 text-slate-600 dark:text-slate-400">
                      {new Date(expense.date).toLocaleDateString()}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-slate-600 dark:text-slate-400">
                      {branch?.name?.replace(' Shop', '') || '-'}
                    </td>
                    <td className="px-3 md:px-4 py-3">
                      <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                        {expense.category}
                      </span>
                    </td>
                    <td className="px-3 md:px-4 py-3 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {expense.description}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-right font-medium text-red-600">
                      {formatCurrency(expense.amount)}
                    </td>
                    <td className="px-3 md:px-4 py-3 text-right">
                      {canManageExpense && (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openModal(expense)}
                            className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            onClick={() => setConfirmDeleteId(expense.id)}
                            className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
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

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  {editingExpense ? 'Edit Expense' : 'Add Expense'}
                </h3>
                <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-4 md:p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Branch *</label>
                <select
                  required
                  value={formData.branchId}
                  onChange={(e) => setFormData({ ...formData, branchId: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                  disabled={!isAdmin}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Category *</label>
                <select
                  required
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                >
                  <option value="">Select Category</option>
                  {expenseCategories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Description *</label>
                <input
                  type="text"
                  required
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Enter expense description"
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Amount (UGX) *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: Number(e.target.value) })}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  {editingExpense ? 'Update' : 'Add'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteId !== null}
        title="Delete Expense?"
        message="This will permanently delete this expense. This cannot be undone."
        confirmLabel="Delete"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) deleteExpense(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
};

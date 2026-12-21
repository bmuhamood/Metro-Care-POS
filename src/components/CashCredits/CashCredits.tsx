import React, { useState, useMemo } from 'react';
import {
  Banknote,
  Plus,
  X,
  Save,
  HandCoins,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Clock,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency } from '../../data/seedData';
import { CashCredit, CashCreditType } from '../../types';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { ConfirmDialog } from '../ui/ConfirmDialog';

const TYPE_META: Record<CashCreditType, { label: string; badge: string }> = {
  staff_advance: {
    label: 'Staff Advance',
    badge: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  },
  owner_drawing: {
    label: 'Owner Drawing',
    badge: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
  },
  loan: {
    label: 'Loan Given',
    badge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  },
  petty_cash: {
    label: 'Petty Cash',
    badge: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400',
  },
  other: {
    label: 'Other',
    badge: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  },
};

const DEFAULT_TYPE_META = {
  label: 'Unknown',
  badge: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
};

function getTypeMeta(type: string | undefined) {
  return (type && TYPE_META[type as CashCreditType]) || DEFAULT_TYPE_META;
}

export const CashCredits: React.FC = () => {
  const {
    cashCredits,
    branches,
    users,
    currentUser,
    addCashCredit,
    deleteCashCredit,
    repayCashCredit,
    addAuditLog,
    sales,
    expenses,
    capitals,
  } = useStore();

  const [showModal, setShowModal] = useState(false);
  const [repayTarget, setRepayTarget] = useState<CashCredit | null>(null);
  const [repayAmount, setRepayAmount] = useState(0);
  const [repayNote, setRepayNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [branchFilter, setBranchFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [view, setView] = useState<ViewMode>('grid');

  const [form, setForm] = useState({
    branchId: branches[0]?.id || '',
    recipientName: '',
    recipientUserId: '',
    type: 'staff_advance' as CashCreditType,
    reason: '',
    amount: 0,
    date: new Date().toISOString().split('T')[0],
    dueDate: '',
  });

  const filtered = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return cashCredits
      .filter((cc) => branchFilter === 'all' || cc.branchId === branchFilter)
      .filter((cc) => statusFilter === 'all' || cc.status === statusFilter)
      .filter((cc) => {
        if (!term) return true;
        const branch = branches.find((b) => b.id === cc.branchId);
        const haystack = `${cc.reference} ${cc.recipientName} ${cc.reason || ''} ${branch?.name || ''}`.toLowerCase();
        return haystack.includes(term);
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [cashCredits, branchFilter, statusFilter, searchTerm, branches]);

  const totals = useMemo(() => {
    const scope = cashCredits.filter(
      (cc) => branchFilter === 'all' || cc.branchId === branchFilter
    );
    const issued = scope.reduce((s, cc) => s + cc.amount, 0);
    const repaid = scope.reduce((s, cc) => s + cc.amountRepaid, 0);
    const outstanding = scope.reduce((s, cc) => s + cc.balance, 0);

    // Real cash position for the same scope
    const cashIn = sales
      .filter(
        (s) =>
          (branchFilter === 'all' || s.branchId === branchFilter) &&
          s.paymentMethod === 'cash' &&
          !s.isReturned
      )
      .reduce((sum, s) => sum + (s.amountPaid - Math.max(0, s.balance)), 0);
    const cashOutExpenses = expenses
      .filter((e) => branchFilter === 'all' || e.branchId === branchFilter)
      .reduce((sum, e) => sum + e.amount, 0);
    const cashAdjustment = capitals
      .filter((c) => branchFilter === 'all' || c.branchId === branchFilter)
      .reduce((sum, c) => sum + (Number(c.cashInHand) || 0), 0);

    return {
      issued,
      repaid,
      outstanding,
      cashAtHand: cashIn - cashOutExpenses - outstanding + cashAdjustment,
    };
  }, [cashCredits, branchFilter, sales, expenses, capitals]);

  const nextReference = () =>
    `CC-${String(cashCredits.length + 1).padStart(5, '0')}`;

  const resetForm = () => {
    setForm({
      branchId: branches[0]?.id || '',
      recipientName: '',
      recipientUserId: '',
      type: 'staff_advance',
      reason: '',
      amount: 0,
      date: new Date().toISOString().split('T')[0],
      dueDate: '',
    });
    setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const amount = Math.round(Number(form.amount) || 0);
    if (!form.recipientName.trim()) {
      setError('Enter who is receiving the cash.');
      return;
    }
    if (amount <= 0) {
      setError('Amount must be greater than zero.');
      return;
    }

    const now = new Date().toISOString();
    const credit: CashCredit = {
      id: `cc-${Date.now()}`,
      reference: nextReference(),
      branchId: form.branchId,
      recipientName: form.recipientName.trim(),
      recipientUserId: form.recipientUserId || undefined,
      type: form.type,
      reason: form.reason.trim(),
      amount,
      amountRepaid: 0,
      balance: amount,
      status: 'outstanding',
      date: form.date,
      dueDate: form.dueDate || undefined,
      repayments: [],
      recordedBy: currentUser?.id || '',
      createdAt: now,
      updatedAt: now,
    };

    addCashCredit(credit);
    addAuditLog({
      id: `log-${Date.now()}`,
      action: 'stock_adjusted',
      module: 'cash',
      description: `Cash credit ${credit.reference} of ${formatCurrency(amount)} issued to ${credit.recipientName} (${getTypeMeta(credit.type).label})`,
      userId: currentUser?.id || '',
      branchId: credit.branchId,
      createdAt: now,
      metadata: { cashCreditId: credit.id, amount },
    });

    setShowModal(false);
    resetForm();
  };

  const handleRepay = () => {
    if (!repayTarget) return;
    const amount = Math.round(Number(repayAmount) || 0);
    if (amount <= 0 || amount > repayTarget.balance) return;

    const now = new Date().toISOString();
    repayCashCredit(repayTarget.id, {
      id: `ccr-${Date.now()}`,
      amount,
      date: now.split('T')[0],
      note: repayNote.trim(),
      recordedBy: currentUser?.id || '',
    });

    addAuditLog({
      id: `log-${Date.now()}`,
      action: 'stock_adjusted',
      module: 'cash',
      description: `Cash credit ${repayTarget.reference} repayment of ${formatCurrency(amount)} received from ${repayTarget.recipientName}`,
      userId: currentUser?.id || '',
      branchId: repayTarget.branchId,
      createdAt: now,
      metadata: { cashCreditId: repayTarget.id, amount },
    });

    setRepayTarget(null);
    setRepayAmount(0);
    setRepayNote('');
  };

  const statusBadge = (cc: CashCredit) => {
    if (cc.status === 'settled')
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
          <CheckCircle2 size={12} /> Settled
        </span>
      );
    if (cc.status === 'partial')
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400">
          <Clock size={12} /> Partial
        </span>
      );
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
        <AlertCircle size={12} /> Outstanding
      </span>
    );
  };

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <HandCoins size={22} className="text-amber-500" />
            Cash Credits
          </h2>
          <p className="text-slate-500 text-sm">
            Cash taken out of the till — advances, drawings, loans and petty cash.
            Reduces Cash at Hand until repaid.
          </p>
        </div>
        <button
          onClick={() => {
            resetForm();
            setShowModal(true);
          }}
          className="flex items-center justify-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors shadow-sm"
        >
          <Plus size={18} />
          Record Cash Credit
        </button>
      </div>

      {/* Distinction notice */}
      <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-800 dark:text-amber-300 flex gap-2">
        <AlertCircle size={18} className="flex-shrink-0 mt-0.5" />
        <span>
          <strong>Not the same as Credit Sales.</strong> Credit Sales are goods
          taken by a customer on credit. Cash Credits are physical cash removed
          from the till — they reduce your Cash at Hand immediately.
        </span>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2 mb-1">
            <Banknote size={15} className="text-slate-400" />
            <p className="text-xs text-slate-500">Total Issued</p>
          </div>
          <p className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">
            {formatCurrency(totals.issued)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2 mb-1">
            <CheckCircle2 size={15} className="text-green-500" />
            <p className="text-xs text-slate-500">Repaid</p>
          </div>
          <p className="text-lg md:text-xl font-bold text-green-600">
            {formatCurrency(totals.repaid)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2 mb-1">
            <TrendingDown size={15} className="text-red-500" />
            <p className="text-xs text-slate-500">Outstanding</p>
          </div>
          <p className="text-lg md:text-xl font-bold text-red-600">
            {formatCurrency(totals.outstanding)}
          </p>
        </div>
        <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-xl p-4 shadow-sm text-white">
          <div className="flex items-center gap-2 mb-1">
            <Wallet size={15} />
            <p className="text-xs opacity-90">Cash at Hand (after credits)</p>
          </div>
          <p className="text-lg md:text-xl font-bold">
            {formatCurrency(totals.cashAtHand)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by reference, recipient, or reason..."
          />
          <div className="flex gap-3">
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full min-w-0 truncate sm:w-auto px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-w-0 truncate sm:w-auto px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
            >
              <option value="all">All Statuses</option>
              <option value="outstanding">Outstanding</option>
              <option value="partial">Partial</option>
              <option value="settled">Settled</option>
            </select>
            <ViewToggle view={view} onChange={setView} className="hidden sm:flex" />
          </div>
        </div>
      </div>

      {/* Compact List View */}
      {view === 'list' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-700/50">
                <tr>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Reference</th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Recipient</th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden sm:table-cell">Branch</th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden md:table-cell">Type</th>
                  <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Amount</th>
                  <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Balance</th>
                  <th className="px-3 md:px-4 py-3 text-center text-xs font-medium text-slate-500 uppercase">Status</th>
                  <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filtered.map((cc) => {
                  const branch = branches.find((b) => b.id === cc.branchId);
                  const meta = getTypeMeta(cc.type);
                  return (
                    <tr key={cc.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                      <td className="px-3 md:px-4 py-3 font-medium text-slate-800 dark:text-white">{cc.reference}</td>
                      <td className="px-3 md:px-4 py-3 text-slate-600 dark:text-slate-400">
                        <p className="truncate max-w-[10rem]">{cc.recipientName}</p>
                        <p className="text-xs text-slate-500">{new Date(cc.date).toLocaleDateString()}</p>
                      </td>
                      <td className="px-3 md:px-4 py-3 text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                        {branch?.name || '-'}
                      </td>
                      <td className="px-3 md:px-4 py-3 hidden md:table-cell">
                        <span className={`px-2 py-0.5 rounded text-xs font-medium ${meta.badge}`}>{meta.label}</span>
                      </td>
                      <td className="px-3 md:px-4 py-3 text-right text-slate-800 dark:text-white font-medium">
                        {formatCurrency(cc.amount)}
                      </td>
                      <td className="px-3 md:px-4 py-3 text-right">
                        {cc.balance > 0 ? (
                          <span className="text-red-600 font-medium">{formatCurrency(cc.balance)}</span>
                        ) : (
                          <span className="text-green-600 text-xs font-medium">Settled</span>
                        )}
                      </td>
                      <td className="px-3 md:px-4 py-3 text-center">{statusBadge(cc)}</td>
                      <td className="px-3 md:px-4 py-3 text-right whitespace-nowrap">
                        {cc.balance > 0 && (
                          <button
                            onClick={() => {
                              setRepayTarget(cc);
                              setRepayAmount(cc.balance);
                              setRepayNote('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-medium mr-1"
                          >
                            <Banknote size={13} />
                            Repay
                          </button>
                        )}
                        <button
                          onClick={() => setConfirmDeleteId(cc.id)}
                          className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg align-middle"
                          title="Delete record"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Card Grid List */}
      {view === 'grid' && (
      <div className="space-y-3">
        {filtered.length === 0 && (
          <div className="bg-white dark:bg-slate-800 rounded-xl p-10 text-center border border-slate-200 dark:border-slate-700">
            <HandCoins size={40} className="mx-auto text-slate-300 mb-3" />
            <p className="text-slate-500">No cash credits recorded for this filter.</p>
          </div>
        )}
        {filtered.map((cc) => {
          const branch = branches.find((b) => b.id === cc.branchId);
          const meta = getTypeMeta(cc.type);
          return (
            <div
              key={cc.id}
              className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="font-semibold text-slate-800 dark:text-white">
                      {cc.reference}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${meta.badge}`}>
                      {meta.label}
                    </span>
                    {statusBadge(cc)}
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 font-medium">
                    {cc.recipientName}
                  </p>
                  <p className="text-xs text-slate-500">
                    {branch?.name} · {new Date(cc.date).toLocaleDateString()}
                    {cc.dueDate && ` · Due ${new Date(cc.dueDate).toLocaleDateString()}`}
                  </p>
                  {cc.reason && (
                    <p className="text-xs text-slate-500 mt-1 italic">{cc.reason}</p>
                  )}
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-lg font-bold text-slate-800 dark:text-white">
                    {formatCurrency(cc.amount)}
                  </p>
                  {cc.amountRepaid > 0 && (
                    <p className="text-xs text-green-600">
                      Repaid {formatCurrency(cc.amountRepaid)}
                    </p>
                  )}
                  {cc.balance > 0 && (
                    <p className="text-sm font-semibold text-red-600">
                      Owing {formatCurrency(cc.balance)}
                    </p>
                  )}
                </div>
              </div>

              {cc.repayments.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                  <p className="text-xs font-medium text-slate-500 mb-1">Repayments</p>
                  <div className="space-y-1">
                    {cc.repayments.map((r) => (
                      <div key={r.id} className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span>
                          {new Date(r.date).toLocaleDateString()}
                          {r.note && ` — ${r.note}`}
                        </span>
                        <span className="font-medium text-green-600">
                          +{formatCurrency(r.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between">
                {cc.balance > 0 ? (
                  <button
                    onClick={() => {
                      setRepayTarget(cc);
                      setRepayAmount(cc.balance);
                      setRepayNote('');
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-xs font-medium"
                  >
                    <Banknote size={14} />
                    Record Repayment
                  </button>
                ) : (
                  <span className="text-xs text-green-600 font-medium flex items-center gap-1">
                    <CheckCircle2 size={14} /> Fully repaid — cash restored
                  </span>
                )}
                <button
                  onClick={() => setConfirmDeleteId(cc.id)}
                  className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                  title="Delete record"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Add Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md max-h-[92vh] overflow-y-auto my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-800">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-white">
                Record Cash Credit
              </h3>
              <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                <X size={20} className="text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 md:p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg flex items-center gap-2 text-red-600 text-sm">
                  <AlertCircle size={16} /> {error}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Branch *</label>
                  <select
                    value={form.branchId}
                    onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Type *</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value as CashCreditType })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                  >
                    {(Object.keys(TYPE_META) as CashCreditType[]).map((t) => (
                      <option key={t} value={t}>{TYPE_META[t].label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Select Staff (optional)
                </label>
                <select
                  value={form.recipientUserId}
                  onChange={(e) => {
                    const u = users.find((x) => x.id === e.target.value);
                    setForm({
                      ...form,
                      recipientUserId: e.target.value,
                      recipientName: u ? `${u.firstName} ${u.lastName}` : form.recipientName,
                    });
                  }}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                >
                  <option value="">— Not a staff member —</option>
                  {users.filter((u) => u.isActive).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.firstName} {u.lastName} ({u.role === 'admin' ? 'Admin' : 'Sales Rep'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Recipient Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.recipientName}
                  onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
                  placeholder="Who is taking the cash?"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Amount (UGX) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: parseFloat(e.target.value) || 0 })}
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-xl font-bold text-center"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Reason</label>
                <textarea
                  rows={2}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="Why is this cash being taken out?"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm resize-none"
                />
              </div>

              <div className="bg-red-50 dark:bg-red-900/20 rounded-lg p-3 text-xs text-red-700 dark:text-red-400">
                This will immediately reduce Cash at Hand by{' '}
                <strong>{formatCurrency(Math.round(form.amount) || 0)}</strong> until repaid.
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} /> Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Repayment Modal */}
      {repayTarget && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-sm">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-white">
                Record Repayment
              </h3>
              <button onClick={() => setRepayTarget(null)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                <X size={20} className="text-slate-400" />
              </button>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                <p className="text-xs text-slate-500">{repayTarget.reference} · {repayTarget.recipientName}</p>
                <p className="text-sm text-slate-500 mt-1">Outstanding</p>
                <p className="text-2xl font-bold text-red-600">{formatCurrency(repayTarget.balance)}</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Repayment Amount (UGX)
                </label>
                <input
                  type="number"
                  min="1"
                  max={repayTarget.balance}
                  value={repayAmount}
                  onChange={(e) => setRepayAmount(parseFloat(e.target.value) || 0)}
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-2xl font-bold text-center"
                />
              </div>
              <button
                onClick={() => setRepayAmount(repayTarget.balance)}
                className="w-full py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 rounded-lg text-sm font-medium"
              >
                Repay Full Amount
              </button>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Note</label>
                <input
                  type="text"
                  value={repayNote}
                  onChange={(e) => setRepayNote(e.target.value)}
                  placeholder="e.g. Deducted from salary"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm"
                />
              </div>
              <div className="bg-emerald-50 dark:bg-emerald-900/20 rounded-lg p-3 text-xs text-emerald-700 dark:text-emerald-400">
                Recording this repayment restores{' '}
                <strong>{formatCurrency(Math.round(repayAmount) || 0)}</strong> back to Cash at Hand.
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setRepayTarget(null)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button
                  onClick={handleRepay}
                  disabled={repayAmount <= 0 || repayAmount > repayTarget.balance}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-300 text-white rounded-lg flex items-center gap-2"
                >
                  <Banknote size={18} /> Confirm
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteId !== null}
        title="Delete Cash Credit?"
        message="This permanently deletes this cash credit and its repayment history. This cannot be undone."
        confirmLabel="Delete"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) deleteCashCredit(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
};

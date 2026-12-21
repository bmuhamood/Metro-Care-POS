import React, { useState, useMemo } from 'react';
import { Wallet, TrendingUp, DollarSign, Package, Edit2, X, Save } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency } from '../../data/seedData';
import { FormError } from '../ui/FormError';

export const CapitalAccount: React.FC = () => {
  const { 
    capitals, 
    accountBalances, 
    branches, 
    branchStocks, 
    products, 
    currentUser, 
    sales,
    expenses,
    cashCredits,
    updateCapital, 
    updateAccountBalance,
    addAuditLog,
  } = useStore();
  const [showCapitalModal, setShowCapitalModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<string>('');
  const [capitalForm, setCapitalForm] = useState({
    initialCapital: 0,
    additionalCapital: 0,
  });
  const [accountForm, setAccountForm] = useState({
    openingBalance: 0,
  });
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashForm, setCashForm] = useState({
    actualCash: 0,
    note: '',
  });
  const [error, setError] = useState('');

  const isAdmin = currentUser?.role === 'admin';

  // Dynamically calculate stock value per branch from actual stock
  const getStockValue = (branchId: string) => {
    return branchStocks
      .filter((bs) => bs.branchId === branchId)
      .reduce((sum, bs) => {
        const product = products.find((p) => p.id === bs.productId);
        return sum + (product ? bs.quantity * (bs.sellingPrice ?? product.sellingPrice) : 0);
      }, 0);
  };

  // Dynamically calculate total sales per branch from actual sales
  const getBranchSales = (branchId: string) => {
    return sales
      .filter((s) => s.branchId === branchId && !s.isReturned)
      .reduce((sum, s) => sum + s.totalAmount, 0);
  };

  // Dynamically calculate total expenses per branch from actual expenses
  const getBranchExpenses = (branchId: string) => {
    return expenses
      .filter((e) => e.branchId === branchId)
      .reduce((sum, e) => sum + e.amount, 0);
  };

  // Outstanding cash credits (cash physically removed from the till)
  const getCashCreditsOut = (branchId: string) => {
    return cashCredits
      .filter((cc) => cc.branchId === branchId)
      .reduce((sum, cc) => sum + cc.balance, 0);
  };

  // System cash in hand = cash sales - expenses - outstanding cash credits.
  // Admin can apply a manual adjustment (stored in capital.cashInHand) when the real till count differs.
  const getSystemCashInHand = (branchId: string) => {
    const cashSales = sales
      .filter((s) => s.branchId === branchId && s.paymentMethod === 'cash' && !s.isReturned)
      .reduce((sum, s) => sum + s.amountPaid - Math.max(0, s.balance), 0);
    const branchExpenses = getBranchExpenses(branchId);
    const creditsOut = getCashCreditsOut(branchId);
    return cashSales - branchExpenses - creditsOut;
  };

  const getCashAdjustment = (branchId: string) => {
    const capital = capitals.find((c) => c.branchId === branchId);
    return Number(capital?.cashInHand || 0);
  };

  const getCashInHand = (branchId: string) => {
    return getSystemCashInHand(branchId) + getCashAdjustment(branchId);
  };

  // Compute dynamic branch data
  const branchData = useMemo(() => {
    return branches.map((branch) => {
      const capital = capitals.find((c) => c.branchId === branch.id);
      const account = accountBalances.find((a) => a.branchId === branch.id);
      const stockValue = getStockValue(branch.id);
      const totalSales = getBranchSales(branch.id);
      const totalExpenses = getBranchExpenses(branch.id);
      const systemCashInHand = getSystemCashInHand(branch.id);
      const cashAdjustment = getCashAdjustment(branch.id);
      const cashInHand = systemCashInHand + cashAdjustment;
      const cashCreditsOut = getCashCreditsOut(branch.id);
      const openingBalance = account?.openingBalance || 0;
      // Include admin cash adjustment so manual cash-at-hand corrections are reflected in account balance too.
      const currentBalance = openingBalance + totalSales - totalExpenses + cashAdjustment;
      const initialCapital = capital?.initialCapital || 0;
      const additionalCapital = capital?.additionalCapital || 0;
      const totalCapital = initialCapital + additionalCapital;

      return {
        branch,
        capital,
        account,
        stockValue,
        totalSales,
        totalExpenses,
        systemCashInHand,
        cashAdjustment,
        cashInHand,
        cashCreditsOut,
        openingBalance,
        currentBalance,
        initialCapital,
        additionalCapital,
        totalCapital,
      };
    });
  }, [branches, capitals, accountBalances, sales, expenses, branchStocks, products, cashCredits]);

  const openCapitalModal = (branchId: string) => {
    const capital = capitals.find((c) => c.branchId === branchId);
    setSelectedBranch(branchId);
    setCapitalForm({
      initialCapital: capital?.initialCapital || 0,
      additionalCapital: capital?.additionalCapital || 0,
    });
    setShowCapitalModal(true);
  };

  const openAccountModal = (branchId: string) => {
    const account = accountBalances.find((a) => a.branchId === branchId);
    setSelectedBranch(branchId);
    setAccountForm({
      openingBalance: account?.openingBalance || 0,
    });
    setShowAccountModal(true);
  };

  const openCashModal = (branchId: string) => {
    setError('');
    setSelectedBranch(branchId);
    setCashForm({
      actualCash: getCashInHand(branchId),
      note: '',
    });
    setShowCashModal(true);
  };

  const handleCapitalSubmit = () => {
    setError('');

    if (!selectedBranch) {
      setError('Please select a branch first.');
      return;
    }
    if (!Number.isFinite(capitalForm.initialCapital) || !Number.isFinite(capitalForm.additionalCapital)) {
      setError('Capital amounts must be valid numbers.');
      return;
    }
    if (capitalForm.initialCapital < 0 || capitalForm.additionalCapital < 0) {
      setError('Capital amounts cannot be negative.');
      return;
    }

    updateCapital(selectedBranch, {
      initialCapital: capitalForm.initialCapital,
      additionalCapital: capitalForm.additionalCapital,
      totalCapital: capitalForm.initialCapital + capitalForm.additionalCapital,
      stockValue: getStockValue(selectedBranch),
      lastUpdated: new Date().toISOString(),
    });
    setShowCapitalModal(false);
  };

  const handleAccountSubmit = () => {
    setError('');

    if (!selectedBranch) {
      setError('Please select a branch first.');
      return;
    }
    if (!Number.isFinite(accountForm.openingBalance)) {
      setError('Opening balance must be a valid number.');
      return;
    }

    updateAccountBalance(selectedBranch, {
      openingBalance: accountForm.openingBalance,
    });
    setShowAccountModal(false);
  };

  const handleCashSubmit = () => {
    setError('');
    if (!isAdmin) {
      setError('Only administrators can edit cash at hand.');
      return;
    }
    if (!selectedBranch) {
      setError('Please select a branch first.');
      return;
    }
    if (!Number.isFinite(cashForm.actualCash)) {
      setError('Cash at hand must be a valid number.');
      return;
    }

    const systemCash = getSystemCashInHand(selectedBranch);
    const adjustment = cashForm.actualCash - systemCash;
    const branch = branches.find((b) => b.id === selectedBranch);

    updateCapital(selectedBranch, {
      cashInHand: adjustment,
      lastUpdated: new Date().toISOString(),
    });

    addAuditLog({
      id: `log-${Date.now()}`,
      action: 'cash_adjusted',
      module: 'capital',
      description: `Cash at hand for ${branch?.name || selectedBranch} set to ${formatCurrency(cashForm.actualCash)} (system: ${formatCurrency(systemCash)}, adjustment: ${formatCurrency(adjustment)})${cashForm.note.trim() ? `. Note: ${cashForm.note.trim()}` : ''}`,
      userId: currentUser?.id || '',
      branchId: selectedBranch,
      createdAt: new Date().toISOString(),
      metadata: { actualCash: cashForm.actualCash, systemCash, adjustment, note: cashForm.note.trim() },
    });

    setShowCashModal(false);
  };

  // Totals computed dynamically from real data
  const totalCapital = branchData.reduce((sum, b) => sum + b.totalCapital, 0);
  const totalStockValue = branchData.reduce((sum, b) => sum + b.stockValue, 0);
  const totalCash = branchData.reduce((sum, b) => sum + b.cashInHand, 0);
  const totalAccountBalance = branchData.reduce((sum, b) => sum + b.currentBalance, 0);

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-white">Capital & Account</h2>
          <p className="text-slate-500 text-sm">Track capital investment and account balances</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl p-4 shadow-sm text-white">
          <div className="flex items-center gap-2 mb-2">
            <Wallet size={16} />
            <p className="text-xs opacity-90">Total Capital</p>
          </div>
          <p className="text-lg md:text-xl font-bold">{formatCurrency(totalCapital)}</p>
        </div>
        <div className="bg-gradient-to-br from-purple-500 to-purple-600 rounded-xl p-4 shadow-sm text-white">
          <div className="flex items-center gap-2 mb-2">
            <Package size={16} />
            <p className="text-xs opacity-90">Stock Value</p>
          </div>
          <p className="text-lg md:text-xl font-bold">{formatCurrency(totalStockValue)}</p>
        </div>
        <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-xl p-4 shadow-sm text-white">
          <div className="flex items-center gap-2 mb-2">
            <DollarSign size={16} />
            <p className="text-xs opacity-90">Cash in Hand</p>
          </div>
          <p className="text-lg md:text-xl font-bold">{formatCurrency(totalCash)}</p>
        </div>
        <div className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-xl p-4 shadow-sm text-white">
          <div className="flex items-center gap-2 mb-2">
            <TrendingUp size={16} />
            <p className="text-xs opacity-90">Account Balance</p>
          </div>
          <p className="text-lg md:text-xl font-bold">{formatCurrency(totalAccountBalance)}</p>
        </div>
      </div>

      {/* Branch Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
        {branchData.map((data) => {
          const { branch, capital, stockValue, totalSales, totalExpenses, cashAdjustment, cashInHand, cashCreditsOut, openingBalance, currentBalance, initialCapital, additionalCapital } = data;

          return (
            <div key={branch.id} className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <h3 className="font-semibold text-slate-800 dark:text-white">{branch.name}</h3>
                {isAdmin && (
                  <span className="text-xs text-slate-500">
                    Last updated: {new Date(capital?.lastUpdated || new Date()).toLocaleDateString()}
                  </span>
                )}
              </div>
              
              {/* Capital Section */}
              <div className="p-4 border-b border-slate-100 dark:border-slate-700/50">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-medium text-slate-600 dark:text-slate-400">Capital</h4>
                  {isAdmin && (
                    <button
                      onClick={() => openCapitalModal(branch.id)}
                      className="p-1 text-slate-400 hover:text-emerald-500 rounded"
                    >
                      <Edit2 size={14} />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <p className="text-xs text-slate-500">Initial Capital</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-white">{formatCurrency(initialCapital)}</p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <p className="text-xs text-slate-500">Additional</p>
                    <p className="text-sm font-semibold text-blue-600">{formatCurrency(additionalCapital)}</p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <p className="text-xs text-slate-500">Stock Value</p>
                    <p className="text-sm font-semibold text-purple-600">{formatCurrency(stockValue)}</p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">Cash in Hand</p>
                      {isAdmin && (
                        <button
                          onClick={() => openCashModal(branch.id)}
                          className="p-1 text-slate-400 hover:text-emerald-500 rounded"
                          title="Edit cash at hand"
                        >
                          <Edit2 size={14} />
                        </button>
                      )}
                    </div>
                    <p className={`text-sm font-semibold ${cashInHand < 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                      {formatCurrency(cashInHand)}
                    </p>
                    {cashAdjustment !== 0 && (
                      <p className="text-[11px] text-slate-400 mt-1">Includes manual adjustment: {formatCurrency(cashAdjustment)}</p>
                    )}
                  </div>
                </div>
                {cashCreditsOut > 0 && (
                  <div className="mt-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                        Cash Credits Out (not yet repaid)
                      </span>
                      <span className="text-sm font-bold text-amber-700 dark:text-amber-400">
                        −{formatCurrency(cashCreditsOut)}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-600 dark:text-amber-500 mt-1">
                      Already deducted from Cash in Hand above
                    </p>
                  </div>
                )}
              </div>

              {/* Account Section */}
              <div className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-medium text-slate-600 dark:text-slate-400">Account Balance</h4>
                  {isAdmin && (
                    <button
                      onClick={() => openAccountModal(branch.id)}
                      className="p-1 text-slate-400 hover:text-emerald-500 rounded"
                    >
                      <Edit2 size={14} />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <p className="text-xs text-slate-500">Opening Balance</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-white">{formatCurrency(openingBalance)}</p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <p className="text-xs text-slate-500">Total Sales</p>
                    <p className="text-sm font-semibold text-emerald-600">{formatCurrency(totalSales)}</p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                    <p className="text-xs text-slate-500">Total Expenses</p>
                    <p className="text-sm font-semibold text-red-600">{formatCurrency(totalExpenses)}</p>
                  </div>
                  <div className="bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-700 dark:to-slate-600 rounded-lg p-3">
                    <p className="text-xs text-slate-500">Current Balance</p>
                    <p className="text-sm font-bold text-slate-800 dark:text-white">{formatCurrency(currentBalance)}</p>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Capital Modal */}
      {showCapitalModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  Edit Capital - {branches.find((b) => b.id === selectedBranch)?.name}
                </h3>
                <button onClick={() => setShowCapitalModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Initial Capital (UGX)</label>
                <input
                  type="number"
                  min="0"
                  value={capitalForm.initialCapital}
                  onChange={(e) => setCapitalForm({ ...capitalForm, initialCapital: Number(e.target.value) })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Additional Capital (UGX)</label>
                <input
                  type="number"
                  min="0"
                  value={capitalForm.additionalCapital}
                  onChange={(e) => setCapitalForm({ ...capitalForm, additionalCapital: Number(e.target.value) })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3">
                <p className="text-sm text-slate-500">Total Capital</p>
                <p className="text-xl font-bold text-slate-800 dark:text-white">
                  {formatCurrency(capitalForm.initialCapital + capitalForm.additionalCapital)}
                </p>
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowCapitalModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button onClick={handleCapitalSubmit} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Account Modal */}
      {showAccountModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  Edit Account - {branches.find((b) => b.id === selectedBranch)?.name}
                </h3>
                <button onClick={() => setShowAccountModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Opening Balance (UGX)</label>
                <input
                  type="number"
                  min="0"
                  value={accountForm.openingBalance}
                  onChange={(e) => setAccountForm({ ...accountForm, openingBalance: Number(e.target.value) })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                />
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowAccountModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button onClick={handleAccountSubmit} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cash At Hand Modal */}
      {showCashModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                  Edit Cash at Hand - {branches.find((b) => b.id === selectedBranch)?.name}
                </h3>
                <button onClick={() => setShowCashModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-4 md:p-6 space-y-4">
              <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">System cash (calculated)</span><span className="font-medium text-slate-800 dark:text-white">{formatCurrency(getSystemCashInHand(selectedBranch))}</span></div>
                <div className="flex justify-between mt-1"><span className="text-slate-500">Current adjustment</span><span className="font-medium text-slate-800 dark:text-white">{formatCurrency(getCashAdjustment(selectedBranch))}</span></div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Actual Cash at Hand (UGX)</label>
                <input
                  type="number"
                  value={cashForm.actualCash}
                  onChange={(e) => setCashForm({ ...cashForm, actualCash: Number(e.target.value) })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                />
                <p className="text-xs text-slate-500 mt-1">Set the real cash counted in the till. The difference is saved as an admin adjustment (audit logged).</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Note (optional)</label>
                <input
                  type="text"
                  value={cashForm.note}
                  onChange={(e) => setCashForm({ ...cashForm, note: e.target.value })}
                  placeholder="Reason for adjustment"
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                />
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button onClick={() => setShowCashModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button onClick={handleCashSubmit} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

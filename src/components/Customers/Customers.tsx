import React, { useState, useMemo } from 'react';
import { Plus, Edit2, Users, X, Save, Mail, Power, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency } from '../../data/seedData';
import { Customer } from '../../types';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { FormError } from '../ui/FormError';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { can } from '../../utils/permissions';

export const Customers: React.FC = () => {
  const { customers, sales, creditSales, currentUser, addCustomer, updateCustomer, activateCustomer, deactivateCustomer, deleteCustomer } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [view, setView] = useState<ViewMode>('grid');
  const [error, setError] = useState('');
  const [confirmAction, setConfirmAction] = useState<{ type: 'deactivate' | 'activate' | 'delete'; customer: Customer } | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
  });

  const canManageCustomer = can(currentUser, 'customers.manage');
  const canDeleteCustomer = can(currentUser, 'customers.delete');

  // Dynamically calculate each customer's credit balance and total purchases
  // from actual sales and credit records (not from stored fields)
  const customerStats = useMemo(() => {
    const stats: Record<string, { totalPurchases: number; creditBalance: number }> = {};
    customers.forEach((c) => {
      // Sum all non-returned sales for this customer
      const customerSales = sales.filter((s) => s.customerId === c.id && !s.isReturned);
      const totalPurchases = customerSales.reduce((sum, s) => sum + s.totalAmount, 0);
      
      // Sum outstanding credit balances from credit sales
      const customerCredits = creditSales.filter((cs) => cs.customerId === c.id);
      const creditBalance = customerCredits.reduce((sum, cs) => sum + cs.balance, 0);
      
      stats[c.id] = { totalPurchases, creditBalance };
    });
    return stats;
  }, [customers, sales, creditSales]);

  const filteredCustomers = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return customers;
    return customers.filter((c) =>
      c.name.toLowerCase().includes(term) ||
      c.phone.toLowerCase().includes(term) ||
      (c.email || '').toLowerCase().includes(term)
    );
  }, [customers, searchTerm]);

  const confirmDialog = useMemo(() => {
    if (!confirmAction) return null;
    const { type, customer } = confirmAction;
    const stats = customerStats[customer.id] || { totalPurchases: 0, creditBalance: 0 };
    const saleCount = sales.filter((s) => s.customerId === customer.id && !s.isReturned).length;
    if (type === 'activate') {
      return {
        title: 'Activate customer',
        message: `Activate "${customer.name}" again? They will become available for new sales and appear in lists.`,
        confirmLabel: 'Activate',
        tone: 'primary' as const,
        onConfirm: () => { activateCustomer(customer.id); setConfirmAction(null); },
      };
    }
    if (type === 'deactivate') {
      return {
        title: 'Deactivate customer',
        message: `Deactivate "${customer.name}"? They will be hidden from new sales and lists, but their purchase and credit history is kept intact.`,
        confirmLabel: 'Deactivate',
        tone: 'danger' as const,
        onConfirm: () => { deactivateCustomer(customer.id); setConfirmAction(null); },
      };
    }
    const historyNote = saleCount > 0 || stats.creditBalance > 0
      ? `This customer has ${saleCount} sale(s) totalling ${formatCurrency(stats.totalPurchases)} and a credit balance of ${formatCurrency(stats.creditBalance)}. `
      : '';
    return {
      title: 'Delete customer permanently?',
      message: `${historyNote}Deleting removes the record entirely - their past sales will show as walk-in customers and outstanding credit will be unsettled. Deactivating is safer than deleting.`,
      confirmLabel: 'Yes, delete',
      tone: 'danger' as const,
      onConfirm: () => { deleteCustomer(customer.id); setConfirmAction(null); },
    };
  }, [confirmAction, customerStats, sales, activateCustomer, deactivateCustomer, deleteCustomer]);

  const openModal = (customer?: Customer) => {
    setError('');
    if (customer) {
      setEditingCustomer(customer);
      setFormData({
        name: customer.name,
        phone: customer.phone,
        email: customer.email || '',
        address: customer.address || '',
      });
    } else {
      setEditingCustomer(null);
      setFormData({ name: '', phone: '', email: '', address: '' });
    }
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const name = formData.name.trim();
    const phone = formData.phone.trim();
    if (!name) {
      setError('Customer name is required.');
      return;
    }
    if (!phone) {
      setError('Phone number is required.');
      return;
    }

    const payload = {
      name,
      phone,
      email: formData.email.trim(),
      address: formData.address.trim(),
    };

    if (editingCustomer) {
      updateCustomer(editingCustomer.id, payload);
    } else {
      addCustomer({
        ...payload,
        id: `cust-${Date.now()}`,
        creditBalance: 0,
        totalPurchases: 0,
        isActive: true,
        createdAt: new Date().toISOString(),
      });
    }
    setShowModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Customers</h2>
          <p className="text-slate-500">{filteredCustomers.length} customers</p>
        </div>
        {canManageCustomer && (
          <button
            onClick={() => openModal()}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors self-start sm:self-auto"
          >
            <Plus size={18} />
            Add Customer
          </button>
        )}
      </div>

      {/* Search + View Toggle */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by name, phone, or email..."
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
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden sm:table-cell">Total Purchases</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Credit</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filteredCustomers.map((customer) => (
                  <tr key={customer.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 ${customer.isActive ? 'bg-purple-100 dark:bg-purple-900/30' : 'bg-slate-100 dark:bg-slate-700'} rounded-full flex items-center justify-center shrink-0`}>
                          <Users size={18} className={customer.isActive ? 'text-purple-600 dark:text-purple-400' : 'text-slate-400'} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800 dark:text-white truncate flex items-center gap-2">
                            {customer.name}
                            {!customer.isActive && (
                              <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                Inactive
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500">{customer.phone}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-slate-600 dark:text-slate-400 hidden sm:table-cell">
                      {formatCurrency(customerStats[customer.id]?.totalPurchases || 0)}
                    </td>
                    <td className="px-4 py-4">
                      <span className={`font-medium ${(customerStats[customer.id]?.creditBalance || 0) > 0 ? 'text-orange-500' : 'text-slate-800 dark:text-white'}`}>
                        {formatCurrency(customerStats[customer.id]?.creditBalance || 0)}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {canManageCustomer && (
                          <button
                            onClick={() => openModal(customer)}
                            title="Edit customer"
                            className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                          >
                            <Edit2 size={16} />
                          </button>
                        )}
                        {canManageCustomer && (
                          <>
                            <button
                              onClick={() => setConfirmAction({ type: customer.isActive ? 'deactivate' : 'activate', customer })}
                              title={customer.isActive ? 'Deactivate customer' : 'Activate customer'}
                              className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg"
                            >
                              <Power size={16} />
                            </button>
                            {canDeleteCustomer && (
                              <button
                                onClick={() => setConfirmAction({ type: 'delete', customer })}
                                title="Delete customer"
                                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              {filteredCustomers.length === 0 && (
                <tbody>
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                      {searchTerm ? 'No customers match your search.' : 'No customers yet. Add your first customer to get started.'}
                    </td>
                  </tr>
                </tbody>
              )}
            </table>
          </div>
        </div>
      )}

      {view === 'grid' && (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCustomers.map((customer) => (
          <div
            key={customer.id}
            className={`bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border dark:border-slate-700 hover:shadow-md transition-shadow ${
              customer.isActive ? 'border-slate-200' : 'border-slate-200 dark:border-slate-700 opacity-70'
            }`}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${customer.isActive ? 'bg-purple-100 dark:bg-purple-900/30' : 'bg-slate-100 dark:bg-slate-700'} rounded-full flex items-center justify-center`}>
                  <Users size={24} className={customer.isActive ? 'text-purple-600 dark:text-purple-400' : 'text-slate-400'} />
                </div>
                <div>
                  <h3 className="font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                    {customer.name}
                    {!customer.isActive && (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                        Inactive
                      </span>
                    )}
                  </h3>
                  <p className="text-sm text-slate-500">{customer.phone}</p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {canManageCustomer && (
                  <button
                    onClick={() => openModal(customer)}
                    title="Edit customer"
                    className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                  >
                    <Edit2 size={16} />
                  </button>
                )}
                {canManageCustomer && (
                  <>
                    <button
                      onClick={() => setConfirmAction({ type: customer.isActive ? 'deactivate' : 'activate', customer })}
                      title={customer.isActive ? 'Deactivate customer' : 'Activate customer'}
                      className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg"
                    >
                      <Power size={16} />
                    </button>
                    {canDeleteCustomer && (
                      <button
                        onClick={() => setConfirmAction({ type: 'delete', customer })}
                        title="Delete customer"
                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-slate-700">
              <div>
                <p className="text-xs text-slate-500">Total Purchases</p>
                <p className="font-semibold text-slate-800 dark:text-white">
                  {formatCurrency(customerStats[customer.id]?.totalPurchases || 0)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Credit Balance</p>
                <p className={`font-semibold ${(customerStats[customer.id]?.creditBalance || 0) > 0 ? 'text-orange-500' : 'text-slate-800 dark:text-white'}`}>
                  {formatCurrency(customerStats[customer.id]?.creditBalance || 0)}
                </p>
              </div>
            </div>
            
            {customer.email && (
              <div className="flex items-center gap-2 mt-3 text-sm text-slate-500">
                <Mail size={14} />
                <span className="truncate">{customer.email}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      )}

      {view === 'grid' && filteredCustomers.length === 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl p-10 text-center text-slate-500 border border-slate-200 dark:border-slate-700">
          {searchTerm ? 'No customers match your search.' : 'No customers yet. Add your first customer to get started.'}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                  {editingCustomer ? 'Edit Customer' : 'Add Customer'}
                </h3>
                <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Phone *
                </label>
                <input
                  type="tel"
                  required
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Address
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                />
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  {editingCustomer ? 'Update' : 'Add'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDialog && (
        <ConfirmDialog
          isOpen
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          tone={confirmDialog.tone}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  );
};

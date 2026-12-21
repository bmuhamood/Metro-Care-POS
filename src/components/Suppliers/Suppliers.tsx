import React, { useState, useMemo } from 'react';
import { canSeeCosts } from '../../services/api';
import { Plus, Edit2, Truck, X, Save, Phone, Mail, MapPin, Power, Trash2, Eye, Send, HelpCircle } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { Supplier, StockRequestItem } from '../../types';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { FormError } from '../ui/FormError';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { formatCurrency } from '../../data/seedData';
import { can } from '../../utils/permissions';

export const Suppliers: React.FC = () => {
  const { suppliers, products, branchStocks, branches, currentUser, addSupplier, updateSupplier, activateSupplier, deactivateSupplier, deleteSupplier, createStockRequest } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [view, setView] = useState<ViewMode>('grid');
  const [error, setError] = useState('');
  const [confirmAction, setConfirmAction] = useState<{ type: 'deactivate' | 'activate' | 'delete'; supplier: Supplier } | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
  });

  const isAdmin = currentUser?.role === 'admin';
  const canManageSupplier = can(currentUser, 'suppliers.manage');
  const canDeleteSupplier = can(currentUser, 'suppliers.delete');
  const userBranchId = currentUser?.branchId;

  // --- Supplier detail + resupply ---
  const [detail, setDetail] = useState<Supplier | null>(null);
  const [detailBranch, setDetailBranch] = useState<string>('');
  const [resupplyFor, setResupplyFor] = useState<Supplier | null>(null);
  const [resupplyBranch, setResupplyBranch] = useState<string>('');
  const [resupplyItems, setResupplyItems] = useState<StockRequestItem[]>([]);
  const [notes, setNotes] = useState('');
  const [resupplyError, setResupplyError] = useState('');

  const stockFor = (productId: string, branchId: string | null) => {
    if (branchId) {
      const bs = branchStocks.find((x) => x.productId === productId && x.branchId === branchId);
      return bs?.quantity || 0;
    }
    return branchStocks.filter((x) => x.productId === productId).reduce((s, x) => s + x.quantity, 0);
  };

  const stockBadge = (product: { id: string; minimumStock: number }) => {
    const qty = stockFor(product.id, detailBranch || null);
    if (qty <= 0) {
      return { label: 'Out of stock', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' };
    }
    if (qty <= product.minimumStock) {
      return { label: `Low: ${qty}`, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' };
    }
    return { label: `In stock: ${qty}`, cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' };
  };

  const supplierProducts = (supplier: Supplier) =>
    products.filter((p) => p.supplierId === supplier.id && p.isActive);

  const openDetail = (supplier: Supplier) => {
    setDetailBranch(isAdmin ? '' : (userBranchId || ''));
    setDetail(supplier);
  };

  const openResupply = (supplier: Supplier) => {
    setResupplyFor(supplier);
    setResupplyBranch(userBranchId || branches[0]?.id || '');
    setResupplyItems(
      products
        .filter((p) => p.supplierId === supplier.id && p.isActive)
        .map((p) => ({ productId: p.id, requestedQuantity: 1, unitCost: p.buyingPrice, totalCost: p.buyingPrice }))
    );
    setNotes('');
    setResupplyError('');
  };

  const updateResupplyItem = (index: number, field: keyof StockRequestItem, value: any) => {
    setResupplyItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const next = { ...item, [field]: value };
        next.totalCost = next.unitCost * (next.requestedQuantity || 0);
        return next;
      })
    );
  };

  const resupplyTotal = resupplyItems.reduce((sum, item) => sum + item.totalCost, 0);

  const submitResupply = (e: React.FormEvent) => {
    e.preventDefault();
    setResupplyError('');
    if (!resupplyFor || !resupplyBranch) {
      setResupplyError('Select a destination branch for the resupply.');
      return;
    }
    const validItems = resupplyItems.filter((i) => i.productId && i.requestedQuantity > 0);
    if (validItems.length === 0) {
      setResupplyError('Enter a quantity greater than zero for at least one product.');
      return;
    }
    createStockRequest({
      id: `sr-${Date.now()}`,
      requestNumber: `REQ-${String(suppliers.length + 1).padStart(5, '0')}`,
      branchId: resupplyBranch,
      requestedBy: currentUser?.id || '',
      items: validItems,
      totalCost: validItems.reduce((sum, it) => sum + it.totalCost, 0),
      status: 'pending',
      notes: notes.trim() || `Resupply request from ${resupplyFor.name}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setResupplyFor(null);
  };

  const filteredSuppliers = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return suppliers;
    return suppliers.filter((s) =>
      s.name.toLowerCase().includes(term) ||
      s.contactPerson.toLowerCase().includes(term) ||
      s.phone.toLowerCase().includes(term) ||
      (s.email || '').toLowerCase().includes(term)
    );
  }, [suppliers, searchTerm]);

  const confirmDialog = useMemo(() => {
    if (!confirmAction) return null;
    const { type, supplier } = confirmAction;
    if (type === 'activate') {
      return {
        title: 'Activate supplier',
        message: `Activate "${supplier.name}" again? They will be available for new products and appear in lists.`,
        confirmLabel: 'Activate',
        tone: 'primary' as const,
        onConfirm: () => { activateSupplier(supplier.id); setConfirmAction(null); },
      };
    }
    if (type === 'deactivate') {
      return {
        title: 'Deactivate supplier',
        message: `Deactivate "${supplier.name}"? They will be hidden from new selections, but their history and linked products stay intact.`,
        confirmLabel: 'Deactivate',
        tone: 'danger' as const,
        onConfirm: () => { deactivateSupplier(supplier.id); setConfirmAction(null); },
      };
    }
    const linkedCount = products.filter((p) => p.supplierId === supplier.id).length;
    const linkNote = linkedCount > 0
      ? `${linkedCount} product(s) are linked to this supplier. Deleting it leaves those products without a supplier ("Unknown"). `
      : '';
    return {
      title: 'Delete supplier permanently?',
      message: `${linkNote}Deleting removes the supplier record entirely. Deactivating is safer than deleting.`,
      confirmLabel: 'Yes, delete',
      tone: 'danger' as const,
      onConfirm: () => { deleteSupplier(supplier.id); setConfirmAction(null); },
    };
  }, [confirmAction, products, activateSupplier, deactivateSupplier, deleteSupplier]);

  const openModal = (supplier?: Supplier) => {
    setError('');
    if (supplier) {
      setEditingSupplier(supplier);
      setFormData({
        name: supplier.name,
        contactPerson: supplier.contactPerson,
        phone: supplier.phone,
        email: supplier.email,
        address: supplier.address,
      });
    } else {
      setEditingSupplier(null);
      setFormData({ name: '', contactPerson: '', phone: '', email: '', address: '' });
    }
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const name = formData.name.trim();
    if (!name) {
      setError('Supplier name is required.');
      return;
    }

    const payload = {
      name,
      contactPerson: formData.contactPerson.trim(),
      phone: formData.phone.trim(),
      email: formData.email.trim(),
      address: formData.address.trim(),
    };

    if (editingSupplier) {
      updateSupplier(editingSupplier.id, payload);
    } else {
      addSupplier({
        ...payload,
        id: `sup-${Date.now()}`,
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
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Suppliers</h2>
          <p className="text-slate-500">{filteredSuppliers.length} suppliers</p>
        </div>
        {canManageSupplier && (
          <button
            onClick={() => openModal()}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors self-start sm:self-auto"
          >
            <Plus size={18} />
            Add Supplier
          </button>
        )}
      </div>

      {/* Search + View Toggle */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by name, contact, phone, or email..."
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
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Supplier</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden sm:table-cell">Phone</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden md:table-cell">Email</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden lg:table-cell">Address</th>
                  {canManageSupplier && (
                    <th className="px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filteredSuppliers.map((supplier) => (
                  <tr key={supplier.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 ${supplier.isActive ? 'bg-blue-100 dark:bg-blue-900/30' : 'bg-slate-100 dark:bg-slate-700'} rounded-lg flex items-center justify-center shrink-0`}>
                          <Truck size={18} className={supplier.isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'} />
                        </div>
                        <div className="min-w-0">
                          <p
                            onClick={() => openDetail(supplier)}
                            title="View products & stock"
                            className="font-medium text-slate-800 dark:text-white truncate flex items-center gap-2 cursor-pointer hover:text-blue-500"
                          >
                            {supplier.name}
                            {!supplier.isActive && (
                              <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                Inactive
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500">{supplier.contactPerson}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-slate-600 dark:text-slate-400 hidden sm:table-cell">{supplier.phone}</td>
                    <td className="px-4 py-4 text-slate-600 dark:text-slate-400 hidden md:table-cell">{supplier.email}</td>
                    <td className="px-4 py-4 text-slate-600 dark:text-slate-400 hidden lg:table-cell max-w-xs truncate">{supplier.address}</td>
                    {canManageSupplier && (
                      <td className="px-4 py-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openDetail(supplier)}
                            title="View products & stock"
                            className="p-1.5 text-slate-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg"
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            onClick={() => openModal(supplier)}
                            title="Edit supplier"
                            className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            onClick={() => setConfirmAction({ type: supplier.isActive ? 'deactivate' : 'activate', supplier })}
                            title={supplier.isActive ? 'Deactivate supplier' : 'Activate supplier'}
                            className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg"
                          >
                            <Power size={16} />
                          </button>
                          {canDeleteSupplier && (
                            <button
                              onClick={() => setConfirmAction({ type: 'delete', supplier })}
                              title="Delete supplier"
                              className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              {filteredSuppliers.length === 0 && (
                <tbody>
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                      {searchTerm ? 'No suppliers match your search.' : 'No suppliers yet. Add your first supplier to get started.'}
                    </td>
                  </tr>
                </tbody>
              )}
            </table>
          </div>
        </div>
      )}

      {view === 'grid' && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredSuppliers.map((supplier) => (
          <div
            key={supplier.id}
            className={`bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border dark:border-slate-700 hover:shadow-md transition-shadow ${
              supplier.isActive ? 'border-slate-200' : 'border-slate-200 opacity-70'
            }`}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${supplier.isActive ? 'bg-blue-100 dark:bg-blue-900/30' : 'bg-slate-100 dark:bg-slate-700'} rounded-lg flex items-center justify-center`}>
                  <Truck size={24} className={supplier.isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'} />
                </div>
                <div>
                  <h3 className="font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                    {supplier.name}
                    {!supplier.isActive && (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                        Inactive
                      </span>
                    )}
                  </h3>
                  <p className="text-sm text-slate-500">Contact: {supplier.contactPerson}</p>
                </div>
              </div>
              {canManageSupplier && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openModal(supplier)}
                    title="Edit supplier"
                    className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                  >
                    <Edit2 size={16} />
                  </button>
                  <button
                    onClick={() => setConfirmAction({ type: supplier.isActive ? 'deactivate' : 'activate', supplier })}
                    title={supplier.isActive ? 'Deactivate supplier' : 'Activate supplier'}
                    className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg"
                  >
                    <Power size={16} />
                  </button>
                  {canDeleteSupplier && (
                    <button
                      onClick={() => setConfirmAction({ type: 'delete', supplier })}
                      title="Delete supplier"
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <Phone size={14} />
                <span>{supplier.phone}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-500">
                <Mail size={14} />
                <span>{supplier.email}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-500">
                <MapPin size={14} />
                <span>{supplier.address}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-700">
              <button
                onClick={() => openDetail(supplier)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 rounded-lg text-xs font-medium transition-colors"
              >
                <Eye size={14} />
                Products &amp; Stock
              </button>
              {canManageSupplier && (
                <button
                  onClick={() => openResupply(supplier)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded-lg text-xs font-medium transition-colors"
                >
                  <Send size={14} />
                  Request Resupply
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      )}

      {view === 'grid' && filteredSuppliers.length === 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl p-10 text-center text-slate-500 border border-slate-200 dark:border-slate-700">
          {searchTerm ? 'No suppliers match your search.' : 'No suppliers yet. Add your first supplier to get started.'}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                  {editingSupplier ? 'Edit Supplier' : 'Add Supplier'}
                </h3>
                <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {[
                { label: 'Company Name', key: 'name', type: 'text' },
                { label: 'Contact Person', key: 'contactPerson', type: 'text' },
                { label: 'Phone', key: 'phone', type: 'tel' },
                { label: 'Email', key: 'email', type: 'email' },
                { label: 'Address', key: 'address', type: 'text' },
              ].map((field) => (
                <div key={field.key}>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {field.label} *
                  </label>
                  <input
                    type={field.type}
                    required
                    value={(formData as any)[field.key]}
                    onChange={(e) => setFormData({ ...formData, [field.key]: e.target.value })}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
              ))}
<FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2">
                  <Save size={18} />
                  {editingSupplier ? 'Update' : 'Add'} Supplier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Detail Modal — products + stock status */}
      {detail && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
                    <Truck size={22} className="text-blue-600 dark:text-blue-400" />
                  </div>
                  <div>
                    <h3 className="text-xl font-semibold text-slate-800 dark:text-white">{detail.name}</h3>
                    <p className="text-sm text-slate-500">Contact: {detail.contactPerson}</p>
                  </div>
                </div>
                <button onClick={() => setDetail(null)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5 text-sm">
                <div className="bg-slate-50 dark:bg-slate-700/30 rounded-lg p-3">
                  <p className="text-xs text-slate-500">Phone</p>
                  <p className="font-medium text-slate-800 dark:text-white">{detail.phone || '-'}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-700/30 rounded-lg p-3">
                  <p className="text-xs text-slate-500">Email</p>
                  <p className="font-medium text-slate-800 dark:text-white truncate">{detail.email || '-'}</p>
                </div>
                <div className="bg-slate-50 dark:bg-slate-700/30 rounded-lg p-3">
                  <p className="text-xs text-slate-500">Address</p>
                  <p className="font-medium text-slate-800 dark:text-white truncate">{detail.address || '-'}</p>
                </div>
              </div>

              {isAdmin && (
                <div className="flex items-center gap-3 mb-4">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-300">View stock for:</span>
                  <select
                    value={detailBranch}
                    onChange={(e) => setDetailBranch(e.target.value)}
                    className="px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm font-medium"
                  >
                    <option value="">All branches (total)</option>
                    {branches.filter((b) => b.isActive).map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <h4 className="font-medium text-slate-800 dark:text-white mb-3">
                {supplierProducts(detail).length} product{supplierProducts(detail).length === 1 ? '' : 's'} supplied
              </h4>

              {supplierProducts(detail).length === 0 ? (
                <div className="bg-slate-50 dark:bg-slate-700/30 rounded-xl p-8 text-center text-slate-500">
                  No products are currently linked to this supplier.
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-700/50">
                      <tr>
                        <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase">Product</th>
                        <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase hidden sm:table-cell">SKU</th>
                        {canSeeCosts() && <th className="px-4 py-2.5 text-left text-xs font-medium text-slate-500 uppercase">Buying Price</th>}
                        <th className="px-4 py-2.5 text-right text-xs font-medium text-slate-500 uppercase">Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                      {supplierProducts(detail).map((p) => {
                        const badge = stockBadge(p);
                        return (
                          <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                            <td className="px-4 py-3 font-medium text-slate-800 dark:text-white">{p.name}</td>
                            <td className="px-4 py-3 text-slate-500 hidden sm:table-cell">{p.sku}</td>
                            {canSeeCosts() && <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{formatCurrency(p.buyingPrice)}</td>}
                            <td className="px-4 py-3 text-right">
                              <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}

              {canManageSupplier && (
                <div className="mt-5 flex justify-end">
                  <button
                    onClick={() => {
                      const s = detail;
                      setDetail(null);
                      openResupply(s);
                    }}
                    className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-sm font-semibold transition-colors"
                  >
                    <Send size={16} />
                    Request Resupply
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Resupply Request Modal (admin only) */}
      {resupplyFor && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-4 md:p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg md:text-xl font-semibold text-slate-800 dark:text-white">
                    Resupply from {resupplyFor.name}
                  </h3>
                  <p className="text-sm text-slate-500">Creates a stock request for HQ approval</p>
                </div>
                <button onClick={() => setResupplyFor(null)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={submitResupply} className="p-4 md:p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Destination branch *
                </label>
                <select
                  value={resupplyBranch}
                  onChange={(e) => setResupplyBranch(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg"
                >
                  {branches.filter((b) => b.isActive).map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Products
                </label>
                <div className="space-y-2">
                  {resupplyItems.map((item, index) => {
                    const product = products.find((p) => p.id === item.productId);
                    const currentStock = stockFor(item.productId, resupplyBranch);
                    return (
                      <div key={item.productId} className="flex items-center gap-3 bg-slate-50 dark:bg-slate-700/30 rounded-lg p-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-slate-800 dark:text-white truncate">{product?.name}</p>
                          <p className="text-xs text-slate-500">
                            @ {formatCurrency(item.unitCost)} · stock now: {currentStock}
                          </p>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="0.0001"
                          value={item.requestedQuantity}
                          onChange={(e) => updateResupplyItem(index, 'requestedQuantity', parseFloat(e.target.value) || 0)}
                          className="w-24 px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-sm text-center font-medium"
                          placeholder="Qty"
                        />
                        <span className="text-sm font-semibold text-slate-800 dark:text-white w-24 text-right">
                          {formatCurrency(item.totalCost)}
                        </span>
                      </div>
                    );
                  })}
                  {resupplyItems.length === 0 && (
                    <div className="bg-slate-50 dark:bg-slate-700/30 rounded-lg p-6 text-center text-sm text-slate-500">
                      This supplier has no active products to request.
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Notes</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Optional — e.g. urgent restock after weekend sales"
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg resize-none"
                />
              </div>

              <div className="bg-slate-50 dark:bg-slate-700/50 rounded-lg p-4 flex justify-between items-center">
                <span className="font-medium text-slate-700 dark:text-slate-300">Total Estimated Cost:</span>
                <span className="text-xl font-bold text-slate-800 dark:text-white">{formatCurrency(resupplyTotal)}</span>
              </div>

              <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3">
                <p className="text-sm text-blue-600 dark:text-blue-400">
                  <HelpCircle size={14} className="inline mr-1" />
                  This request goes to HQ for approval before stock is added to the branch.
                </p>
              </div>

              <FormError message={resupplyError} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setResupplyFor(null)} className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2"
                >
                  <Send size={18} />
                  Submit Resupply Request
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

import React, { useState, useMemo } from 'react';
import { Plus, Edit2, FolderTree, ArrowLeft, X, Save, Power, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { Category } from '../../types';
import { formatCurrency } from '../../data/seedData';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { ProductThumb } from '../ui/ProductThumb';
import { FormError } from '../ui/FormError';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { can } from '../../utils/permissions';

export const Categories: React.FC = () => {
  const { categories, products, branchStocks, currentUser, addCategory, updateCategory, activateCategory, deactivateCategory, deleteCategory } = useStore();
  const [showModal, setShowModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [view, setView] = useState<ViewMode>('grid');
  const [formData, setFormData] = useState({ name: '', description: '' });
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [error, setError] = useState('');
  const [confirmAction, setConfirmAction] = useState<{ type: 'deactivate' | 'activate' | 'delete'; category: Category } | null>(null);

  const canManageCategory = can(currentUser, 'categories.manage');

  const getProductCount = (categoryId: string) => {
    return products.filter((p) => p.categoryId === categoryId).length;
  };

  const getStockForBranch = (productId: string) => {
    if (currentUser?.branchId) {
      const stock = branchStocks.find(
        (bs) => bs.productId === productId && bs.branchId === currentUser.branchId
      );
      return stock?.quantity || 0;
    }
    return branchStocks
      .filter((bs) => bs.productId === productId)
      .reduce((sum, bs) => sum + bs.quantity, 0);
  };

  const openCategory = (category: Category) => {
    setSelectedCategory(category);
    setProductSearch('');
  };

  const categoryProducts = useMemo(() => {
    if (!selectedCategory) return [];
    const term = productSearch.toLowerCase().trim();
    return products.filter(
      (p) =>
        p.categoryId === selectedCategory.id &&
        (!term ||
          p.name.toLowerCase().includes(term) ||
          p.sku.toLowerCase().includes(term) ||
          p.barcode.includes(term))
    );
  }, [products, selectedCategory, productSearch]);

  const filteredCategories = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return categories;
    return categories.filter((c) =>
      c.name.toLowerCase().includes(term) ||
      (c.description || '').toLowerCase().includes(term)
    );
  }, [categories, searchTerm]);

  const confirmDialog = useMemo(() => {
    if (!confirmAction) return null;
    const { type, category } = confirmAction;
    const linkedCount = getProductCount(category.id);
    if (type === 'activate') {
      return {
        title: 'Activate category',
        message: `Activate "${category.name}"? It will become selectable for products again.`,
        confirmLabel: 'Activate',
        tone: 'primary' as const,
        onConfirm: () => { activateCategory(category.id); setConfirmAction(null); },
      };
    }
    if (type === 'deactivate') {
      const linkNote = linkedCount > 0
        ? `${linkedCount} product(s) are currently in this category. Deactivating only hides the category; those products are untouched and keep their category. `
        : '';
      return {
        title: 'Deactivate category',
        message: `${linkNote}Deactivate "${category.name}"? Products in it are NOT deleted and remain available.`,
        confirmLabel: 'Deactivate',
        tone: 'danger' as const,
        onConfirm: () => { deactivateCategory(category.id); setConfirmAction(null); },
      };
    }
    const linkNote = linkedCount > 0
      ? `${linkedCount} product(s) are linked to this category. Deleting it will remove the category from those products (they will show "No category"). `
      : '';
    return {
      title: 'Delete category permanently?',
      message: `${linkNote}This action is critical: the products themselves are NOT deleted, but they lose this category. If you are unsure, deactivate instead.`,
      confirmLabel: 'Yes, delete',
      tone: 'danger' as const,
      onConfirm: () => { deleteCategory(category.id); setConfirmAction(null); },
    };
  }, [confirmAction, getProductCount, activateCategory, deactivateCategory, deleteCategory]);

  const openModal = (category?: Category) => {
    setError('');
    if (category) {
      setEditingCategory(category);
      setFormData({ name: category.name, description: category.description });
    } else {
      setEditingCategory(null);
      setFormData({ name: '', description: '' });
    }
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const name = formData.name.trim();
    if (!name) {
      setError('Category name is required.');
      return;
    }
    const duplicate = categories.some(
      (c) => c.id !== editingCategory?.id && c.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      setError(`A category named "${name}" already exists.`);
      return;
    }

    const payload = { name, description: formData.description.trim() };
    if (editingCategory) {
      updateCategory(editingCategory.id, payload);
    } else {
      addCategory({
        ...payload,
        id: `cat-${Date.now()}`,
        isActive: true,
      });
    }
    setShowModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">Categories</h2>
          <p className="text-slate-500">{filteredCategories.length} categories</p>
        </div>
        {canManageCategory && (
          <button
            onClick={() => openModal()}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors self-start sm:self-auto"
          >
            <Plus size={18} />
            Add Category
          </button>
        )}
      </div>

      {/* Search + View Toggle */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search categories..."
          />
          <ViewToggle view={view} onChange={setView} className="self-start sm:self-auto" />
        </div>
      </div>

      {selectedCategory && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              <button
                onClick={() => setSelectedCategory(null)}
                className="flex items-center gap-2 px-3 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-sm font-medium rounded-lg transition-colors self-start"
              >
                <ArrowLeft size={16} />
                All Categories
              </button>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-900/30 rounded-lg flex items-center justify-center shrink-0">
                  <FolderTree size={24} className="text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-800 dark:text-white">
                    {selectedCategory.name}
                  </h2>
                  <p className="text-sm text-slate-500">
                    {selectedCategory.description || `${categoryProducts.length} products`}
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-3">
              <SearchBox
                value={productSearch}
                onChange={setProductSearch}
                placeholder="Search products in this category..."
              />
            </div>
          </div>

          {categoryProducts.length === 0 ? (
            <div className="bg-white dark:bg-slate-800 rounded-xl p-8 text-center text-slate-500 border border-slate-200 dark:border-slate-700">
              {productSearch ? 'No products match your search.' : 'No products in this category yet.'}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
              {categoryProducts.map((product) => {
                const stock = getStockForBranch(product.id);
                const stockStatus =
                  stock === 0
                    ? 'out'
                    : stock <= product.minimumStock
                    ? 'low'
                    : 'ok';
                return (
                  <div
                    key={product.id}
                    className="bg-white dark:bg-slate-800 rounded-xl p-3 md:p-4 shadow-sm border border-slate-200 dark:border-slate-700 hover:shadow-md transition-shadow"
                  >
                    <ProductThumb
                      src={product.imageUrl}
                      alt={product.name}
                      className="w-full aspect-square rounded-lg"
                      iconClassName="w-8 h-8"
                    />
                    <p className="mt-3 font-medium text-sm text-slate-800 dark:text-white truncate">
                      {product.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">{product.sku}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-sm">
                        {formatCurrency(product.sellingPrice)}
                      </span>
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium shrink-0 ${
                          stockStatus === 'out'
                            ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                            : stockStatus === 'low'
                            ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                            : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                        }`}
                      >
                        {stock} in stock
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {view === 'list' && !selectedCategory && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-700/50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Category</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase hidden sm:table-cell">Description</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase">Products</th>
                {canManageCategory && (
                  <th className="px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {filteredCategories.map((category) => (
                <tr
                  key={category.id}
                  onClick={() => openCategory(category)}
                  className="hover:bg-slate-50 dark:hover:bg-slate-700/30 cursor-pointer"
                >
                  <td className="px-4 py-4">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 ${category.isActive ? 'bg-emerald-100 dark:bg-emerald-900/30' : 'bg-slate-100 dark:bg-slate-700'} rounded-lg flex items-center justify-center shrink-0`}>
                        <FolderTree size={18} className={category.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'} />
                      </div>
                      <span className="font-medium text-slate-800 dark:text-white flex items-center gap-2">
                        {category.name}
                        {!category.isActive && (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                            Inactive
                          </span>
                        )}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-4 text-slate-600 dark:text-slate-400 hidden sm:table-cell max-w-xs truncate">
                    {category.description || '-'}
                  </td>
                  <td className="px-4 py-4 text-slate-600 dark:text-slate-400">{getProductCount(category.id)}</td>
                  {canManageCategory && (
                    <td className="px-4 py-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={(e) => { e.stopPropagation(); openModal(category); }}
                          title="Edit category"
                          className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); setConfirmAction({ type: category.isActive ? 'deactivate' : 'activate', category }); }}
                          title={category.isActive ? 'Deactivate category' : 'Activate category'}
                          className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg"
                        >
                          <Power size={16} />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); setConfirmAction({ type: 'delete', category }); }}
                          title="Delete category"
                          className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            {filteredCategories.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                    {searchTerm ? 'No categories match your search.' : 'No categories yet. Add your first category to get started.'}
                  </td>
                </tr>
              </tbody>
            )}
          </table>
          </div>
        </div>
      )}

      {view === 'grid' && !selectedCategory && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCategories.map((category) => (
          <div
            key={category.id}
            onClick={() => openCategory(category)}
            className="bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700 hover:shadow-md transition-shadow cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${category.isActive ? 'bg-emerald-100 dark:bg-emerald-900/30' : 'bg-slate-100 dark:bg-slate-700'} rounded-lg flex items-center justify-center`}>
                  <FolderTree size={24} className={category.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'} />
                </div>
                <div>
                  <h3 className="font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                    {category.name}
                    {!category.isActive && (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                        Inactive
                      </span>
                    )}
                  </h3>
                  <p className="text-sm text-slate-500">{getProductCount(category.id)} products</p>
                </div>
              </div>
              {canManageCategory && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={(e) => { e.stopPropagation(); openModal(category); }}
                    title="Edit category"
                    className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg"
                  >
                    <Edit2 size={16} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); setConfirmAction({ type: category.isActive ? 'deactivate' : 'activate', category }); }}
                    title={category.isActive ? 'Deactivate category' : 'Activate category'}
                    className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg"
                  >
                    <Power size={16} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); setConfirmAction({ type: 'delete', category }); }}
                    title="Delete category"
                    className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </div>
            {category.description && (
              <p className="mt-3 text-sm text-slate-500">{category.description}</p>
            )}
          </div>
        ))}
      </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 overflow-y-auto flex items-start justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md my-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                  {editingCategory ? 'Edit Category' : 'Add Category'}
                </h3>
                <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Name *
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
                  Description
                </label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  rows={3}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none resize-none"
                />
              </div>
              <FormError message={error} />
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2"
                >
                  <Save size={18} />
                  {editingCategory ? 'Update' : 'Add'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {view === 'grid' && !selectedCategory && filteredCategories.length === 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl p-10 text-center text-slate-500 border border-slate-200 dark:border-slate-700">
          {searchTerm ? 'No categories match your search.' : 'No categories yet. Add your first category to get started.'}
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

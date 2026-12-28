import React, { useState, useMemo, lazy, Suspense } from 'react';
import {
  Plus,
  Edit2,
  EyeOff,
  X,
  Save,
  Upload,
  Image as ImageIcon,
  Package as PackageIcon,
  CheckCircle2,
  Trash2,
  Camera,
  Printer,
  FileSpreadsheet,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, snapQty } from '../../data/seedData';
import { Product, ProductSellingUnit, ProductPurchaseUnit } from '../../types';
import { UnitsEditor } from './UnitsEditor';
import { generateInternalCode } from '../../utils/barcode';
import { printBarcodeLabels } from '../../utils/printBarcodeLabels';
import { api, uploadProductImage, deleteCloudinaryImage, canSeeCosts } from '../../services/api';
import { generateUniqueSku } from '../../utils/sku';
import { lookupProductName } from '../../utils/barcodeLookup';
import { notifySuccess, reportError } from '../../utils/errorBus';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { ProductThumb } from '../ui/ProductThumb';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ProductDetails } from './ProductDetails';
import { ProductBulkImport } from './ProductBulkImport';
import { ProductCameraCapture } from './ProductCameraCapture';
import { can } from '../../utils/permissions';

interface QuickScanRow {
  id: string;
  barcode: string;
  sku: string;
  name: string;
  buyingPrice: string;
  sellingPrice: string;
  stockQty: string;
  categoryId: string;
}

const BarcodeScannerModal = lazy(() => import('../POS/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal })));

export const Products: React.FC = () => {
  const {
    products,
    categories,
    suppliers,
    branches,
    branchStocks,
    currentUser,
    addProduct,
    updateProduct,
    deactivateProduct,
    activateProduct,
    deleteProduct,
    saveBranchPrices,
    settings,
  } = useStore();

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [view, setView] = useState<ViewMode>('list');
  const [showModal, setShowModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);
  const [confirmActivateId, setConfirmActivateId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);
  const [showQuickScan, setShowQuickScan] = useState(false);
  const [showQuickTable, setShowQuickTable] = useState(false);
  const [quickRows, setQuickRows] = useState<QuickScanRow[]>([]);
  const [quickFound, setQuickFound] = useState<Product | null>(null);
  const [quickSaving, setQuickSaving] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [branchPrices, setBranchPrices] = useState<Record<string, { selling: string; buying: string }>>({});

  const knownIdentifiers = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const canon = (p.barcode || p.sku || '').trim();
      if (!canon) continue;
      for (const raw of [p.barcode, p.sku]) {
        const key = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (key.length >= 5 && !map.has(key)) map.set(key, canon);
      }
    }
    return map;
  }, [products]);

  const canManage = can(currentUser, 'products.manage');
  const showCosts = canSeeCosts();
  const canDeleteProducts = can(currentUser, 'products.delete');

  // Form state
  const [formData, setFormData] = useState({
    name: '',
    sku: '',
    barcode: '',
    categoryId: '',
    supplierId: '',
    description: '',
    buyingPrice: 0,
    sellingPrice: 0,
    vatPercent: 0,
    minimumStock: 0,
    expiryDate: '',
    imageUrl: '',
    initialStock: 0,
    initialBranchId: '',
    baseUnit: 'piece',
    sellingUnits: [] as ProductSellingUnit[],
    purchaseUnits: [] as ProductPurchaseUnit[],
  });

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const matchesSearch =
        product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        product.sku.toLowerCase().includes(searchTerm.toLowerCase()) ||
        product.barcode.includes(searchTerm);
      const matchesCategory =
        categoryFilter === 'all' || product.categoryId === categoryFilter;
      const matchesSupplier =
        supplierFilter === 'all' || product.supplierId === supplierFilter;
      return matchesSearch && matchesCategory && matchesSupplier;
    });
  }, [products, searchTerm, categoryFilter, supplierFilter]);

  const getPriceForBranch = (product: Product) => {
    const branchId = currentUser?.branchId || '';
    if (branchId) {
      const bs = branchStocks.find((s) => s.productId === product.id && s.branchId === branchId);
      if (bs?.sellingPrice != null) return bs.sellingPrice;
    }
    return product.sellingPrice;
  };
  const getCostForBranch = (product: Product) => {
    const branchId = currentUser?.branchId || '';
    if (branchId) {
      const bs = branchStocks.find((s) => s.productId === product.id && s.branchId === branchId);
      if (bs?.buyingPrice != null) return bs.buyingPrice;
    }
    return product.buyingPrice;
  };
  // Profit per unit = selling price - buying price. Only ever shown to roles with costs.view.
  const getProfitForBranch = (product: Product) => {
    const price = getPriceForBranch(product);
    const cost = getCostForBranch(product);
    const profit = price - cost;
    const margin = price > 0 ? (profit / price) * 100 : 0;
    return { profit, margin };
  };
  const getStockForBranch = (productId: string) => {
    if (currentUser?.branchId) {
      const stock = branchStocks.find(
        (bs) => bs.productId === productId && bs.branchId === currentUser.branchId
      );
      return stock?.quantity || 0;
    }
    // Admin sees total stock
    return branchStocks
      .filter((bs) => bs.productId === productId)
      .reduce((sum, bs) => sum + bs.quantity, 0);
  };

  const openModal = (product?: Product) => {
    setFormError('');
    setQuickFound(null);
    if (product) {
      setEditingProduct(product);
      const prices: Record<string, { selling: string; buying: string }> = {};
      for (const b of branches) {
        const bs = branchStocks.find((s) => s.productId === product.id && s.branchId === b.id);
        prices[b.id] = {
          selling: bs?.sellingPrice != null ? String(bs.sellingPrice) : '',
          buying: bs?.buyingPrice != null ? String(bs.buyingPrice) : '',
        };
      }
      setBranchPrices(prices);
      setFormData({
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        categoryId: product.categoryId,
        supplierId: product.supplierId,
        description: product.description,
        buyingPrice: product.buyingPrice,
        sellingPrice: product.sellingPrice,
        vatPercent: product.vatPercent,
        minimumStock: product.minimumStock,
        expiryDate: product.expiryDate || '',
        imageUrl: product.imageUrl || '',
        initialStock: 0,
        initialBranchId: '',
        baseUnit: product.baseUnit || 'piece',
        sellingUnits: product.sellingUnits || [],
        purchaseUnits: product.purchaseUnits || [],
      });
    } else {
      setEditingProduct(null);
      const emptyPrices: Record<string, { selling: string; buying: string }> = {};
      for (const b of branches) {
        emptyPrices[b.id] = { selling: '', buying: '' };
      }
      setBranchPrices(emptyPrices);
      setFormData({
        name: '',
        sku: resolveFreeSku(),
        barcode: resolveFreeBarcode(),
        categoryId: categories[0]?.id || '',
        supplierId: suppliers[0]?.id || '',
        description: '',
        buyingPrice: 0,
        sellingPrice: 0,
        vatPercent: 0,
        minimumStock: 20,
        expiryDate: '',
        imageUrl: '',
        initialStock: 0,
        initialBranchId: currentUser?.branchId || branches[0]?.id || '',
        baseUnit: 'piece',
        sellingUnits: [],
        purchaseUnits: [],
      });
    }
    setShowModal(true);
  };

  const resolveFreeSku = () => generateUniqueSku(products.map((p) => p.sku));

  /** Internal Code 128 barcode for a product that doesn't have a real manufacturer one. */
  const resolveFreeBarcode = () => generateInternalCode(products.map((p) => p.barcode));

  const upQuickRow = (id: string, patch: Partial<QuickScanRow>) =>
    setQuickRows((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const findProductByCode = (code: string): Product | undefined => {
    const key = code.toLowerCase();
    return products.find((p) => p.barcode.toLowerCase() === key || p.sku.toLowerCase() === key);
  };

  /** Fast entry: each camera scan fills one row (barcode + unique SKU) without internet. */
  const handleQuickScan = (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    const matched = findProductByCode(code);
    if (matched) {
      setQuickFound(matched);
      setFormError(`Already saved: "${matched.name}" (SKU ${matched.sku}). Open it to edit or add stock.`);
      return;
    }
    setQuickFound(null);
    setFormError('');
    setQuickRows((rows) => {
      if (rows.some((r) => r.barcode.toLowerCase() === code.toLowerCase())) return rows;
      const used = [...products.map((p) => p.sku), ...rows.map((r) => r.sku)];
      const last = rows[rows.length - 1];
      return [...rows, {
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        barcode: code,
        sku: generateUniqueSku(used),
        name: '',
        buyingPrice: last?.buyingPrice ?? '',
        sellingPrice: last?.sellingPrice ?? '',
        stockQty: '',
        categoryId: last?.categoryId || categories[0]?.id || '',
      }];
    });
    // Optional online name fill (only if the row is still unnamed and internet is available).
    void lookupProductName(code).then((info) => {
      if (!info) return;
      setQuickRows((rows) => rows.map((r) => (r.barcode === code && !r.name.trim() ? { ...r, name: info.name } : r)));
    });
  };

  const saveQuickRows = async () => {
    const ready = quickRows.filter((r) => r.name.trim());
    if (!ready.length) {
      setFormError('Enter a product name for at least one scanned item.');
      return;
    }
    setQuickSaving(true);
    setFormError('');
    const seenSku = new Set(products.map((p) => p.sku.toLowerCase()));
    const seenBarcode = new Set(products.map((p) => p.barcode.toLowerCase()));
    const seenName = new Set(products.map((p) => p.name.toLowerCase()));
    const failed: string[] = [];
    let ok = 0;
    const branchId = currentUser?.branchId || branches[0]?.id || '';
    for (const r of ready) {
      const name = r.name.trim();
      const sku = r.sku.trim() || generateUniqueSku(seenSku);
      if (seenSku.has(sku.toLowerCase()) || seenBarcode.has(r.barcode.toLowerCase()) || seenName.has(name.toLowerCase())) {
        failed.push(`${r.barcode}: duplicate name, SKU or barcode`);
        continue;
      }
      try {
        const product: Product = {
          id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name, sku, barcode: r.barcode,
          categoryId: r.categoryId || '', supplierId: '',
          description: '',
          buyingPrice: Number(r.buyingPrice) || 0,
          sellingPrice: Number(r.sellingPrice) || 0,
          vatPercent: settings.taxRate,
          minimumStock: settings.lowStockThreshold,
          isActive: true,
          createdAt: new Date().toISOString(),
          baseUnit: 'piece',
          sellingUnits: [], purchaseUnits: [],
        };
        await api.saveProduct(product);
        const qty = snapQty(Number(r.stockQty)) || 0;
        if (qty > 0 && branchId) {
          await api.adjustStock({ branchId, productId: product.id, mode: 'opening', qty, reason: 'Initial stock from fast camera entry' });
        }
        seenSku.add(sku.toLowerCase());
        seenBarcode.add(r.barcode.toLowerCase());
        seenName.add(name.toLowerCase());
        ok++;
      } catch (err) {
        failed.push(`${r.barcode}: ${err instanceof Error ? err.message : 'Save failed'}`);
      }
    }
    await useStore.getState().refresh(['products', 'branch_stock', 'stock_movements']).catch(() => {});
    setQuickRows((rows) => rows.filter((r) => !ready.some((done) => done.id === r.id)));
    setQuickSaving(false);
    if (ok > 0) notifySuccess(`Saved ${ok} product${ok === 1 ? '' : 's'}${failed.length ? ` (${failed.length} skipped)` : ''}.`, 'Fast scan entry');
    if (failed.length) reportError(failed.slice(0, 3).join(' | '), 'Fast scan entry');
  };

  const handleImageUpload = async (file: File) => {
    try {
      setIsUploadingImage(true);
      const previousUrl = editingProduct?.imageUrl || formData.imageUrl || '';
      const url = await uploadProductImage(file, editingProduct?.id || `prod-${Date.now()}`, 'products', previousUrl);
      setFormData((prev) => ({ ...prev, imageUrl: url }));
    } catch (err) {
      reportError(err, 'Image upload');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleRemoveImage = () => {
    const previousUrl = formData.imageUrl;
    setFormData((prev) => ({ ...prev, imageUrl: '' }));
    void deleteCloudinaryImage(previousUrl);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const editingId = editingProduct?.id;
    // Never overwrite an existing product's SKU; auto-generate a tenant-unique one when blank.
    const sku = formData.sku.trim()
      || (editingProduct ? editingProduct.sku : generateUniqueSku(products.map((p) => p.sku)));
    const barcode = formData.barcode.trim();
    if (!formData.name.trim()) {
      setFormError('Product name is required.');
      return;
    }
    const skuCollision = products.some(
      (p) => p.id !== editingId && p.sku.toLowerCase() === sku.toLowerCase()
    );
    if (skuCollision) {
      setFormError(`SKU "${sku}" is already used by another product. Please use a different SKU.`);
      return;
    }
    const barcodeCollision = products.some(
      (p) => p.id !== editingId && p.barcode === barcode && barcode !== ''
    );
    if (barcodeCollision) {
      setFormError(`Barcode "${barcode}" is already used by another product. Please use a different barcode.`);
      return;
    }

    if (formData.buyingPrice < 0 || formData.sellingPrice < 0) {
      setFormError('Prices cannot be negative.');
      return;
    }

    const badUnit = [...formData.sellingUnits, ...formData.purchaseUnits].find((u) => !u.label.trim() || !(u.factorToBase > 0));
    if (badUnit) {
      setFormError('Every unit needs a name and a size greater than zero.');
      return;
    }

    const cleanData = {
      ...formData,
      sku,
      barcode,
      expiryDate: formData.expiryDate || undefined,
    };

    const productId = editingProduct?.id ?? `prod-${Date.now()}`;

    if (editingProduct) {
      updateProduct(editingProduct.id, cleanData);
    } else {
      if (!formData.initialBranchId) {
        setFormError('Select the branch that will receive the initial stock.');
        return;
      }
      const newProduct: Product = {
        ...cleanData,
        id: productId,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      addProduct(newProduct, {
        branchId: formData.initialBranchId,
        quantity: snapQty(Number(formData.initialStock)) || 0,
      });
    }

    const pricesToSave: Record<string, { sellingPrice?: number; buyingPrice?: number }> = {};
    for (const b of branches) {
      const row = branchPrices[b.id];
      if (!row) continue;
      if (row.selling.trim() !== '' || row.buying.trim() !== '') {
        pricesToSave[b.id] = {
          sellingPrice: row.selling.trim() !== '' ? Number(row.selling) : undefined,
          buyingPrice: row.buying.trim() !== '' ? Number(row.buying) : undefined,
        };
      }
    }
    if (Object.keys(pricesToSave).length > 0) {
      saveBranchPrices(editingProduct?.id ?? productId, pricesToSave);
    }
    setShowModal(false);
  };

  const renderGrid = () => (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
      {filteredProducts.map((product) => {
        const stock = getStockForBranch(product.id);
        const category = categories.find((c) => c.id === product.categoryId);
        const isLowStock = stock > 0 && stock <= product.minimumStock;
        const isOutOfStock = stock === 0;
        return (
          <div
            key={product.id}
            onClick={() => setViewingProduct(product)}
            className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden hover:shadow-md transition-shadow cursor-pointer"
          >
            <div className="aspect-square bg-slate-100 dark:bg-slate-700">
              <img
                src={product.imageUrl || undefined}
                alt={product.name}
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
                className={`w-full h-full object-cover ${product.imageUrl ? '' : 'hidden'}`}
              />
              {!product.imageUrl && (
                <div className="w-full h-full flex items-center justify-center">
                  <PackageIcon size={40} className="text-slate-400" />
                </div>
              )}
            </div>
            <div className="p-3">
              <p className="font-medium text-slate-800 dark:text-white text-sm truncate">
                {product.name}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {category?.name || '-'}
              </p>
              <div className="flex items-center justify-between mt-2">
                <span className="font-semibold text-slate-800 dark:text-white text-sm">
                  {formatCurrency(getPriceForBranch(product))}
                </span>
                <span
                  className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${
                    isOutOfStock
                      ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                      : isLowStock
                      ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                      : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                  }`}
                >
                  {stock} units
                </span>
              </div>
              {showCosts && (() => {
                const { profit, margin } = getProfitForBranch(product);
                return (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
                    Profit {formatCurrency(profit)} ({margin.toFixed(0)}%)
                  </p>
                );
              })()}
              {canManage && (
                <div
                  className="flex items-center justify-end gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-700"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() => openModal(product)}
                    className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition-colors"
                  >
                    <Edit2 size={14} />
                  </button>
                  {product.barcode && (
                    <button
                      onClick={() => printBarcodeLabels([{ name: product.name, barcode: product.barcode }], settings.businessName)}
                      title="Print barcode label"
                      className="p-1.5 text-slate-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                    >
                      <Printer size={14} />
                    </button>
                  )}
                  {product.isActive ? (
                    <button
                      onClick={() => setConfirmDeactivateId(product.id)}
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                      title="Deactivate product"
                    >
                      <EyeOff size={14} />
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => setConfirmActivateId(product.id)}
                        className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition-colors"
                        title="Activate product"
                      >
                        <CheckCircle2 size={14} />
                      </button>
                      {canDeleteProducts && (
                        <button
                          onClick={() => setConfirmDeleteId(product.id)}
                          className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                          title="Delete permanently"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 dark:text-white">
            Products
          </h2>
          <p className="text-slate-500 dark:text-slate-400">
            {filteredProducts.length} products found
          </p>
        </div>
        {canManage && (
          <div className="flex gap-2 self-start sm:self-auto">
            <button
              onClick={() =>
                printBarcodeLabels(
                  filteredProducts
                    .filter((p) => p.isActive && p.barcode)
                    .map((p) => ({ name: p.name, barcode: p.barcode })),
                  settings.businessName
                )
              }
              title="Print a barcode label for every product currently shown that has a barcode"
              className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg transition-colors"
            >
              <Printer size={18} />
              Print labels
            </button>
            {quickRows.length > 0 && (
              <button
                onClick={() => setShowQuickTable(true)}
                className="flex items-center gap-2 px-4 py-2 bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 rounded-lg transition-colors font-semibold"
              >
                <Camera size={18} />
                Review scanned ({quickRows.length})
              </button>
            )}
            <button
              onClick={() => setShowQuickScan(true)}
              title="Scan barcodes one after another to fill product details automatically"
              className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-700 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-slate-600 text-emerald-700 dark:text-emerald-300 rounded-lg transition-colors font-semibold"
            >
              <Camera size={18} />
              Fast Scan Entry
            </button>
            <button
              onClick={() => setShowBulkImport(true)}
              title="Import products from CSV or Excel using the Add Product fields"
              className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg transition-colors"
            >
              <FileSpreadsheet size={18} />
              Bulk Import
            </button>
            <button
              onClick={() => openModal()}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors"
            >
              <Plus size={18} />
              Add Product
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
          <SearchBox
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by name, SKU, or barcode..."
          />
          <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:gap-4">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full min-w-0 truncate sm:w-auto px-3 sm:px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm sm:text-base"
            >
              <option value="all">All Categories</option>
              {categories.filter((c) => c.isActive).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="w-full min-w-0 truncate sm:w-auto sm:max-w-[220px] px-3 sm:px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-sm sm:text-base"
            >
              <option value="all">All Suppliers</option>
              {suppliers.filter((s) => s.isActive).map((sup) => (
                <option key={sup.id} value={sup.id}>
                  {sup.name}
                </option>
              ))}
            </select>
            <ViewToggle view={view} onChange={setView} />
          </div>
        </div>
      </div>

      {/* Products Grid */}
      {view === 'grid' && renderGrid()}

      {/* Products Table */}
      {view === 'list' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 dark:bg-slate-700/50">
                <tr>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Product
                  </th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden lg:table-cell">
                    SKU
                  </th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden md:table-cell">
                    Category
                  </th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Price
                  </th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Stock
                  </th>
                  <th className="px-3 md:px-4 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider hidden sm:table-cell">
                    Status
                  </th>
                  {canManage && (
                    <th className="px-3 md:px-4 py-3 text-right text-xs font-medium text-slate-500 uppercase tracking-wider">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filteredProducts.map((product) => {
                  const stock = getStockForBranch(product.id);
                  const category = categories.find(
                    (c) => c.id === product.categoryId
                  );
                  const isLowStock = stock > 0 && stock <= product.minimumStock;
                  const isOutOfStock = stock === 0;

                  return (
                    <tr
                      key={product.id}
                      onClick={() => setViewingProduct(product)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-700/30 cursor-pointer"
                    >
                      <td className="px-3 md:px-4 py-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <ProductThumb
                            src={product.imageUrl}
                            alt={product.name}
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 dark:text-white truncate max-w-[10rem] sm:max-w-none">
                              {product.name}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {product.barcode}
                            </p>
                            <p className="text-xs text-slate-400 md:hidden truncate">
                              {category?.name || '-'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 md:px-4 py-4 text-sm text-slate-600 dark:text-slate-400 hidden lg:table-cell">
                        {product.sku}
                      </td>
                      <td className="px-3 md:px-4 py-4 text-sm text-slate-600 dark:text-slate-400 hidden md:table-cell">
                        {category?.name || '-'}
                      </td>
                      <td className="px-3 md:px-4 py-4">
                        <div className="text-sm">
                          <p className="text-slate-800 dark:text-white whitespace-nowrap">
                            {formatCurrency(getPriceForBranch(product))}
                          </p>
                          <p className="text-xs text-slate-500 whitespace-nowrap hidden sm:block">
                            Cost: {formatCurrency(getCostForBranch(product))}
                          </p>
                          {showCosts && (() => {
                            const { profit, margin } = getProfitForBranch(product);
                            return (
                              <p className="text-xs text-emerald-600 dark:text-emerald-400 whitespace-nowrap hidden sm:block">
                                Profit: {formatCurrency(profit)} ({margin.toFixed(0)}%)
                              </p>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="px-3 md:px-4 py-4">
                        <span
                          className={`inline-flex whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            isOutOfStock
                              ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                              : isLowStock
                              ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                              : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                          }`}
                        >
                          {stock} units
                        </span>
                      </td>
                      <td className="px-3 md:px-4 py-4 hidden sm:table-cell">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            product.isActive
                              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-400'
                          }`}
                        >
                          {product.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-3 md:px-4 py-4 text-right">
                          <div
                            className="flex items-center justify-end gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              onClick={() => openModal(product)}
                              className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition-colors"
                            >
                              <Edit2 size={16} />
                            </button>
                            {product.barcode && (
                              <button
                                onClick={() => printBarcodeLabels([{ name: product.name, barcode: product.barcode }], settings.businessName)}
                                title="Print barcode label"
                                className="p-1.5 text-slate-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                              >
                                <Printer size={16} />
                              </button>
                            )}
                            {product.isActive ? (
                              <button
                                onClick={() => setConfirmDeactivateId(product.id)}
                                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                title="Deactivate product"
                              >
                                <EyeOff size={16} />
                              </button>
                            ) : (
                              <>
                                <button
                                  onClick={() => setConfirmActivateId(product.id)}
                                  className="p-1.5 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-lg transition-colors"
                                  title="Activate product"
                                >
                                  <CheckCircle2 size={16} />
                                </button>
                                {canDeleteProducts && (
                                  <button
                                    onClick={() => setConfirmDeleteId(product.id)}
                                    className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                    title="Delete permanently"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      )}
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
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                  {editingProduct ? 'Edit Product' : 'Add New Product'}
                </h3>
                <button
                  onClick={() => setShowModal(false)}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                >
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Product Image
                  </label>
                  <div className="flex items-center gap-4">
                    <div className="w-20 h-20 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-700 flex items-center justify-center shrink-0">
                      {formData.imageUrl ? (
                        <img
                          src={formData.imageUrl}
                          alt="Product preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon size={28} className="text-slate-400" />
                      )}
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm text-slate-600 dark:text-slate-300">
                      <Upload size={16} />
                      {isUploadingImage ? 'Uploading...' : 'Upload Image'}
                      <input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingImage}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleImageUpload(file);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={isUploadingImage}
                      onClick={() => setShowCamera(true)}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold"
                    >
                      <Camera size={16} />
                      Take Photo
                    </button>
                    {formData.imageUrl ? (
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className="text-xs text-red-500 hover:underline"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    SKU <span className="text-xs font-normal text-slate-400">(auto-generated if blank)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Auto-generated"
                    value={formData.sku}
                    onChange={(e) =>
                      setFormData({ ...formData, sku: e.target.value })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Barcode
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={formData.barcode}
                      onChange={(e) =>
                        setFormData({ ...formData, barcode: e.target.value })
                      }
                      placeholder="Scan with camera, USB reader, or type…"
                      className="flex-1 min-w-0 px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowBarcodeScanner(true)}
                      title="Scan barcode with camera"
                      aria-label="Scan barcode with camera"
                      className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 text-sm font-semibold shrink-0"
                    >
                      <Camera size={16} /> Scan
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Category *
                  </label>
                  <select
                    required
                    value={formData.categoryId}
                    onChange={(e) =>
                      setFormData({ ...formData, categoryId: e.target.value })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  >
                    {categories.filter((c) => c.isActive).map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supplier *
                  </label>
                  <select
                    required
                    value={formData.supplierId}
                    onChange={(e) =>
                      setFormData({ ...formData, supplierId: e.target.value })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  >
                    {suppliers.filter((s) => s.isActive).map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Description
                  </label>
                  <textarea
                    value={formData.description}
                    onChange={(e) =>
                      setFormData({ ...formData, description: e.target.value })
                    }
                    rows={2}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none resize-none"
                  />
                </div>
                {showCosts && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Buying Price (UGX) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={formData.buyingPrice}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        buyingPrice: Number(e.target.value),
                      })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Selling Price (UGX) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={formData.sellingPrice}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        sellingPrice: Number(e.target.value),
                      })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
                <UnitsEditor
                  baseUnit={formData.baseUnit}
                  sellingUnits={formData.sellingUnits}
                  purchaseUnits={formData.purchaseUnits}
                  basePrice={formData.sellingPrice}
                  onChange={(v) => setFormData({ ...formData, ...v })}
                />
                {canManage && (
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Prices by Branch (leave blank to use the default prices above)
                    </label>
                    <div className="space-y-2">
                      {branches.map((b) => {
                        const row = branchPrices[b.id] || { selling: '', buying: '' };
                        return (
                          <div
                            key={b.id}
                            className="grid grid-cols-[1fr_2fr] gap-2 items-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3"
                          >
                            <div className="flex items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{b.name}</span>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                                  Selling Price (UGX)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="Default"
                                  value={row.selling}
                                  onChange={(e) =>
                                    setBranchPrices({
                                      ...branchPrices,
                                      [b.id]: { ...row, selling: e.target.value },
                                    })
                                  }
                                  className="w-full px-2 py-1.5 text-sm bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                                  Buying Price (UGX)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="Default"
                                  value={row.buying}
                                  onChange={(e) =>
                                    setBranchPrices({
                                      ...branchPrices,
                                      [b.id]: { ...row, buying: e.target.value },
                                    })
                                  }
                                  className="w-full px-2 py-1.5 text-sm bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    VAT (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={formData.vatPercent}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        vatPercent: Number(e.target.value),
                      })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Minimum Stock Level
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.0001"
                    value={formData.minimumStock}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        minimumStock: snapQty(Number(e.target.value)),
                      })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    value={formData.expiryDate}
                    onChange={(e) =>
                      setFormData({ ...formData, expiryDate: e.target.value })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  />
                </div>
                {!editingProduct && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Initial Stock (units)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.0001"
                        value={formData.initialStock}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            initialStock: snapQty(Number(e.target.value)),
                          })
                        }
                        className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                        placeholder="0.0000"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Branch for Initial Stock *
                      </label>
                      <select
                        value={formData.initialBranchId}
                        onChange={(e) =>
                          setFormData({ ...formData, initialBranchId: e.target.value })
                        }
                        className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>
              {formError && (
                <div className="px-4 py-2.5 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-600 dark:text-red-400 flex items-center justify-between gap-3">
                  <span>{formError}</span>
                  {quickFound && (
                    <button type="button" onClick={() => { const p = quickFound; setQuickFound(null); setShowModal(false); openModal(p); }}
                      className="px-3 py-1 rounded-lg bg-amber-600 text-white font-semibold shrink-0">Open product</button>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors flex items-center gap-2"
                >
                  <Save size={18} />
                  {editingProduct ? 'Update Product' : formData.initialStock > 0 ? 'Add Product & Stock' : 'Add Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ProductDetails
        product={viewingProduct}
        onClose={() => setViewingProduct(null)}
        onEdit={(product) => {
          setViewingProduct(null);
          openModal(product);
        }}
      />

      <ConfirmDialog
        isOpen={confirmDeactivateId !== null}
        title="Deactivate Product?"
        message="This hides the product from the POS, inventory and reports. It is not permanently deleted so its sales history is preserved."
        confirmLabel="Deactivate"
        onCancel={() => setConfirmDeactivateId(null)}
        onConfirm={() => {
          if (confirmDeactivateId) deactivateProduct(confirmDeactivateId);
          setConfirmDeactivateId(null);
        }}
      />

      <ConfirmDialog
        isOpen={confirmActivateId !== null}
        title="Activate Product?"
        message="This makes the product available again in POS, inventory and reports."
        confirmLabel="Activate"
        onCancel={() => setConfirmActivateId(null)}
        onConfirm={() => {
          if (confirmActivateId) activateProduct(confirmActivateId);
          setConfirmActivateId(null);
        }}
      />

      {showBarcodeScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            onDetected={(code) => {
              const value = code.trim();
              const match = products.find((p) => p.barcode === value && p.id !== editingProduct?.id);
              if (match) {
                // Manufacturer barcode belongs to an existing product: keep its SKU untouched.
                setQuickFound(match);
                setFormError(`Barcode "${value}" belongs to ${match.name} (SKU ${match.sku}). Its existing SKU is preserved.`);
              } else {
                setQuickFound(null);
                setFormData((prev) => ({ ...prev, barcode: value }));
                setFormError('');
              }
              setShowBarcodeScanner(false);
            }}
            onClose={() => setShowBarcodeScanner(false)}
            knownIdentifiers={knownIdentifiers}
          />
        </Suspense>
      )}

      {showQuickScan && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            continuous
            onDetected={handleQuickScan}
            onClose={() => {
              setShowQuickScan(false);
              if (quickRows.length > 0) setShowQuickTable(true);
            }}
            knownIdentifiers={knownIdentifiers}
          />
        </Suspense>
      )}

      {showQuickTable && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Fast scan entry">
          <div className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <div>
                <h3 className="text-lg font-bold flex items-center gap-2"><Camera size={20} className="text-emerald-500" /> Fast scan entry ({quickRows.length})</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Barcode and SKU are filled automatically. Scanning needs no internet; saving syncs your products.
                </p>
              </div>
              <button onClick={() => setShowQuickTable(false)} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close">
                <X size={20} />
              </button>
            </div>
            <div className="p-4 overflow-auto space-y-3 flex-1">
              {quickFound && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 text-sm flex items-center justify-between gap-3">
                  <span>Already saved: <b>{quickFound.name}</b> (SKU {quickFound.sku}) — its SKU is preserved.</span>
                  <button
                    onClick={() => { setShowQuickTable(false); openModal(quickFound); }}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold shrink-0"
                  >Open product</button>
                </div>
              )}
              <button
                onClick={() => setShowQuickScan(true)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm flex items-center gap-2"
              >
                <Camera size={17} /> Scan more barcodes
              </button>
              {quickRows.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
                  Click “Scan more barcodes”, then point the camera at product barcodes one after another.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                        <th className="py-2 pr-2">#</th>
                        <th className="py-2 pr-2">Barcode</th>
                        <th className="py-2 pr-2">SKU (auto)</th>
                        <th className="py-2 pr-2">Name *</th>
                        <th className="py-2 pr-2">Buying</th>
                        <th className="py-2 pr-2">Selling</th>
                        <th className="py-2 pr-2">Stock</th>
                        <th className="py-2 pr-2">Category</th>
                        <th className="py-2"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {quickRows.map((r, idx) => (
                        <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800">
                          <td className="py-2 pr-2 text-slate-400">{idx + 1}</td>
                          <td className="py-2 pr-2 font-mono text-xs">{r.barcode}</td>
                          <td className="py-2 pr-2 font-mono text-xs text-slate-500">{r.sku}</td>
                          <td className="py-2 pr-2">
                            <input value={r.name} onChange={(e) => upQuickRow(r.id, { name: e.target.value })}
                              placeholder="Product name"
                              className="w-full min-w-[140px] px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600" />
                          </td>
                          <td className="py-2 pr-2">
                            <input type="number" value={r.buyingPrice} onChange={(e) => upQuickRow(r.id, { buyingPrice: e.target.value })}
                              className="w-20 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600" />
                          </td>
                          <td className="py-2 pr-2">
                            <input type="number" value={r.sellingPrice} onChange={(e) => upQuickRow(r.id, { sellingPrice: e.target.value })}
                              className="w-20 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600" />
                          </td>
                          <td className="py-2 pr-2">
                            <input type="number" value={r.stockQty} onChange={(e) => upQuickRow(r.id, { stockQty: e.target.value })}
                              className="w-20 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600" />
                          </td>
                          <td className="py-2 pr-2">
                            <select value={r.categoryId} onChange={(e) => upQuickRow(r.id, { categoryId: e.target.value })}
                              className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600">
                              <option value="">None</option>
                              {categories.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </td>
                          <td className="py-2">
                            <button onClick={() => setQuickRows((rows) => rows.filter((x) => x.id !== r.id))}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-lg" aria-label="Remove row">
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {formError && <p className="text-sm text-rose-600 dark:text-rose-400">{formError}</p>}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-end gap-2">
              <button onClick={() => setQuickRows([])} disabled={quickSaving}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold disabled:opacity-50">Clear</button>
              <button onClick={() => setShowQuickTable(false)} disabled={quickSaving}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold disabled:opacity-50">Close</button>
              <button onClick={saveQuickRows} disabled={quickSaving || quickRows.length === 0}
                className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold disabled:opacity-50 flex items-center gap-2">
                <Save size={17} /> {quickSaving ? 'Saving...' : `Save ${quickRows.length} product${quickRows.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteId !== null}
        title="Delete Product Permanently?"
        message="This permanently removes the product, its stock, movements and sale line items from the database. This cannot be undone. Only deactivated products can be deleted."
        confirmLabel="Delete Permanently"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) deleteProduct(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />

      {showCamera && (
        <ProductCameraCapture
          onCapture={(file) => handleImageUpload(file)}
          onClose={() => setShowCamera(false)}
        />
      )}

      {showBulkImport && <ProductBulkImport onClose={() => setShowBulkImport(false)} />}
    </div>
  );
};
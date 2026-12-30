import React, { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react';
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
  ScanText,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, snapQty } from '../../data/seedData';
import { Product, ProductBarcode, ProductSellingUnit, ProductPurchaseUnit } from '../../types';
import { UnitsEditor } from './UnitsEditor';
import { generateInternalCode } from '../../utils/barcode';
import { printBarcodeLabels } from '../../utils/printBarcodeLabels';
import { api, uploadProductImage, deleteCloudinaryImage, canSeeCosts } from '../../services/api';
import { generateUniqueSku } from '../../utils/sku';
import { notifySuccess, reportError } from '../../utils/errorBus';
import { SearchBox, ViewToggle, ViewMode } from '../ui/Toolbar';
import { ProductThumb } from '../ui/ProductThumb';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ProductDetails } from './ProductDetails';
import { ProductBulkImport } from './ProductBulkImport';
import { ProductCameraCapture } from './ProductCameraCapture';
import ProductNameOcrModal from './ProductNameOcrModal';
import { can } from '../../utils/permissions';
import { barcodesMatch, isSkuConflictError, normalizeBarcode } from '../../utils/barcodeProtocol';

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
  const skuAutoRef = useRef(true);
  const [quickBannerTone, setQuickBannerTone] = useState<'error' | 'warn'>('error');
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);
  const [showQuickScan, setShowQuickScan] = useState(false);
  const [showQuickTable, setShowQuickTable] = useState(false);
  const [quickRows, setQuickRows] = useState<QuickScanRow[]>([]);
  const [quickFound, setQuickFound] = useState<Product | null>(null);
  const [packageBarcodes, setPackageBarcodes] = useState<ProductBarcode[]>([]);
  useEffect(() => {
    api.listProductBarcodes().then(setPackageBarcodes).catch(() => {});
  }, []);
  const [quickSaving, setQuickSaving] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [quickBanner, setQuickBanner] = useState('');
  const [quickRowErrors, setQuickRowErrors] = useState<Record<string, string>>({});
  const [quickScanRowId, setQuickScanRowId] = useState<string | null>(null);
  const [ocrTarget, setOcrTarget] = useState<'form' | string | null>(null);
  const [draftProductId, setDraftProductId] = useState('');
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
    skuAutoRef.current = !product;
    setDraftProductId(product ? product.id : `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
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
        categoryId: product.categoryId || '',
        supplierId: product.supplierId || '',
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
        categoryId: '',
        supplierId: '',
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

  const upQuickRow = (id: string, patch: Partial<QuickScanRow>) => {
    setQuickRowErrors((errs) => {
      if (!errs[id]) return errs;
      const next = { ...errs };
      delete next[id];
      return next;
    });
    setQuickRows((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const findProductByCode = (code: string): Product | undefined => {
    const key = code.trim().toLowerCase();
    if (!key) return undefined;
    const pkgHit = packageBarcodes.find((b) => barcodesMatch(b.barcode, code));
    if (pkgHit) return products.find((p) => p.id === pkgHit.productId);
    return products.find((p) => (p.barcode && barcodesMatch(p.barcode, code)) || p.sku.toLowerCase() === key);
  };

  /** Fast entry: each camera scan fills one row (barcode + unique SKU) without internet. */
  const handleQuickScan = (raw: string) => {
    const code = normalizeBarcode(raw) || raw.trim();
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
      if (rows.some((r) => barcodesMatch(r.barcode, code))) return rows;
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
        categoryId: last?.categoryId || '',
      }];
    });
  };

  const saveQuickRows = async () => {
    const ready = quickRows.filter((r) => r.name.trim());
    setQuickBanner('');
    setFormError('');
    if (!ready.length) {
      setQuickBannerTone('error');
      setQuickBanner('Enter a product name for at least one scanned item.');
      return;
    }
    setQuickSaving(true);
    const freshPkg = await api.listProductBarcodes().catch(() => packageBarcodes);
    setPackageBarcodes(freshPkg);
    const seenSku = new Set(products.map((p) => p.sku.toLowerCase()));
    const seenBarcodes: string[] = [
      ...products.map((p) => p.barcode).filter(Boolean),
      ...freshPkg.map((b) => b.barcode).filter(Boolean),
    ];
    const seenName = new Set(products.map((p) => p.name.toLowerCase()));
    const errs: Record<string, string> = {};
    const failed: string[] = [];
    const warnings: string[] = [];
    const succeededIds = new Set<string>();
    let ok = 0;
    const branchId = currentUser?.branchId || branches[0]?.id || '';
    for (const r of ready) {
      const name = r.name.trim();
      let sku = r.sku.trim() || generateUniqueSku(seenSku);
      const code = normalizeBarcode(r.barcode) || r.barcode.trim();
      if (!code) {
        errs[r.id] = 'Barcode is required for a scanned row.';
        failed.push(`${sku}: missing barcode`);
        continue;
      }
      if (seenSku.has(sku.toLowerCase()) || seenBarcodes.some((b) => barcodesMatch(b, code)) || seenName.has(name.toLowerCase())) {
        errs[r.id] = 'Duplicate name, SKU or barcode — change it or open the existing product.';
        failed.push(`${code}: duplicate`);
        continue;
      }
      let productSaved = false;
      try {
        // SKUs in fast-entry rows are generated by us (never typed manually), so a rare
        // cross-device collision can safely regenerate once with the same product id.
        const autoSku = true;
        let product: Product = {
          id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name, sku, barcode: code,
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
        let costWarning: string | null = null;
        for (let attempt = 0; ; attempt++) {
          try {
            costWarning = await api.saveProduct(product);
            break;
          } catch (saveErr) {
            // Only brand-new auto-generated SKUs that collide with a SKU created on another device get 1 retry.
            if (attempt === 0 && autoSku && isSkuConflictError(saveErr)) {
              sku = generateUniqueSku([...seenSku, sku]);
              product = { ...product, sku };
              upQuickRow(r.id, { sku });
              continue;
            }
            throw saveErr;
          }
        }
        productSaved = true;
        succeededIds.add(r.id);
        seenSku.add(sku.toLowerCase());
        seenBarcodes.push(code);
        seenName.add(name.toLowerCase());
        ok++;
        if (costWarning) warnings.push(`${name}: ${costWarning}`);
        const qty = snapQty(Number(r.stockQty)) || 0;
        if (qty > 0 && branchId) {
          await api.adjustStock({ branchId, productId: product.id, mode: 'opening', qty, reason: 'Initial stock from fast camera entry' });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Save failed';
        if (productSaved) {
          warnings.push(`${name}: product was saved, but initial stock failed (${msg}). Open the product to add stock.`);
        } else {
          errs[r.id] = msg;
          failed.push(`${code}: ${msg}`);
        }
      }
    }
    await useStore.getState().refresh(['products', 'branch_stock', 'stock_movements']).catch(() => {});
    setQuickRows((rows) => rows.filter((r) => !succeededIds.has(r.id)));
    setQuickRowErrors(errs);
    setQuickSaving(false);
    const parts: string[] = [];
    if (failed.length) parts.push(`${failed.length} item(s) not saved — fix the highlighted rows and save again:\n${failed.slice(0, 6).join('\n')}`);
    if (warnings.length) parts.push(warnings.slice(0, 6).join('\n'));
    setQuickBannerTone(failed.length ? 'error' : 'warn');
    setQuickBanner(parts.join('\n\n'));
    if (ok > 0) notifySuccess(`Saved ${ok} product${ok === 1 ? '' : 's'}.`, 'Fast scan entry');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProduct) return;
    setFormError('');

    const editingId = editingProduct?.id;
    // Never overwrite an existing product's SKU; auto-generate a tenant-unique one when blank.
    const sku = formData.sku.trim()
      || (editingProduct ? editingProduct.sku : generateUniqueSku(products.map((p) => p.sku)));
    const barcode = normalizeBarcode(formData.barcode) || formData.barcode.trim();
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
    const freshPkg = await api.listProductBarcodes().catch(() => packageBarcodes);
    setPackageBarcodes(freshPkg);
    const barcodeCollision = !!barcode && (
      products.some((p) => p.id !== editingId && !!p.barcode && barcodesMatch(p.barcode, barcode)) ||
      freshPkg.some((pb) => pb.productId !== editingId && barcodesMatch(pb.barcode, barcode))
    );
    const collidingProduct = barcode
      ? products.find((p) => p.id !== editingId && (
        (!!p.barcode && barcodesMatch(p.barcode, barcode)) ||
        freshPkg.some((pb) => pb.productId === p.id && barcodesMatch(pb.barcode, barcode))
      ))
      : undefined;
    if (collidingProduct || barcodeCollision) {
      if (collidingProduct) {
        setQuickFound(collidingProduct);
        setFormError(`Barcode "${barcode}" already belongs to ${collidingProduct.name} (SKU ${collidingProduct.sku}). Tap Open product to edit it, or scan/type a different barcode.`);
      } else {
        setQuickFound(null);
        setFormError(`Barcode "${barcode}" is already used by another product. Please use a different barcode.`);
      }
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

    const initialQty = snapQty(Number(formData.initialStock)) || 0;
    if (!editingProduct && initialQty > 0 && !formData.initialBranchId) {
      setFormError('Select the branch that will receive the initial stock.');
      return;
    }

    const productId = editingProduct?.id ?? (draftProductId || `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const newProduct: Product = {
      ...cleanData,
      id: productId,
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    const pricesToSave: Record<string, { sellingPrice?: number; buyingPrice?: number }> = {};
    for (const b of branches) {
      const row = branchPrices[b.id];
      if (!row) continue;
      if (row.selling.trim() !== '' || row.buying.trim() !== '') {
        pricesToSave[b.id] = {
          sellingPrice: row.selling.trim() !== '' ? Number(row.selling) : undefined,
          buyingPrice: showCosts && row.buying.trim() !== '' ? Number(row.buying) : undefined,
        };
      }
    }

    setSavingProduct(true);
    let productSaved = false;
    let finalSku = sku;
    const skuIsAuto = !editingProduct && skuAutoRef.current;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          if (editingProduct) {
            await updateProduct(editingProduct.id, cleanData);
          } else {
            await addProduct({ ...newProduct, sku: finalSku }, {
              branchId: formData.initialBranchId || currentUser?.branchId || branches[0]?.id || '',
              quantity: initialQty,
            });
          }
          productSaved = true;
          break;
        } catch (saveErr) {
          if (!editingProduct && attempt === 0 && skuIsAuto && isSkuConflictError(saveErr)) {
            finalSku = generateUniqueSku([...products.map((p) => p.sku), finalSku]);
            setFormData((prev) => ({ ...prev, sku: finalSku }));
            continue;
          }
          throw saveErr;
        }
      }
      if (Object.keys(pricesToSave).length > 0) {
        await saveBranchPrices(productId, pricesToSave);
      }
      setShowModal(false);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Could not save product. Please try again.';
      const msg = productSaved && !rawMsg.startsWith('Product was saved')
        ? `Product was saved, but extra details could not be saved: ${rawMsg}`
        : rawMsg;
      setFormError(msg);
      // If the product itself reached the server, switch to edit mode so retry updates it
      // instead of inserting a second product with the same SKU/barcode.
      if (!editingProduct && (productSaved || msg.startsWith('Product was saved'))) {
        setEditingProduct({ ...newProduct, sku: finalSku });
        setFormData((prev) => ({ ...prev, sku: finalSku, initialStock: 0 }));
      } else if (editingProduct && msg.startsWith('Product was saved')) {
        setFormData((prev) => ({ ...prev, sku: finalSku }));
      }
    } finally {
      setSavingProduct(false);
    }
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
                onClick={() => { setQuickBanner(''); setFormError(''); setShowQuickTable(true); }}
                className="flex items-center gap-2 px-4 py-2 bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 rounded-lg transition-colors font-semibold"
              >
                <Camera size={18} />
                Review scanned ({quickRows.length})
              </button>
            )}
            <button
              onClick={() => { setFormError(''); setQuickBanner(''); setShowQuickScan(true); }}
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
              {formError && (
                <div className={`px-4 py-2.5 rounded-lg text-sm flex items-center justify-between gap-3 border ${
                  formError.startsWith('Product was saved') || formError.startsWith('Already saved') || formError.startsWith('Product saved')
                    ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                    : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
                }`}>
                  <span>{formError}</span>
                  {quickFound && (
                    <button type="button" onClick={() => { const p = quickFound; setQuickFound(null); setShowModal(false); openModal(p); }}
                      className="px-3 py-1 rounded-lg bg-amber-600 text-white font-semibold shrink-0">Open product</button>
                  )}
                </div>
              )}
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
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={formData.name}
                      placeholder="Type name or read it from the product label"
                      onChange={(e) =>
                        setFormData({ ...formData, name: e.target.value })
                      }
                      className="flex-1 min-w-0 px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setOcrTarget('form')}
                      title="Read product name from label with camera (offline OCR)"
                      className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 text-sm font-semibold shrink-0"
                    >
                      <ScanText size={16} /> Read name
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    SKU <span className="text-xs font-normal text-slate-400">(auto-generated if blank)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Auto-generated"
                    value={formData.sku}
                    onChange={(e) => {
                      skuAutoRef.current = false;
                      setFormData({ ...formData, sku: e.target.value });
                    }}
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
                      onClick={() => { setQuickScanRowId(null); setShowBarcodeScanner(true); }}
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
                    Category
                  </label>
                  <select
                    value={formData.categoryId}
                    onChange={(e) =>
                      setFormData({ ...formData, categoryId: e.target.value })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  >
                    <option value="">No category</option>
                    {categories.filter((c) => c.isActive || c.id === formData.categoryId).map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supplier
                  </label>
                  <select
                    value={formData.supplierId}
                    onChange={(e) =>
                      setFormData({ ...formData, supplierId: e.target.value })
                    }
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                  >
                    <option value="">No supplier</option>
                    {suppliers.filter((s) => s.isActive || s.id === formData.supplierId).map((sup) => (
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
                            <div className={`grid ${showCosts ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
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
                              {showCosts && (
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
                              )}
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
                <div className={`px-4 py-2.5 rounded-lg text-sm flex items-center justify-between gap-3 border ${
                  formError.startsWith('Product was saved') || formError.startsWith('Already saved') || formError.startsWith('Product saved')
                    ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                    : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
                }`}>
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
                  disabled={savingProduct}
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors flex items-center gap-2 disabled:opacity-60"
                >
                  <Save size={18} />
                  {savingProduct ? 'Saving...' : editingProduct ? 'Update Product' : formData.initialStock > 0 ? 'Add Product & Stock' : 'Add Product'}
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
          if (confirmDeactivateId) void deactivateProduct(confirmDeactivateId).catch(() => {});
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
          if (confirmActivateId) void activateProduct(confirmActivateId).catch(() => {});
          setConfirmActivateId(null);
        }}
      />

      {showBarcodeScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            onDetected={(code) => {
              const value = normalizeBarcode(code) || code.trim();
              if (quickScanRowId) {
                const targetId = quickScanRowId;
                setQuickScanRowId(null);
                const match = findProductByCode(value);
                const dupRow = quickRows.find((r) => r.id !== targetId && barcodesMatch(r.barcode, value));
                if (match) {
                  setQuickFound(match);
                  setQuickBanner(`Barcode "${value}" already belongs to ${match.name} (SKU ${match.sku}). Open it from the product list instead of creating a duplicate.`);
                } else if (dupRow) {
                  setQuickBanner(`Barcode "${value}" is already in another row of this fast-entry list.`);
                } else {
                  upQuickRow(targetId, { barcode: value });
                }
                setShowBarcodeScanner(false);
                return;
              }
              const match = findProductByCode(value);
              if (match && match.id !== editingProduct?.id) {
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
            onClose={() => { setShowBarcodeScanner(false); setQuickScanRowId(null); }}
            knownIdentifiers={knownIdentifiers}
          />
        </Suspense>
      )}

      {ocrTarget !== null && (
        <ProductNameOcrModal
          currentName={ocrTarget === 'form' ? formData.name : (quickRows.find((r) => r.id === ocrTarget)?.name || '')}
          onClose={() => setOcrTarget(null)}
          onPick={(name) => {
            if (ocrTarget === 'form') {
              setFormData((prev) => ({ ...prev, name }));
              setFormError('');
            } else {
              upQuickRow(ocrTarget, { name });
            }
          }}
        />
      )}

      {showQuickScan && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            continuous
            onDetected={handleQuickScan}
            notice={formError || undefined}
            onClose={() => {
              setShowQuickScan(false);
              setFormError('');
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
                        <tr key={r.id} className={`border-b border-slate-100 dark:border-slate-800 ${quickRowErrors[r.id] ? 'bg-rose-50/70 dark:bg-rose-900/15' : ''}`}>
                          <td className="py-2 pr-2 text-slate-400">{idx + 1}</td>
                          <td className="py-2 pr-2 font-mono text-xs">
                            <div className="flex items-center gap-1.5">
                              <span>{r.barcode}</span>
                              <button
                                type="button"
                                title="Rescan this row's barcode"
                                onClick={() => { setQuickScanRowId(r.id); setShowBarcodeScanner(true); }}
                                className="p-1 rounded-md text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/30"
                              >
                                <Camera size={14} />
                              </button>
                            </div>
                          </td>
                          <td className="py-2 pr-2 font-mono text-xs text-slate-500">{r.sku}</td>
                          <td className="py-2 pr-2">
                            <input value={r.name} onChange={(e) => upQuickRow(r.id, { name: e.target.value })}
                              placeholder="Product name"
                              className="w-full min-w-[160px] px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-600" />
                            <div className="flex items-center justify-between gap-2 mt-1">
                              <button
                                type="button"
                                onClick={() => setOcrTarget(r.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                              >
                                <ScanText size={12} /> Read name
                              </button>
                            </div>
                            {quickRowErrors[r.id] && (
                              <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 mt-1 max-w-[240px]">{quickRowErrors[r.id]}</p>
                            )}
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
                              <option value="">No category</option>
                              {categories.filter((c) => c.isActive || c.id === r.categoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </td>
                          <td className="py-2">
                            <button
                              onClick={() => {
                                setQuickRows((rows) => rows.filter((x) => x.id !== r.id));
                                setQuickRowErrors((errs) => { const n = { ...errs }; delete n[r.id]; return n; });
                              }}
                              disabled={quickSaving}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-lg disabled:opacity-50" aria-label="Remove row">
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(quickBanner || formError) && (
                <div className={`p-3 rounded-xl border text-xs sm:text-sm font-medium whitespace-pre-line ${
                  quickBanner ? (quickBannerTone === 'error'
                    ? 'bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    : 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200')
                    : 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                }`}>
                  {quickBanner || formError}
                  {!quickBanner && quickFound && (
                    <button type="button" onClick={() => { const p = quickFound; setQuickFound(null); setShowQuickTable(false); openModal(p); }}
                      className="ml-2 px-2 py-1 rounded-lg bg-amber-600 text-white font-semibold">Open product</button>
                  )}
                </div>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-end gap-2">
              <button onClick={() => { setQuickRows([]); setQuickRowErrors({}); setQuickBanner(''); }} disabled={quickSaving}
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
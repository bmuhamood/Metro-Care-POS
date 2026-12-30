import React, { useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, Image, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, Picker, SectionTitle, Empty, Badge, SearchBar, FilterChips, PageHeader, InfoBanner, Divider } from '../ui';
import { formatCurrency } from '../lib/format';
import { api, uid, Product, Category, Supplier } from '../lib/api';
import { scanBarcode, startBatchScan } from '../lib/barcodeScanner';
import { barcodesMatch, isSkuConflictError, normalizeBarcode } from '../lib/barcodeProtocol';
import { generateUniqueSku } from '../lib/sku';
import OcrNameModal from '../components/OcrNameModal';
import {
  IMPORT_COLUMNS, IMPORT_TEMPLATE_CSV, IMPORT_UNITS_HELP,
  ParsedProductRow, parseProductRows, readProductSheet,
} from '../lib/productImport';

const BASE_UNITS = ['piece', 'kg', 'g', 'l', 'ml', 'm', 'cm'];
const KG_PRESETS = [
  { id: 'quarter-kg', label: 'Quarter KG', factorToBase: 0.25 },
  { id: 'half-kg', label: 'Half KG', factorToBase: 0.5 },
  { id: 'three-quarter-kg', label: 'Three-quarter KG', factorToBase: 0.75 },
  { id: '1-kg', label: '1 KG', factorToBase: 1 },
  { id: '1-5-kg', label: '1.5 KG', factorToBase: 1.5 },
  { id: '2-kg', label: '2 KG', factorToBase: 2 },
  { id: '5-kg', label: '5 KG', factorToBase: 5 },
  { id: '10-kg', label: '10 KG', factorToBase: 10 },
];

type Filter = 'all' | 'in_stock' | 'low' | 'active' | 'inactive';

type ScanRow = {
  id: string;
  barcode: string;
  sku: string;
  name: string;
  buyingPrice: string;
  sellingPrice: string;
  stockQty: string;
  categoryId: string;
};

import { useT } from '../lib/i18n';
export default function ProductsScreen() {
  
  const t = useT();const { data, getStock, saveProduct, addStockToProduct, catchErr, toast, refresh } = useApp();
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [catId, setCatId] = useState('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const [image, setImage] = useState<{ uri: string; name: string; mimeType?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [pkgCode, setPkgCode] = useState('');
  const [pkgUnitId, setPkgUnitId] = useState('');
  const [pkgBusy, setPkgBusy] = useState(false);
  const [stockQty, setStockQty] = useState('');
  const [stockBranchId, setStockBranchId] = useState('');
  const [stockBusy, setStockBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importRows, setImportRows] = useState<ParsedProductRow[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importResult, setImportResult] = useState<{ ok: number; failed: string[]; warnings: string[] } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [scanBatchOpen, setScanBatchOpen] = useState(false);
  const [scanRows, setScanRows] = useState<ScanRow[]>([]);
  const [scanFound, setScanFound] = useState<Product | null>(null);
  const [scanBatchBusy, setScanBatchBusy] = useState(false);
  const [scanSheetOpen, setScanSheetOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [scanBanner, setScanBanner] = useState('');
  const [scanBannerTone, setScanBannerTone] = useState<'error' | 'warn'>('error');
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [ocrTarget, setOcrTarget] = useState<'form' | string | null>(null);
  const [rowScanBusyId, setRowScanBusyId] = useState<string | null>(null);
  const skuAutoRef = useRef(true);
  const scanRowsRef = useRef<ScanRow[]>([]);
  scanRowsRef.current = scanRows;

  const findProductByCode = (code: string): Product | undefined => {
    const norm = normalizeBarcode(code) || code.trim();
    if (!norm) return undefined;
    const pkgHit = data.productBarcodes.find((b) => barcodesMatch(b.barcode, norm));
    if (pkgHit) return data.products.find((p) => p.id === pkgHit.productId);
    const key = norm.toLowerCase();
    return data.products.find((p) =>
      (!!p.barcode && barcodesMatch(p.barcode, norm)) || p.sku.trim().toLowerCase() === key
    );
  };

  const scanInto = async (target: 'barcode' | 'pkg') => {
    setScanning(true);
    try {
      const code = normalizeBarcode(await scanBarcode()) || '';
      if (code) {
        if (target === 'barcode') {
          const matched = findProductByCode(code);
          if (matched && matched.id !== editing) {
            setScanFound(matched);
            setFormError(`Barcode belongs to ${matched.name} (SKU ${matched.sku}). Its SKU is preserved. Open it to edit, or scan a different barcode.`);
            toast(`Barcode belongs to ${matched.name} (SKU ${matched.sku}).`, 'warning');
            return;
          }
          setScanFound(null);
          setFormError('');
          fp('barcode', code);
        } else setPkgCode(code);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not scan barcode. Allow camera permission and try again.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const scanRowBarcode = async (rowId: string) => {
    setRowScanBusyId(rowId);
    try {
      const code = normalizeBarcode(await scanBarcode()) || '';
      if (!code) return;
      const matched = findProductByCode(code);
      if (matched) {
        setScanFound(matched);
        setScanBannerTone('error');
        setScanBanner(`Barcode ${code} already belongs to "${matched.name}" (SKU ${matched.sku}). Open it from the main list instead of creating a duplicate.`);
        return;
      }
      const dupRow = scanRowsRef.current.find((r) => r.id !== rowId && barcodesMatch(r.barcode, code));
      if (dupRow) {
        setScanBannerTone('error');
        setScanBanner(`Barcode ${code} is already in another row of this list.`);
        return;
      }
      upScanRow(rowId, { barcode: code });
      setScanBanner('');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not scan barcode.', 'error');
    } finally {
      setRowScanBusyId(null);
    }
  };

  const upScanRow = (id: string, patch: Partial<ScanRow>) => {
    setRowErrors((errs) => {
      if (!errs[id]) return errs;
      const next = { ...errs };
      delete next[id];
      return next;
    });
    setScanRows((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleBatchCode = (raw: string) => {
    const code = normalizeBarcode(raw);
    if (!code) return;
    const matched = findProductByCode(code);
    if (matched) {
      setScanFound(matched);
      setScanBannerTone('warn');
      setScanBanner(`Already saved: "${matched.name}" (SKU ${matched.sku}). Open it to edit or add stock.`);
      toast(`Already saved: ${matched.name} (SKU ${matched.sku})`, 'warning');
      return;
    }
    setScanFound(null);
    const current = scanRowsRef.current;
    if (current.some((r) => barcodesMatch(r.barcode, code))) {
      setScanBannerTone('warn');
      setScanBanner(`Barcode ${code} is already in this list.`);
      toast('Barcode already scanned', 'warning');
      return;
    }
    const used = [...data.products.map((p) => p.sku), ...current.map((r) => r.sku)];
    const last = current[current.length - 1];
    const next: ScanRow = {
      id: uid('scan'),
      barcode: code,
      sku: generateUniqueSku(used),
      name: '',
      buyingPrice: last?.buyingPrice ?? '',
      sellingPrice: last?.sellingPrice ?? '',
      stockQty: '',
      categoryId: last?.categoryId || catOptions[0]?.value || '',
    };
    setScanRows((rows) => (rows.some((r) => barcodesMatch(r.barcode, code)) ? rows : [...rows, next]));
    toast(`Scanned ${code} — fill the name and prices`, 'success');
  };

  const closeQuickScan = () => {
    setScanBatchOpen(false);
    setScanSheetOpen(true);
  };

  const startQuickScan = async () => {
    setScanBatchOpen(true);
    try {
      await startBatchScan(handleBatchCode, closeQuickScan);
    } catch (e) {
      setScanBatchOpen(false);
      toast(e instanceof Error ? e.message : 'Could not open the camera scanner.', 'error');
    }
  };

  const saveScanRows = async () => {
    const ready = scanRows.filter((r) => String(r.name || '').trim());
    setScanBanner('');
    if (!ready.length) {
      setScanBannerTone('error');
      setScanBanner('Enter a product name for at least one scanned item before saving.');
      toast('Enter a product name for at least one scanned item', 'warning');
      return;
    }
    setScanBatchBusy(true);
    const seenSku = new Set(data.products.map((p) => p.sku.toLowerCase()));
    const existingCodes = [
      ...data.products.map((p) => p.barcode).filter(Boolean),
      ...data.productBarcodes.map((b) => b.barcode).filter(Boolean),
    ];
    const seenName = new Set(data.products.map((p) => p.name.toLowerCase()));
    const errs: Record<string, string> = {};
    const failed: string[] = [];
    const warnings: string[] = [];
    const succeededIds = new Set<string>();
    let ok = 0;
    const branch = data.branches.find((b) => b.id === defaultBranchId()) || data.branches[0];
    for (const r of ready) {
      const name = String(r.name).trim();
      const code = normalizeBarcode(r.barcode) || r.barcode.trim();
      let sku = String(r.sku || '').trim() || generateUniqueSku(seenSku);
      if (!code) {
        errs[r.id] = 'Barcode is missing. Scan the barcode again.';
        failed.push(`${name || 'Item'}: missing barcode`);
        continue;
      }
      if (seenSku.has(sku.toLowerCase()) || existingCodes.some((b) => barcodesMatch(b, code)) || seenName.has(name.toLowerCase())) {
        const msg = 'Duplicate name, SKU or barcode — change it or open the existing product.';
        errs[r.id] = msg;
        failed.push(`${code}: duplicate`);
        continue;
      }
      let productSaved = false;
      try {
        let product: Product = {
          id: uid('prod'),
          name, sku, barcode: code,
          categoryId: r.categoryId || '', supplierId: '', description: '',
          buyingPrice: Number(r.buyingPrice) || 0,
          sellingPrice: Number(r.sellingPrice) || 0,
          vatPercent: s.taxRate, minimumStock: s.lowStockThreshold,
          isActive: true, createdAt: new Date().toISOString(), baseUnit: 'piece',
          sellingUnits: [], purchaseUnits: [],
        };
        let saveWarning: string | null = null;
        for (let attempt = 0; ; attempt++) {
          try {
            saveWarning = await saveProduct(product);
            break;
          } catch (saveErr) {
            // Fast-scan rows use auto SKUs; regenerate once on a rare cross-device SKU collision.
            if (attempt === 0 && isSkuConflictError(saveErr)) {
              sku = generateUniqueSku([...seenSku, sku]);
              product = { ...product, sku };
              upScanRow(r.id, { sku });
              continue;
            }
            throw saveErr;
          }
        }
        productSaved = true;
        succeededIds.add(r.id);
        seenSku.add(sku.toLowerCase());
        existingCodes.push(code);
        seenName.add(name.toLowerCase());
        ok++;
        if (saveWarning) warnings.push(`${name}: ${saveWarning}`);
        const qty = Number(r.stockQty);
        if (qty > 0 && branch) {
          try {
            await addStockToProduct(product.id, qty, branch.id, 'Initial stock from fast camera entry');
          } catch (stockErr) {
            warnings.push(`${name}: product was saved, but initial stock failed (${stockErr instanceof Error ? stockErr.message : 'error'}). Open Edit product to add stock.`);
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Save failed. Please try again.';
        if (productSaved) {
          warnings.push(`${name}: ${msg}`);
        } else {
          errs[r.id] = msg;
          failed.push(`${code}: ${msg}`);
        }
      }
    }
    try { await refresh(); } catch {}
    setScanRows((rows) => rows.filter((r) => !succeededIds.has(r.id)));
    setRowErrors(errs);
    const bannerParts: string[] = [];
    if (failed.length) bannerParts.push(`${failed.length} item(s) not saved — fix the highlighted rows and save again:\n${failed.slice(0, 5).join('\n')}`);
    if (warnings.length) bannerParts.push(warnings.slice(0, 5).join('\n'));
    setScanBannerTone(failed.length ? 'error' : 'warn');
    setScanBanner(bannerParts.join('\n\n'));
    setScanBatchBusy(false);
    toast(ok ? `Saved ${ok} product${ok === 1 ? '' : 's'}${failed.length ? `, ${failed.length} not saved` : ''}` : 'Nothing saved — check the errors below', ok && !failed.length ? 'success' : 'warning');
  };

  const list = useMemo(() => data.products
    .filter((p) => {
      const q = search.trim().toLowerCase();
      const matchQ = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        data.productBarcodes.some((b) => b.productId === p.id && b.barcode.toLowerCase().includes(q));
      const stock = getStock(p.id);
      const matchFilter =
        filter === 'all' ? true :
        filter === 'in_stock' ? stock > 0 :
        filter === 'low' ? stock <= p.minimumStock :
        filter === 'active' ? p.isActive : !p.isActive;
      const matchCat = catId === 'all' || p.categoryId === catId;
      return matchQ && matchFilter && matchCat;
    })
    .sort((a, b) => a.name.localeCompare(b.name)), [data.products, data.productBarcodes, data.categories, search, filter, catId, getStock]);

  const defaultBranchId = () => data.branches.find((b) => b.id === (data.settings as any).defaultBranchId)?.id || data.branches[0]?.id || '';
  const reset = () => {
    setOpen(false); setEditing(null); setForm({}); setImage(null); setPkgCode(''); setPkgUnitId('');
    setStockQty(''); setStockBranchId(''); setScanFound(null); setFormError('');
  };
  const openNew = () => {
    setEditing(null);
    setFormError('');
    skuAutoRef.current = true;
    setForm({ id: uid('prod'), isActive: true, sku: generateUniqueSku(data.products.map((p) => p.sku)), baseUnit: 'piece', sellingUnits: [], purchaseUnits: [], vatPercent: s.taxRate, minimumStock: s.lowStockThreshold, sellingPrice: '', buyingPrice: '', categoryId: '' });
    setImage(null); setPkgCode(''); setStockQty(''); setStockBranchId(defaultBranchId()); setOpen(true);
  };
  const openEdit = (p: Product) => {
    setEditing(p.id);
    setFormError('');
    skuAutoRef.current = false;
    setForm({ ...p, baseUnit: p.baseUnit || 'piece', sellingUnits: p.sellingUnits || [], purchaseUnits: p.purchaseUnits || [] });
    setImage(null); setPkgCode(''); setStockQty(''); setStockBranchId(defaultBranchId()); setOpen(true);
  };
  const fp = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  const sellingUnits: any[] = form.sellingUnits || [];
  const purchaseUnits: any[] = form.purchaseUnits || [];
  const setSelling = (v: any[]) => fp('sellingUnits', v);
  const setPurchase = (v: any[]) => fp('purchaseUnits', v);
  const upSell = (i: number, patch: any) => setSelling(sellingUnits.map((u, idx) => idx === i ? { ...u, ...patch } : u));
  const upBuy = (i: number, patch: any) => setPurchase(purchaseUnits.map((u, idx) => idx === i ? { ...u, ...patch } : u));

  const pickImage = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true });
      if (!res.canceled && res.assets[0]) {
        const a = res.assets[0];
        setImage({ uri: a.uri, name: a.fileName || 'product.jpg', mimeType: a.mimeType });
      }
    } catch (e) {
      catchErr(e, 'Could not open the photo library');
    }
  };

  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) { toast('Camera permission is needed to take a product photo. Allow it in phone Settings.', 'error'); return; }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, allowsEditing: true });
      if (!res.canceled && res.assets[0]) {
        const a = res.assets[0];
        setImage({ uri: a.uri, name: a.fileName || `product-${Date.now()}.jpg`, mimeType: a.mimeType || 'image/jpeg' });
      }
    } catch (e) {
      catchErr(e, 'Could not open the camera');
    }
  };

  const save = async (withStock = false) => {
    setFormError('');
    if (!String(form.name || '').trim()) {
      setFormError('Product name is required.');
      toast('Product name is required', 'error');
      return;
    }
    const pid = editing || form.id || uid('prod');
    const existingSku = editing ? (data.products.find((p) => p.id === editing)?.sku || '') : '';
    let sku = String(form.sku || '').trim() || existingSku || generateUniqueSku(data.products.map((p) => p.sku));
    const barcode = normalizeBarcode(form.barcode) || String(form.barcode || '').trim();
    if (data.products.some((p) => p.id !== pid && p.sku.trim().toLowerCase() === sku.toLowerCase())) {
      const msg = `SKU "${sku}" is already used by another product. Change the SKU and try again.`;
      setFormError(msg);
      toast(msg, 'error');
      return;
    }
    if (barcode) {
      const codeOwner = data.products.find((p) => p.id !== pid && !!p.barcode && barcodesMatch(p.barcode, barcode));
      const pkgOwner = data.productBarcodes.find((b) => b.productId !== pid && barcodesMatch(b.barcode, barcode));
      const owner = codeOwner || (pkgOwner ? data.products.find((p) => p.id === pkgOwner.productId) : undefined);
      if (owner) {
        setScanFound(owner);
        const msg = `Barcode "${barcode}" already belongs to ${owner.name} (SKU ${owner.sku}). Open that product to edit it, or use a different barcode.`;
        setFormError(msg);
        toast(msg, 'warning');
        return;
      }
    }
    // Validate stock inputs BEFORE saving the product so we never half-create a product.
    if (withStock) {
      const qty = Number(stockQty);
      if (!(qty > 0)) { setFormError('Enter an initial stock quantity greater than zero.'); toast('Enter an initial stock quantity greater than zero', 'error'); return; }
      if (!stockBranchId) { setFormError('Choose the branch for initial stock.'); toast('Choose the branch for initial stock', 'error'); return; }
    }
    setBusy(true);
    let productSaved = false;
    try {
      let product: Product = {
        id: pid,
        name: String(form.name).trim(),
        sku,
        barcode, categoryId: form.categoryId || '', supplierId: form.supplierId || '',
        description: form.description || '', buyingPrice: Number(form.buyingPrice) || 0,
        sellingPrice: Number(form.sellingPrice) || 0, vatPercent: Number(form.vatPercent) || 0,
        minimumStock: Number(form.minimumStock) || 0, expiryDate: form.expiryDate || undefined,
        imageUrl: form.imageUrl || undefined, isActive: form.isActive !== false,
        createdAt: form.createdAt || new Date().toISOString(),
        baseUnit: form.baseUnit || 'piece',
        sellingUnits: sellingUnits.filter((u) => String(u.label || '').trim()).map((u) => ({
          id: String(u.id || uid('u')),
          label: String(u.label).trim(),
          factorToBase: Number(u.factorToBase) > 0 ? Number(u.factorToBase) : 1,
          ...(u.price !== '' && u.price != null && Number(u.price) > 0 ? { price: Number(u.price) } : {}),
        })),
        purchaseUnits: purchaseUnits.filter((u) => String(u.label || '').trim()).map((u) => ({
          id: String(u.id || uid('p')),
          label: String(u.label).trim(),
          factorToBase: Number(u.factorToBase) > 0 ? Number(u.factorToBase) : 1,
        })),
      };
      let saveWarning: string | null = null;
      for (let attempt = 0; ; attempt++) {
        try {
          saveWarning = await saveProduct(product, image || undefined);
          break;
        } catch (saveErr) {
          if (!editing && attempt === 0 && skuAutoRef.current && isSkuConflictError(saveErr)) {
            sku = generateUniqueSku([...data.products.map((p) => p.sku), sku]);
            product = { ...product, sku };
            setForm((f: any) => ({ ...f, sku }));
            continue;
          }
          throw saveErr;
        }
      }
      productSaved = true;
      if (withStock) {
        await addStockToProduct(product.id, Number(stockQty), stockBranchId, 'Initial stock on product creation');
      }
      if (saveWarning) {
        // Product is safely on the server; keep form open in edit mode so retry never duplicates it.
        setEditing(pid);
        setForm((f: any) => ({ ...f, id: pid, sku, barcode }));
        setStockQty('');
        setFormError(saveWarning);
        toast(`${product.name} saved, but some details need attention`, 'warning');
      } else if (withStock) {
        toast(`${product.name} saved with ${stockQty} in stock`, 'success');
        reset();
      } else {
        toast(`${product.name} saved`, 'success');
        reset();
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not save product. Please try again.';
      if (productSaved) {
        // Product is on the server; only stock failed. Switch to edit mode so retry never duplicates the product.
        setEditing(pid);
        setForm((f: any) => ({ ...f, id: pid, sku, barcode }));
        setStockQty('');
        setFormError(`Product "${String(form.name).trim()}" was saved, but adding stock failed: ${msg}\nUse the "Add stock" button below to add the stock without re-creating the product.`);
        toast('Product saved, but stock could not be added', 'warning');
      } else {
        setFormError(msg);
        toast(msg, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const submitStock = async () => {
    if (!editing) return;
    const qty = Number(stockQty);
    if (!(qty > 0)) { toast('Enter a quantity greater than zero'); return; }
    if (!stockBranchId) { toast('Choose a branch for this stock'); return; }
    setStockBusy(true);
    try {
      await addStockToProduct(editing, qty, stockBranchId, 'Stock added from product form');
      toast(`Added ${qty} ${(form.baseUnit || 'unit') + (qty === 1 ? '' : 's')} to stock`, 'success');
      setStockQty('');
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not add stock');
      catchErr(e, 'Could not add stock');
    } finally {
      setStockBusy(false);
    }
  };

  const downloadTemplate = async () => {
    try {
      const path = `${FileSystem.cacheDirectory || ''}metro-care-products-template.csv`;
      await FileSystem.writeAsStringAsync(path, '\uFEFF' + IMPORT_TEMPLATE_CSV, { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(path, { mimeType: 'text/csv', dialogTitle: 'Product import template' });
      else toast('Template saved to device cache: ' + path, 'success');
    } catch (e) {
      catchErr(e, 'Could not share template');
    }
  };

  const pickImportFile = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setImportFileName(asset.name || 'products');
      setImportResult(null);
      const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
      const sheet = readProductSheet(base64, asset.name || 'products');
      if (sheet.error) { toast(sheet.error, 'error'); setImportRows([]); return; }
      const defaultBranch = data.branches.find((b) => b.id === defaultBranchId())?.name || data.branches[0]?.name || '';
      setImportRows(parseProductRows(sheet.rows, defaultBranch, s.taxRate));
    } catch (e) {
      catchErr(e, 'Could not read the selected file');
    }
  };

  const runBulkImport = async () => {
    const valid = importRows.filter((r) => r.rowNumber > 0 && r.errors.length === 0);
    if (!valid.length) return;
    setImportBusy(true);
    const failed: string[] = [];
    const warnings: string[] = [];
    let ok = 0;
    const catMap = new Map(data.categories.map((c) => [c.name.trim().toLowerCase(), c]));
    const supMap = new Map(data.suppliers.map((x) => [x.name.trim().toLowerCase(), x]));
    const branchMap = new Map(data.branches.map((b) => [b.name.trim().toLowerCase(), b]));
    const seenSku = new Set(data.products.map((p) => p.sku.trim().toLowerCase()));
    const seenName = new Set(data.products.map((p) => p.name.trim().toLowerCase()));

    for (const r of valid) {
      let productSaved = false;
      try {
        const sku = r.sku || generateUniqueSku(seenSku);
        if (seenSku.has(sku.toLowerCase()) || seenName.has(r.name.toLowerCase())) {
          failed.push(`Row ${r.rowNumber}: "${r.name}" skipped — duplicate SKU or name`);
          continue;
        }
        let categoryId = '';
        if (r.categoryName) {
          const key = r.categoryName.toLowerCase();
          let cat: Category | undefined = catMap.get(key);
          if (!cat) {
            cat = { id: uid('cat'), name: r.categoryName, description: '', isActive: true };
            await api.saveCategory(cat);
            catMap.set(key, cat);
          }
          categoryId = cat.id;
        }
        let supplierId = '';
        if (r.supplierName) {
          const key = r.supplierName.toLowerCase();
          let sup: Supplier | undefined = supMap.get(key);
          if (!sup) {
            sup = { id: uid('sup'), name: r.supplierName, contactPerson: '', phone: '', email: '', address: '', isActive: true, createdAt: new Date().toISOString() };
            await api.saveSupplier(sup);
            supMap.set(key, sup);
          }
          supplierId = sup.id;
        }
        const product: Product = {
          id: uid('prod'), name: r.name, sku, barcode: normalizeBarcode(r.barcode) || r.barcode,
          categoryId, supplierId, description: r.description,
          buyingPrice: r.buyingPrice, sellingPrice: r.sellingPrice,
          vatPercent: r.vatPercent, minimumStock: r.minimumStock,
          expiryDate: r.expiryDate, imageUrl: r.imageUrl, isActive: r.isActive,
          createdAt: new Date().toISOString(), baseUnit: r.baseUnit,
          sellingUnits: r.sellingUnits, purchaseUnits: r.purchaseUnits,
        };
        const saveWarning = await saveProduct(product);
        productSaved = true;
        if (saveWarning) warnings.push(`Row ${r.rowNumber} (${r.name}): ${saveWarning}`);
        if (r.initialStock > 0) {
          const branch = branchMap.get(r.branchName.toLowerCase()) || data.branches.find((b) => b.id === defaultBranchId()) || data.branches[0];
          if (!branch) throw new Error('No branch available for initial stock');
          await addStockToProduct(product.id, r.initialStock, branch.id, 'Initial stock on bulk product import');
        }
        seenSku.add(sku.toLowerCase()); seenName.add(r.name.toLowerCase());
        ok++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Import failed';
        if (productSaved) {
          warnings.push(`Row ${r.rowNumber} (${r.name}): product was saved, but initial stock failed (${msg}). Add stock from the product list.`);
          ok++;
        } else {
          failed.push(`Row ${r.rowNumber}: ${msg}`);
        }
      }
    }
    try { await refresh(); } catch {}
    setImportResult({ ok, failed, warnings });
    setImportBusy(false);
    if (ok > 0) toast(`Imported ${ok} product${ok === 1 ? '' : 's'}`, failed.length ? 'warning' : 'success');
  };

  const pkgRows = editing ? data.productBarcodes.filter((b) => b.productId === editing) : [];
  const unitOptions = sellingUnits.length
    ? sellingUnits.map((u: any) => ({ label: u.label, value: u.id }))
    : [{ label: (form.baseUnit || 'piece').toUpperCase() + ' (base)', value: 'base' }];

  const addPackageBarcode = async () => {
    const code = normalizeBarcode(pkgCode) || pkgCode.trim();
    if (!code || !editing) return;
    if (barcodesMatch(code, form.barcode)) { toast('This is already the primary barcode.'); return; }
    if (pkgRows.some((b) => barcodesMatch(b.barcode, code))) { toast('This package barcode is already added.'); return; }
    const otherOwner = data.products.find((p) => p.id !== editing && !!p.barcode && barcodesMatch(p.barcode, code));
    const otherPkg = data.productBarcodes.find((b) => b.productId !== editing && barcodesMatch(b.barcode, code));
    const owner = otherOwner || (otherPkg ? data.products.find((p) => p.id === otherPkg.productId) : undefined);
    if (owner) {
      toast(`Barcode ${code} already belongs to ${owner.name}. Open that product instead.`, 'warning');
      return;
    }
    setPkgBusy(true);
    try {
      const unit = sellingUnits.find((u: any) => u.id === pkgUnitId) || sellingUnits[0];
      await api.saveProductBarcode({
        productId: editing, barcode: code,
        unitId: unit ? unit.id : undefined,
        unitLabel: unit ? unit.label : undefined,
      });
      setPkgCode('');
      await refresh();
      toast('Package barcode saved. It will add this product at the till.', 'success');
    } catch (e) {
      catchErr(e, 'Could not save package barcode');
    } finally {
      setPkgBusy(false);
    }
  };
  const removePackageBarcode = async (id: string) => {
    try { await api.deleteProductBarcode(id); await refresh(); }
    catch (e) { catchErr(e, 'Could not remove barcode'); }
  };

  const catOptions = data.categories.map((c) => ({ label: c.name, value: c.id }));
  const supOptions = data.suppliers.map((x) => ({ label: x.name, value: x.id }));
  const filters = [
    { id: 'all' as const, label: t('all') },
    { id: 'in_stock' as const, label: 'In stock' },
    { id: 'low' as const, label: 'Low stock' },
    { id: 'active' as const, label: 'Active' },
    { id: 'inactive' as const, label: 'Inactive' },
  ];

  return (
    <Screen>
      <PageHeader title={t('products')} subtitle={`${data.products.length} products • barcode, units and package prices`} right={
        <Row>
          <Button label="Import" variant="outline" icon="document-outline" onPress={() => { setImportRows([]); setImportResult(null); setShowImport(true); }} style={{ marginRight: 8, paddingHorizontal: 12 }} />
          <Button label={t('add')} variant="outline" icon="add" onPress={openNew} style={{ paddingHorizontal: 12 }} />
        </Row>
      } />
      <SearchBar value={search} onChange={setSearch} placeholder="Search name, SKU or barcode..." />
      <FilterChips items={filters} value={filter} onChange={setFilter} />
      <Picker label="Category" value={catId} options={[{ label: 'All categories', value: 'all' }, ...catOptions]} onChange={setCatId} />

      <Card style={{ marginBottom: 12, backgroundColor: colors.primarySoft }}>
        <Button label="Fast scan entry (camera)" variant="success" icon="scan-outline" onPress={startQuickScan} />
        <Text style={{ color: colors.sub, fontSize: 12, marginTop: 8, lineHeight: 18 }}>
          Point the camera at barcodes one after another. The camera stays on and fills each barcode and SKU automatically. Scanning works even with very low internet — save when you are ready.
        </Text>
        {scanFound ? (
          <View style={{ marginTop: 10, backgroundColor: colors.bg, borderRadius: 10, padding: 10 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>
              Already saved: {scanFound.name} (SKU {scanFound.sku})
            </Text>
            <Button label="Open this product" variant="outline" icon="create-outline" onPress={() => { setScanFound(null); openEdit(scanFound); }} style={{ marginTop: 8 }} />
          </View>
        ) : null}
        {scanRows.length > 0 ? (
          <Button label={`Review ${scanRows.length} scanned product${scanRows.length === 1 ? '' : 's'}`}
            variant="outline" icon="list-outline" onPress={() => setScanSheetOpen(true)} style={{ marginTop: 10 }} />
        ) : null}
      </Card>

      <SectionTitle title={`Results (${list.length})`} />
      {list.length === 0 ? <Empty text="No products match your search or filters" icon="cube-outline" /> : null}
      {list.map((p) => {
        const stock = getStock(p.id);
        const low = stock <= p.minimumStock;
        return (
          <Card key={p.id} style={{ padding: 12 }}>
            <Row>
              {p.imageUrl ? (
                <Image source={{ uri: p.imageUrl }} style={{ width: 52, height: 52, borderRadius: 10, marginRight: 12 }} resizeMode="cover" />
              ) : (
                <View style={{ width: 52, height: 52, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                  <Ionicons name="cube" size={24} color={colors.primary} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={{ fontWeight: '700', color: colors.text, fontSize: 15 }} numberOfLines={1}>{p.name}</Text>
                  <Badge label={stock <= 0 ? 'Out' : low ? `${stock} left` : 'In stock'} color={low ? colors.danger : colors.primary} soft />
                </Row>
                <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>
                  {p.sku} • {formatCurrency(p.sellingPrice, s)} / {p.baseUnit || 'piece'}
                </Text>
                <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ fontSize: 12, color: p.isActive ? colors.text : colors.muted, fontWeight: '600' }}>
                      Qty {stock}
                    </Text>
                    {(p.sellingUnits?.length || 0) > 0 ? <Badge label={`${p.sellingUnits!.length} units`} color={colors.primary} soft /> : null}
                  </View>
                  <Pressable onPress={() => openEdit(p)} hitSlop={10}>
                    <Ionicons name="create-outline" size={20} color={colors.primary} />
                  </Pressable>
                </Row>
              </View>
            </Row>
          </Card>
        );
      })}

      <Sheet visible={open} title={editing ? 'Edit product' : 'New product'} onClose={reset}>
        <Card style={{ borderWidth: 0, padding: 0 }}>
          {formError ? (
            <View style={{
              backgroundColor: /was saved|already saved|product saved/i.test(formError) ? colors.warningSoft : colors.dangerSoft,
              borderColor: /was saved|already saved|product saved/i.test(formError) ? colors.warning : colors.danger,
              borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10, flexDirection: 'row', alignItems: 'flex-start',
            }}>
              <Ionicons name={/was saved|already saved|product saved/i.test(formError) ? 'checkmark-circle' : 'alert-circle'} size={18} color={/was saved|already saved|product saved/i.test(formError) ? colors.warning : colors.danger} style={{ marginRight: 8, marginTop: 1 }} />
              <Text style={{ flex: 1, color: /was saved|already saved|product saved/i.test(formError) ? colors.text : colors.danger, fontSize: 13, fontWeight: '600', lineHeight: 18 }}>{formError}</Text>
            </View>
          ) : null}
          <Row>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Button label="Take photo" variant="primary" icon="camera-outline" onPress={takePhoto} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Choose image" variant="outline" icon="image-outline" onPress={pickImage} />
            </View>
          </Row>
          {(image || form.imageUrl) ? (
            <Row style={{ marginTop: 10 }}>
              <Image source={{ uri: image?.uri || form.imageUrl }} style={{ width: 64, height: 64, borderRadius: 10 }} resizeMode="cover" />
              <Pressable onPress={() => { setImage(null); fp('imageUrl', undefined); }} style={{ marginLeft: 12 }}>
                <Text style={{ color: colors.danger }}>Remove image</Text>
              </Pressable>
            </Row>
          ) : null}
          <Input label="Name *" placeholder="Type or read from label" value={form.name || ''} onChangeText={(t) => { setFormError(''); fp('name', t); }} />
          <Button label="Read name with camera" variant="outline" icon="text-outline" onPress={() => setOcrTarget('form')} style={{ marginTop: -4, marginBottom: 8 }} />
          <Row>
            <View style={{ flex: 1, marginRight: 8 }}><Input label="SKU" value={form.sku || ''} onChangeText={(t) => { skuAutoRef.current = false; fp('sku', t); }} /></View>
            <View style={{ flex: 1 }}>
              <Input label="Barcode" placeholder="Scan or type" value={form.barcode || ''} onChangeText={(t) => fp('barcode', t)} />
              <Button label={scanning ? 'Scanning...' : 'Scan barcode'} variant="outline" icon="scan-outline" loading={scanning} onPress={() => scanInto('barcode')} style={{ marginTop: 6 }} />
            </View>
          </Row>
          {scanFound ? (
            <Button label={`Open existing: ${scanFound.name}`} variant="outline" icon="create-outline"
              onPress={() => { const found = scanFound; setScanFound(null); openEdit(found); }} style={{ marginBottom: 8 }} />
          ) : null}
          <Picker label="Category" value={form.categoryId || ''} options={[{ label: 'No category', value: '' }, ...catOptions]} onChange={(v) => fp('categoryId', v)} />
          <Picker label="Supplier" value={form.supplierId || ''} options={[{ label: 'No supplier', value: '' }, ...supOptions]} onChange={(v) => fp('supplierId', v)} />
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flex: 1, marginRight: 8 }}><Input label="Buying price" keyboardType="numeric" value={String(form.buyingPrice ?? '')} onChangeText={(t) => fp('buyingPrice', t)} /></View>
            <View style={{ flex: 1 }}><Input label="Selling price *" keyboardType="numeric" value={String(form.sellingPrice ?? '')} onChangeText={(t) => fp('sellingPrice', t)} /></View>
          </View>
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flex: 1, marginRight: 8 }}><Input label="VAT %" keyboardType="numeric" value={String(form.vatPercent ?? '')} onChangeText={(t) => fp('vatPercent', t)} /></View>
            <View style={{ flex: 1 }}><Input label="Min stock" keyboardType="numeric" value={String(form.minimumStock ?? '')} onChangeText={(t) => fp('minimumStock', t)} /></View>
          </View>

          <Divider />
          <OcrNameModal
            visible={ocrTarget === 'form'}
            currentName={String(form.name || '')}
            onClose={() => setOcrTarget(null)}
            onPick={(name) => { setFormError(''); fp('name', name); }}
          />
          <InfoBanner tone="info" text="Stock is always counted in the base unit. Selling units are the buttons cashiers tap at the till (e.g. Half KG, Carton of 12)." />
          <Picker label="Stock is counted in" value={form.baseUnit || 'piece'}
            options={BASE_UNITS.map((u) => ({ label: u === 'piece' ? 'Pieces' : u.toUpperCase(), value: u }))}
            onChange={(v) => fp('baseUnit', v)} />

          <SectionTitle title="Selling units" action={
            <Row>
              {form.baseUnit === 'kg' ? (
                <Pressable onPress={() => {
                  const have = new Set(sellingUnits.map((u) => u.id));
                  setSelling([...sellingUnits, ...KG_PRESETS.filter((p) => !have.has(p.id))]);
                }} style={{ marginRight: 8 }}>
                  <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>+ KG presets</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => setSelling([...sellingUnits, { id: uid('u'), label: '', factorToBase: 1 }])}>
                <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>+ Add unit</Text>
              </Pressable>
            </Row>
          } />
          {sellingUnits.map((u, i) => (
            <Card key={u.id + i} style={{ padding: 10, marginBottom: 8 }}>
              <Row>
                <View style={{ flex: 2, marginRight: 6 }}>
                  <Input label="Button label" placeholder="e.g. Half KG" value={String(u.label || '')} onChangeText={(t) => upSell(i, { label: t })} />
                </View>
                <Pressable onPress={() => setSelling(sellingUnits.filter((_, idx) => idx !== i))} hitSlop={8} style={{ marginTop: 18, marginLeft: 4 }}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </Pressable>
              </Row>
              <Row>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <Input label={`Size in ${(form.baseUnit || 'piece').toUpperCase()}`} keyboardType="decimal-pad" value={String(u.factorToBase ?? '')} onChangeText={(t) => upSell(i, { factorToBase: Number(t) || 0 })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input label="Price (blank = auto)" keyboardType="numeric" value={u.price == null ? '' : String(u.price)} onChangeText={(t) => upSell(i, { price: t === '' ? undefined : Number(t) })} />
                </View>
              </Row>
            </Card>
          ))}

          <SectionTitle title="Buying units" action={
            <Pressable onPress={() => setPurchase([...purchaseUnits, { id: uid('p'), label: '', factorToBase: 1 }])}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>+ Add unit</Text>
            </Pressable>
          } />
          {purchaseUnits.map((u, i) => (
            <Card key={u.id + i} style={{ padding: 10, marginBottom: 8 }}>
              <Row>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <Input label="e.g. Full bag / Carton" value={String(u.label || '')} onChangeText={(t) => upBuy(i, { label: t })} />
                </View>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <Input label={`In ${(form.baseUnit || 'piece').toUpperCase()}`} keyboardType="decimal-pad" value={String(u.factorToBase ?? '')} onChangeText={(t) => upBuy(i, { factorToBase: Number(t) || 0 })} />
                </View>
                <Pressable onPress={() => setPurchase(purchaseUnits.filter((_, idx) => idx !== i))} hitSlop={8} style={{ marginTop: 18 }}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </Pressable>
              </Row>
            </Card>
          ))}

          {editing ? (
            <>
              <Divider />
              <SectionTitle title={`Package barcodes (${pkgRows.length})`} />
              <InfoBanner tone="info" text="Give each sellable pack its own scannable barcode (bottle, carton, bag) mapped to a selling unit." />
              <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <Text style={{ color: colors.sub, fontSize: 12 }}>{form.barcode || 'No primary barcode'}</Text>
                <Text style={{ color: colors.muted, fontSize: 11 }}>Primary (base)</Text>
              </Row>
              {pkgRows.map((b) => (
                <Row key={b.id} style={{ justifyContent: 'space-between', backgroundColor: colors.bg, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 6 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{b.barcode}</Text>
                    <Text style={{ color: colors.sub, fontSize: 11 }}>{b.unitLabel || 'Base unit'}</Text>
                  </View>
                  <Pressable onPress={() => removePackageBarcode(b.id)} hitSlop={8}>
                    <Ionicons name="trash-outline" size={17} color={colors.danger} />
                  </Pressable>
                </Row>
              ))}
              <Input label="Additional package barcode" value={pkgCode} onChangeText={setPkgCode} placeholder="Scan or type" />
              {sellingUnits.length > 0 ? (
                <Picker label="Maps to selling unit" value={pkgUnitId || sellingUnits[0].id}
                  options={unitOptions} onChange={setPkgUnitId} />
              ) : null}
              <Row>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Button label="Scan" variant="outline" icon="scan-outline" loading={scanning} onPress={() => scanInto('pkg')} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label="Add barcode" variant="primary" icon="add" loading={pkgBusy} onPress={addPackageBarcode} />
                </View>
              </Row>
            </>
          ) : null}

          <Divider />
          <SectionTitle title={editing ? 'Add stock now' : 'Initial stock (optional)'} />
          <Row>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Input label={`Quantity in ${(form.baseUnit || 'piece').toUpperCase()}`} placeholder="0" keyboardType="decimal-pad" value={stockQty} onChangeText={setStockQty} />
            </View>
            <View style={{ flex: 1 }}>
              <Picker label="Branch" value={stockBranchId} options={data.branches.map((b) => ({ label: b.name, value: b.id }))} onChange={setStockBranchId} />
            </View>
          </Row>
          {editing ? (
            <Button label={stockBusy ? 'Adding...' : 'Add stock'} variant="success" icon="add-circle-outline" loading={stockBusy} onPress={submitStock} style={{ marginBottom: 8 }} />
          ) : null}
          <Input label="Expiry date (optional)" placeholder="YYYY-MM-DD" value={form.expiryDate || ''} onChangeText={(t) => fp('expiryDate', t)} />
          <Input label="Description" multiline value={form.description || ''} onChangeText={(t) => fp('description', t)} />
          {formError ? (
            <View style={{
              backgroundColor: /was saved|already saved|product saved/i.test(formError) ? colors.warningSoft : colors.dangerSoft,
              borderColor: /was saved|already saved|product saved/i.test(formError) ? colors.warning : colors.danger,
              borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10, flexDirection: 'row', alignItems: 'flex-start',
            }}>
              <Ionicons name={/was saved|already saved|product saved/i.test(formError) ? 'checkmark-circle' : 'alert-circle'} size={18} color={/was saved|already saved|product saved/i.test(formError) ? colors.warning : colors.danger} style={{ marginRight: 8, marginTop: 1 }} />
              <Text style={{ flex: 1, color: /was saved|already saved|product saved/i.test(formError) ? colors.text : colors.danger, fontSize: 13, fontWeight: '600', lineHeight: 18 }}>{formError}</Text>
            </View>
          ) : null}
          {Number(stockQty) > 0 ? (
            <Button label={busy ? 'Saving...' : 'Save product & add stock'} variant="success" onPress={() => save(true)} loading={busy} icon="add-circle-outline" style={{ marginBottom: 8 }} />
          ) : null}
          <Button label={busy ? 'Saving...' : 'Save product'} onPress={() => save(false)} loading={busy} icon="checkmark" />
        </Card>
      </Sheet>

      <Sheet visible={showImport} title="Bulk import products" onClose={() => setShowImport(false)}>
        <Card style={{ borderWidth: 0, padding: 0 }}>
          <InfoBanner text={`CSV / Excel using the Add Product fields: ${IMPORT_COLUMNS.join(', ')}. ${IMPORT_UNITS_HELP}`} />
          <Button label="Download CSV template" variant="outline" icon="download-outline" onPress={downloadTemplate} style={{ marginBottom: 8 }} />
          <Button label="Choose CSV / Excel file" variant="primary" icon="document-outline" onPress={pickImportFile} style={{ marginBottom: 10 }} />
          {importFileName ? <Text style={{ color: colors.sub, fontSize: 12, marginBottom: 8 }}>File: {importFileName}</Text> : null}
          {importRows.length > 0 ? (
            <>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13, marginBottom: 6 }}>
                {importRows.length} rows · {importRows.filter((r) => !r.errors.length).length} ready · {importRows.filter((r) => r.errors.length).length} with errors
              </Text>
              {importRows.slice(0, 8).map((r) => (
                <View key={r.rowNumber} style={{ backgroundColor: r.errors.length ? colors.dangerSoft : colors.bg, borderRadius: 8, padding: 8, marginBottom: 6 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>
                    Row {r.rowNumber}: {r.name || '(no name)'} · {r.sellingPrice}
                  </Text>
                  {r.errors.length ? <Text style={{ color: colors.danger, fontSize: 11, marginTop: 2 }}>{r.errors.join('; ')}</Text> : null}
                </View>
              ))}
              {importRows.length > 8 ? <Text style={{ color: colors.muted, fontSize: 11 }}>Showing first 8 rows…</Text> : null}
              <Button label={importBusy ? 'Importing...' : `Import ${importRows.filter((r) => !r.errors.length).length} products`}
                variant="success" icon="checkmark" loading={importBusy} onPress={runBulkImport} style={{ marginTop: 8 }} />
            </>
          ) : null}
          {importResult ? (
            <InfoBanner tone={importResult.failed.length ? 'warning' : 'success'}
              text={`${importResult.ok} imported.${importResult.failed.length ? ' Skipped: ' + importResult.failed.slice(0, 5).join(' | ') : ''}${importResult.warnings.length ? ' Notes: ' + importResult.warnings.slice(0, 3).join(' | ') : ''}`} />
          ) : null}
        </Card>
      </Sheet>

      <Sheet visible={scanSheetOpen} title={`Fast scan entry (${scanRows.length})`} onClose={() => setScanSheetOpen(false)}>
        <Card style={{ borderWidth: 0, padding: 0 }}>
          <InfoBanner tone="info" text="Barcode and SKU are filled automatically. Add the product name and prices, then save all at once. Nothing is duplicated if a barcode already exists." />
          {scanBanner ? (
            <View style={{ backgroundColor: scanBannerTone === 'warn' ? colors.warningSoft : colors.dangerSoft, borderColor: scanBannerTone === 'warn' ? colors.warning : colors.danger, borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10, flexDirection: 'row', alignItems: 'flex-start' }}>
              <Ionicons name={scanBannerTone === 'warn' ? 'information-circle' : 'alert-circle'} size={18} color={scanBannerTone === 'warn' ? colors.warning : colors.danger} style={{ marginRight: 8, marginTop: 1 }} />
              <Text style={{ flex: 1, color: scanBannerTone === 'warn' ? colors.text : colors.danger, fontSize: 12, fontWeight: '600', lineHeight: 17 }}>{scanBanner}</Text>
            </View>
          ) : null}
          <Button label="Scan more barcodes" variant="success" icon="scan-outline" onPress={startQuickScan} style={{ marginTop: 10, marginBottom: 10 }} />
          {scanRows.length === 0 ? <Empty text="Scan a product barcode to start filling the table" icon="scan-outline" /> : null}
          {scanRows.map((r, i) => (
            <Card key={r.id} style={{ padding: 10, marginBottom: 8, backgroundColor: rowErrors[r.id] ? colors.dangerSoft : colors.bg, borderWidth: rowErrors[r.id] ? 1 : 0, borderColor: colors.danger }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>Scanned #{i + 1}</Text>
                <Pressable onPress={() => { setScanRows((rows) => rows.filter((x) => x.id !== r.id)); setRowErrors((errs) => { const n = { ...errs }; delete n[r.id]; return n; }); }} hitSlop={8}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </Pressable>
              </Row>
              <Row style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ color: colors.sub, fontSize: 11, flex: 1 }}>Barcode: {r.barcode} · SKU: {r.sku}</Text>
                <Pressable onPress={() => scanRowBarcode(r.id)} disabled={rowScanBusyId === r.id} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 4 }}>
                  <Ionicons name="scan-outline" size={14} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700', marginLeft: 3 }}>{rowScanBusyId === r.id ? '...' : 'Rescan'}</Text>
                </Pressable>
              </Row>
              {rowErrors[r.id] ? <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700', marginBottom: 6 }}>{rowErrors[r.id]}</Text> : null}
              <Input label="Name *" placeholder="Product name" value={r.name} onChangeText={(v) => upScanRow(r.id, { name: v })} />
              <Button label="Read name with camera" variant="outline" icon="text-outline" onPress={() => setOcrTarget(r.id)} style={{ marginTop: -4, marginBottom: 8 }} />
              <Row>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <Input label="Buying price" keyboardType="numeric" value={r.buyingPrice} onChangeText={(v) => upScanRow(r.id, { buyingPrice: v })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Input label="Selling price" keyboardType="numeric" value={r.sellingPrice} onChangeText={(v) => upScanRow(r.id, { sellingPrice: v })} />
                </View>
              </Row>
              <Row>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <Input label="Initial stock" keyboardType="numeric" value={r.stockQty} onChangeText={(v) => upScanRow(r.id, { stockQty: v })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Picker label="Category" value={r.categoryId} options={[{ label: 'No category', value: '' }, ...catOptions]} onChange={(v) => upScanRow(r.id, { categoryId: v })} />
                </View>
              </Row>
            </Card>
          ))}
          {scanRows.length > 0 ? (
            <>
              <Button label={scanBatchBusy ? 'Saving...' : `Save ${scanRows.length} product${scanRows.length === 1 ? '' : 's'}`}
                variant="primary" icon="checkmark" loading={scanBatchBusy} onPress={saveScanRows} />
              <Button label="Clear list" variant="outline" onPress={() => { setScanRows([]); setRowErrors({}); setScanBanner(''); }} style={{ marginTop: 8 }} />
            </>
          ) : null}
          <OcrNameModal
            visible={ocrTarget !== null && ocrTarget !== 'form' && scanRows.some((r) => r.id === ocrTarget)}
            currentName={scanRows.find((r) => r.id === ocrTarget)?.name || ''}
            onClose={() => setOcrTarget(null)}
            onPick={(name) => {
              if (ocrTarget && ocrTarget !== 'form') upScanRow(ocrTarget, { name });
            }}
          />
        </Card>
      </Sheet>
    </Screen>
  );
}

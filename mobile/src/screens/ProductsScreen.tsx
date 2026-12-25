import React, { useMemo, useState } from 'react';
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
import { scanBarcode } from '../lib/barcodeScanner';
import { generateUniqueSku } from '../lib/sku';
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
  const [importResult, setImportResult] = useState<{ ok: number; failed: string[] } | null>(null);
  const [importBusy, setImportBusy] = useState(false);

  const scanInto = async (target: 'barcode' | 'pkg') => {
    setScanning(true);
    try {
      const code = await scanBarcode();
      if (code) {
        if (target === 'barcode') {
          const pkgHit = data.productBarcodes.find((b) => b.barcode === code);
          const matched = pkgHit
            ? data.products.find((p) => p.id === pkgHit.productId)
            : data.products.find((p) => p.barcode === code);
          if (matched && matched.id !== editing) {
            toast(`Barcode belongs to ${matched.name} (SKU ${matched.sku}). Its existing SKU is preserved.`, 'error');
            return;
          }
          fp('barcode', code);
        } else setPkgCode(code);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not scan barcode. Allow camera permission and try again.', 'error');
    } finally {
      setScanning(false);
    }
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
    setStockQty(''); setStockBranchId('');
  };
  const openNew = () => {
    setEditing(null);
    setForm({ isActive: true, sku: generateUniqueSku(data.products.map((p) => p.sku)), baseUnit: 'piece', sellingUnits: [], purchaseUnits: [], vatPercent: s.taxRate, minimumStock: s.lowStockThreshold, sellingPrice: '', buyingPrice: '' });
    setImage(null); setPkgCode(''); setStockQty(''); setStockBranchId(defaultBranchId()); setOpen(true);
  };
  const openEdit = (p: Product) => {
    setEditing(p.id);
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
    if (!form.name) { toast('Product name is required'); return; }
    const pid = editing || uid('prod');
    const existingSku = editing ? (data.products.find((p) => p.id === editing)?.sku || '') : '';
    const sku = String(form.sku || '').trim() || existingSku || generateUniqueSku(data.products.map((p) => p.sku));
    if (data.products.some((p) => p.id !== pid && p.sku.toLowerCase() === sku.toLowerCase())) {
      toast(`SKU "${sku}" is already used by another product. Please use a different SKU.`, 'error');
      return;
    }
    setBusy(true);
    try {
      const product: Product = {
        id: pid,
        name: form.name,
        sku,
        barcode: form.barcode || '', categoryId: form.categoryId || '', supplierId: form.supplierId || '',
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
      if (withStock) {
        const qty = Number(stockQty);
        if (!(qty > 0)) { toast('Enter an initial stock quantity greater than zero'); return; }
        if (!stockBranchId) { toast('Choose the branch for initial stock'); return; }
      }
      await saveProduct(product, image || undefined);
      if (withStock) {
        await addStockToProduct(product.id, Number(stockQty), stockBranchId, 'Initial stock on product creation');
        toast(`${product.name} saved with ${stockQty} in stock`, 'success');
      } else {
        toast(`${product.name} saved`, 'success');
      }
      reset();
    } catch (e) {
      catchErr(e, 'Could not save product');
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
    let ok = 0;
    const catMap = new Map(data.categories.map((c) => [c.name.trim().toLowerCase(), c]));
    const supMap = new Map(data.suppliers.map((x) => [x.name.trim().toLowerCase(), x]));
    const branchMap = new Map(data.branches.map((b) => [b.name.trim().toLowerCase(), b]));
    const seenSku = new Set(data.products.map((p) => p.sku.trim().toLowerCase()));
    const seenName = new Set(data.products.map((p) => p.name.trim().toLowerCase()));

    for (const r of valid) {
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
          id: uid('prod'), name: r.name, sku, barcode: r.barcode,
          categoryId, supplierId, description: r.description,
          buyingPrice: r.buyingPrice, sellingPrice: r.sellingPrice,
          vatPercent: r.vatPercent, minimumStock: r.minimumStock,
          expiryDate: r.expiryDate, imageUrl: r.imageUrl, isActive: r.isActive,
          createdAt: new Date().toISOString(), baseUnit: r.baseUnit,
          sellingUnits: r.sellingUnits, purchaseUnits: r.purchaseUnits,
        };
        await saveProduct(product);
        if (r.initialStock > 0) {
          const branch = branchMap.get(r.branchName.toLowerCase()) || data.branches.find((b) => b.id === defaultBranchId()) || data.branches[0];
          if (!branch) throw new Error('No branch available for initial stock');
          await addStockToProduct(product.id, r.initialStock, branch.id, 'Initial stock on bulk product import');
        }
        seenSku.add(sku.toLowerCase()); seenName.add(r.name.toLowerCase());
        ok++;
      } catch (e) {
        failed.push(`Row ${r.rowNumber}: ${e instanceof Error ? e.message : 'Import failed'}`);
      }
    }
    try { await refresh(); } catch {}
    setImportResult({ ok, failed });
    setImportBusy(false);
    if (ok > 0) toast(`Imported ${ok} product${ok === 1 ? '' : 's'}`, 'success');
  };

  const pkgRows = editing ? data.productBarcodes.filter((b) => b.productId === editing) : [];
  const unitOptions = sellingUnits.length
    ? sellingUnits.map((u: any) => ({ label: u.label, value: u.id }))
    : [{ label: (form.baseUnit || 'piece').toUpperCase() + ' (base)', value: 'base' }];

  const addPackageBarcode = async () => {
    const code = pkgCode.trim();
    if (!code || !editing) return;
    if (code === form.barcode) { toast('This is already the primary barcode.'); return; }
    if (pkgRows.some((b) => b.barcode === code)) { toast('This package barcode is already added.'); return; }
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
          <Input label="Name *" value={form.name || ''} onChangeText={(t) => fp('name', t)} />
          <Row>
            <View style={{ flex: 1, marginRight: 8 }}><Input label="SKU" value={form.sku || ''} onChangeText={(t) => fp('sku', t)} /></View>
            <View style={{ flex: 1 }}>
              <Input label="Barcode" placeholder="Scan or type" value={form.barcode || ''} onChangeText={(t) => fp('barcode', t)} />
              <Button label={scanning ? 'Scanning...' : 'Scan barcode'} variant="outline" icon="scan-outline" loading={scanning} onPress={() => scanInto('barcode')} style={{ marginTop: 6 }} />
            </View>
          </Row>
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
              text={`${importResult.ok} imported.${importResult.failed.length ? ' Skipped: ' + importResult.failed.slice(0, 5).join(' | ') : ''}`} />
          ) : null}
        </Card>
      </Sheet>
    </Screen>
  );
}

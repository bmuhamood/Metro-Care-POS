import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, Image, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, Picker, SectionTitle, Empty, Badge, SearchBar, FilterChips, PageHeader, InfoBanner, Divider } from '../ui';
import { formatCurrency } from '../lib/format';
import { api, uid, Product } from '../lib/api';
import { scanBarcode } from '../lib/barcodeScanner';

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

export default function ProductsScreen() {
  const { data, getStock, saveProduct, catchErr, toast, refresh } = useApp();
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

  const scanInto = async (target: 'barcode' | 'pkg') => {
    setScanning(true);
    try {
      const code = await scanBarcode();
      if (code) {
        if (target === 'barcode') fp('barcode', code);
        else setPkgCode(code);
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

  const reset = () => {
    setOpen(false); setEditing(null); setForm({}); setImage(null); setPkgCode(''); setPkgUnitId('');
  };
  const openNew = () => {
    setEditing(null);
    setForm({ isActive: true, baseUnit: 'piece', sellingUnits: [], purchaseUnits: [], vatPercent: s.taxRate, minimumStock: s.lowStockThreshold, sellingPrice: '', buyingPrice: '' });
    setImage(null); setPkgCode(''); setOpen(true);
  };
  const openEdit = (p: Product) => {
    setEditing(p.id);
    setForm({ ...p, baseUnit: p.baseUnit || 'piece', sellingUnits: p.sellingUnits || [], purchaseUnits: p.purchaseUnits || [] });
    setImage(null); setPkgCode(''); setOpen(true);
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

  const save = async () => {
    if (!form.name) { toast('Product name is required'); return; }
    setBusy(true);
    try {
      const product: Product = {
        id: editing || uid('prod'),
        name: form.name, sku: form.sku || `SKU-${Math.floor(100000 + Math.random() * 900000)}`,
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
      await saveProduct(product, image || undefined);
      reset();
    } catch (e) {
      catchErr(e, 'Could not save product');
    } finally {
      setBusy(false);
    }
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
    { id: 'all' as const, label: 'All' },
    { id: 'in_stock' as const, label: 'In stock' },
    { id: 'low' as const, label: 'Low stock' },
    { id: 'active' as const, label: 'Active' },
    { id: 'inactive' as const, label: 'Inactive' },
  ];

  return (
    <Screen>
      <PageHeader title="Products" subtitle={`${data.products.length} products • barcode, units and package prices`} right={
        <Button label="Add" variant="outline" icon="add" onPress={openNew} />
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
          <Button label="Choose product image" variant="outline" icon="image-outline" onPress={pickImage} />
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

          <Input label="Expiry date (optional)" placeholder="YYYY-MM-DD" value={form.expiryDate || ''} onChangeText={(t) => fp('expiryDate', t)} />
          <Input label="Description" multiline value={form.description || ''} onChangeText={(t) => fp('description', t)} />
          <Button label={busy ? 'Saving...' : 'Save product'} onPress={save} loading={busy} icon="checkmark" />
        </Card>
      </Sheet>
    </Screen>
  );
}

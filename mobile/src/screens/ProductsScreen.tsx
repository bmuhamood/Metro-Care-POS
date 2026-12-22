import React, { useState } from 'react';
import { View, Text, Pressable, Image, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../context/AppContext';
import { colors } from '../theme';
import { Screen, Card, Row, Input, Button, Sheet, Picker, SectionTitle, Empty, Badge } from '../ui';
import { formatCurrency } from '../lib/format';
import { uid } from '../lib/api';
import { scanBarcode } from '../lib/barcodeScanner';

export default function ProductsScreen() {
  const { data, getStock, saveProduct, catchErr, toast } = useApp();
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<any>({});
  const [image, setImage] = useState<{ uri: string; name: string; mimeType?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  const scanProductBarcode = async () => {
    setScanning(true);
    try {
      const code = await scanBarcode();
      if (code) fp('barcode', code);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not scan barcode');
    } finally {
      setScanning(false);
    }
  };

  const list = data.products
    .filter((p) => {
      const q = search.toLowerCase();
      return !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const reset = () => {
    setOpen(false); setEditing(null); setForm({}); setImage(null);
  };
  const openNew = () => {
    setEditing(null); setForm({ isActive: true, vatPercent: s.taxRate, minimumStock: s.lowStockThreshold, sellingPrice: '', buyingPrice: '' }); setImage(null); setOpen(true);
  };
  const openEdit = (p: any) => {
    setEditing(p.id); setForm({ ...p }); setImage(null); setOpen(true);
  };
  const fp = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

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
      const product = {
        id: editing || uid('prod'),
        name: form.name, sku: form.sku || `SKU-${Math.floor(100000 + Math.random() * 900000)}`,
        barcode: form.barcode || '', categoryId: form.categoryId || '', supplierId: form.supplierId || '',
        description: form.description || '', buyingPrice: Number(form.buyingPrice) || 0,
        sellingPrice: Number(form.sellingPrice) || 0, vatPercent: Number(form.vatPercent) || 0,
        minimumStock: Number(form.minimumStock) || 0, expiryDate: form.expiryDate || undefined,
        imageUrl: form.imageUrl || undefined, isActive: form.isActive !== false, createdAt: form.createdAt || new Date().toISOString(),
      };
      await saveProduct(product, image || undefined);
      reset();
    } catch (e) {
      catchErr(e, 'Could not save product');
    } finally {
      setBusy(false);
    }
  };

  const catOptions = data.categories.map((c) => ({ label: c.name, value: c.id }));
  const supOptions = data.suppliers.map((x) => ({ label: x.name, value: x.id }));

  return (
    <Screen>
      <Input label="Search" placeholder="Search products…" value={search} onChangeText={setSearch} />
      <SectionTitle title={`Products (${data.products.length})`} action={
        <Button label="Add" variant="outline" icon="add" onPress={openNew} />
      } />

      {list.length === 0 ? <Empty text="No products yet — add your first one" icon="cube-outline" /> : null}
      {list.map((p) => {
        const stock = getStock(p.id);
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
                  <Text style={{ fontWeight: '700', color: colors.text }} numberOfLines={1}>{p.name}</Text>
                  <Badge label={stock <= p.minimumStock ? `${stock} left` : 'In stock'} color={stock <= p.minimumStock ? colors.danger : colors.primary} soft />
                </Row>
                <Text style={{ color: colors.sub, fontSize: 12, marginTop: 2 }}>{p.sku} · {formatCurrency(p.sellingPrice, s)}</Text>
                <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
                  <Text style={{ fontSize: 13, color: p.isActive ? colors.text : colors.sub, fontWeight: '600' }}>
                    Qty {stock}
                  </Text>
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
              <Input label="Barcode" placeholder="Scan or type…" value={form.barcode || ''} onChangeText={(t) => fp('barcode', t)} />
              <Button label={scanning ? 'Scanning…' : 'Scan barcode'} variant="outline" icon="scan-outline" loading={scanning} onPress={scanProductBarcode} style={{ marginTop: 6 }} />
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
          <Input label="Expiry date (optional)" placeholder="YYYY-MM-DD" value={form.expiryDate || ''} onChangeText={(t) => fp('expiryDate', t)} />
          <Input label="Description" multiline value={form.description || ''} onChangeText={(t) => fp('description', t)} />
          <Button label={busy ? 'Saving…' : 'Save product'} onPress={save} loading={busy} icon="checkmark" />
        </Card>
      </Sheet>
    </Screen>
  );
}
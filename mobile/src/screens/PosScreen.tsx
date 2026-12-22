import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, Image, ScrollView, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { Input, Button, Row, Card, SectionTitle, Picker, Divider } from '../ui';
import { formatCurrency } from '../lib/format';
import { Sale } from '../lib/api';
import { scanBarcode } from '../lib/barcodeScanner';

interface CartLine { productId: string; quantity: number; discount: number; }

export default function PosScreen() {
  const app = useApp();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, getStock, getProduct, completeSale, catchErr, toast, myBranch } = app;
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [payment, setPayment] = useState<'cash' | 'mobile_money' | 'bank' | 'credit'>('cash');
  const [amountPaid, setAmountPaid] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Sale | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [scanning, setScanning] = useState(false);

  const PAY_METHODS: { id: 'cash' | 'mobile_money' | 'bank' | 'credit'; label: string }[] = [
    { id: 'cash', label: 'Cash' },
    { id: 'mobile_money', label: 'Mobile Money' },
    { id: 'bank', label: 'Bank' },
    { id: 'credit', label: 'Credit' },
  ];

  const results = useMemo(() => {
    const active = data.products.filter((p) => p.isActive);
    const q = search.trim().toLowerCase();
    return q
      ? active.filter((p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          data.productBarcodes.some((b) => b.productId === p.id && b.barcode.toLowerCase().includes(q)))
      : active;
  }, [data.products, data.productBarcodes, search]);

  /** Shared barcode lookup: package barcodes first, then the product's primary barcode. */
  const handleBarcode = (code: string) => {
    const c = code.trim();
    const pkg = data.productBarcodes.find((b) => b.barcode === c);
    const product = pkg
      ? data.products.find((p) => p.id === pkg.productId && p.isActive)
      : data.products.find((p) => p.barcode === c && p.isActive);
    if (!product) { toast(`No product matches ${c}. Add it in Products with this barcode.`); return; }
    setSearch('');
    addToCart(product.id);
    toast(`Added ${product.name}`);
  };

  const openScanner = async () => {
    if (scanning) return;
    setScanning(true);
    try {
      const code = await scanBarcode();
      if (code) handleBarcode(code);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not scan barcode');
    } finally {
      setScanning(false);
    }
  };

  const addToCart = (productId: string) => {
    const line = cart.find((c) => c.productId === productId);
    const stock = getStock(productId);
    if (stock <= 0) { toast('This product is out of stock'); return; }
    if (line && line.quantity >= stock) { toast('Cannot add more than available stock'); return; }
    setCart((prev) => line
      ? prev.map((c) => c.productId === productId ? { ...c, quantity: c.quantity + 1 } : c)
      : [...prev, { productId, quantity: 1, discount: 0 }]);
  };

  const setQty = (productId: string, qty: number) => {
    const stock = getStock(productId);
    setCart((prev) => prev.map((c) => c.productId === productId ? { ...c, quantity: Math.min(Math.max(1, qty), Math.max(1, stock)) } : c));
  };
  const setDisc = (productId: string, d: number) => {
    setCart((prev) => prev.map((c) => c.productId === productId ? { ...c, discount: Math.max(0, Math.min(100, d)) } : c));
  };
  const removeLine = (productId: string) => setCart((prev) => prev.filter((c) => c.productId !== productId));

  const totals = useMemo(() => {
    let subtotal = 0, vat = 0, discount = 0, profit = 0;
    for (const line of cart) {
      const p = getProduct(line.productId);
      if (!p) continue;
      const gross = p.sellingPrice * line.quantity;
      const d = gross * (line.discount / 100);
      const base = gross - d;
      subtotal += base;
      discount += d;
      vat += base * (p.vatPercent / 100);
      profit += (p.sellingPrice - p.buyingPrice) * line.quantity - d;
    }
    return { subtotal, vat, discount, total: subtotal + vat, profit };
  }, [cart, getProduct]);

  const paidVal = Number(amountPaid || 0);
  const change = payment === 'credit' ? 0 : Math.max(0, paidVal - totals.total);
  const remaining = Math.max(0, totals.total - paidVal);

  const submit = async () => {
    if (cart.length === 0) return;
    if (payment !== 'credit' && paidVal < totals.total) {
      toast('Amount paid is less than the total');
      setPayOpen(true);
      return;
    }
    if (payment === 'credit' && !customerId) { toast('Select a customer for a credit sale'); setPayOpen(true); return; }
    setBusy(true);
    try {
      const sale = await completeSale({
        items: cart.map((c) => ({ productId: c.productId, quantity: c.quantity, discount: c.discount })),
        paymentMethod: payment,
        amountPaid: payment === 'credit' ? paidVal : (paidVal > 0 ? paidVal : totals.total),
        customerId: payment === 'credit' ? customerId : undefined,
      });
      setCart([]);
      setAmountPaid('');
      setCustomerId('');
      setPayment('cash');
      setPayOpen(false);
      setDone(sale);
    } catch (e) {
      catchErr(e, 'Sale failed');
    } finally {
      setBusy(false);
    }
  };

  const customerOptions = data.customers.filter((c) => c.isActive).map((c) => ({ label: `${c.name} (${formatCurrency(c.creditBalance, s)})`, value: c.id }));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>Point of Sale</Text>
          <Text style={{ color: colors.sub }}>{myBranch?.name || ''}</Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Input label="Search or type barcode" placeholder="Name, SKU or barcode…" value={search} onChangeText={(t) => { setSearch(t); if (t.includes('\n')) handleBarcode(t.replace(/\s+/g, '')); }} />
          </View>
          <Button label="Scan" icon="scan-outline" loading={scanning} onPress={openScanner} style={{ marginBottom: 8 }} />
        </View>

        <SectionTitle title="Products" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          {results.length === 0 ? <Text style={{ color: colors.sub, padding: 12 }}>No products found.</Text> : null}
          {results.slice(0, 40).map((p) => {
            const stock = getStock(p.id);
            const out = stock <= 0;
            return (
              <Pressable key={p.id} onPress={() => addToCart(p.id)} disabled={out}
                style={{ width: '48%', backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, marginBottom: 10, overflow: 'hidden', opacity: out ? 0.5 : 1 }}>
                {p.imageUrl ? (
                  <Image source={{ uri: p.imageUrl }} style={{ width: '100%', height: 90 }} resizeMode="cover" />
                ) : (
                  <View style={{ height: 90, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="cube" size={28} color={colors.primary} />
                  </View>
                )}
                <View style={{ padding: 8 }}>
                  <Text style={{ fontWeight: '700', color: colors.text, fontSize: 13 }} numberOfLines={1}>{p.name}</Text>
                  <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>{formatCurrency(p.sellingPrice, s)}</Text>
                  <Text style={{ color: out ? colors.danger : colors.sub, fontSize: 11 }}>{out ? 'Out of stock' : `${stock} in stock`}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <SectionTitle title={`Cart (${cart.reduce((a, c) => a + c.quantity, 0)})`} />
        {cart.length === 0 ? (
          <Card><Text style={{ color: colors.sub }}>Tap a product to add it to the cart.</Text></Card>
        ) : (
          cart.map((line) => {
            const p = getProduct(line.productId);
            if (!p) return null;
            return (
              <Card key={line.productId} style={{ padding: 10 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: colors.text }} numberOfLines={1}>{p.name}</Text>
                    <Text style={{ color: colors.sub, fontSize: 12 }}>
                      {formatCurrency(p.sellingPrice, s)} × {line.quantity}
                    </Text>
                  </View>
                  <Text style={{ fontWeight: '800', color: colors.text }}>{formatCurrency(p.sellingPrice * line.quantity * (1 - line.discount / 100), s)}</Text>
                </Row>
                <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
                  <Row>
                    <Pressable onPress={() => setQty(line.productId, line.quantity - 1)} style={stepper}><Ionicons name="remove" size={16} color={colors.text} /></Pressable>
                    <Text style={{ marginHorizontal: 12, fontWeight: '700' }}>{line.quantity}</Text>
                    <Pressable onPress={() => setQty(line.productId, line.quantity + 1)} style={stepper}><Ionicons name="add" size={16} color={colors.text} /></Pressable>
                  </Row>
                  <Row>
                    <View style={{ width: 64, backgroundColor: colors.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
                      <TextInputSmall value={String(line.discount)} onChangeText={(t) => setDisc(line.productId, Number(t) || 0)} suffix="%" />
                    </View>
                    <Pressable onPress={() => removeLine(line.productId)} hitSlop={10} style={{ marginLeft: 10 }}>
                      <Ionicons name="trash-outline" size={18} color={colors.danger} />
                    </Pressable>
                  </Row>
                </Row>
              </Card>
            );
          })
        )}

        {cart.length > 0 ? (
          <Card>
            <SummaryRow label="Subtotal" value={formatCurrency(totals.subtotal, s)} />
            <SummaryRow label="Discount" value={`- ${formatCurrency(totals.discount, s)}`} valueColor={colors.danger} />
            <SummaryRow label="VAT" value={formatCurrency(totals.vat, s)} />
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>Total</Text>
              <Text style={{ fontSize: 18, fontWeight: '800', color: colors.primary }}>{formatCurrency(totals.total, s)}</Text>
            </Row>
            <Button label="Proceed to payment" onPress={() => setPayOpen(true)} icon="card-outline" style={{ marginTop: 8 }} />
          </Card>
        ) : null}
      </ScrollView>

      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.4)' }}>
          <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 40 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: 16 }}>Payment</Text>
            <Row style={{ marginBottom: 12 }}>
              {PAY_METHODS.map((m) => (
                <Pressable key={m.id} onPress={() => { setPayment(m.id); if (m.id === 'credit') setAmountPaid(''); else if (!amountPaid) setAmountPaid(String(totals.total)); }}
                  style={{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', marginHorizontal: 3, backgroundColor: payment === m.id ? colors.primary : colors.bg, }}>
                  <Text style={{ color: payment === m.id ? '#fff' : colors.text, fontWeight: '700', fontSize: 11, textAlign: 'center' }}>{m.label}</Text>
                </Pressable>
              ))}
            </Row>
            {payment === 'credit' ? (
              <>
                <Picker label="Customer (credit)" value={customerId} options={customerOptions} onChange={setCustomerId} />
                <Input label="Amount paid now" placeholder="0" keyboardType="numeric" value={amountPaid} onChangeText={setAmountPaid} />
              </>
            ) : (
              <Input label="Amount paid" placeholder={String(totals.total)} keyboardType="numeric" value={amountPaid} onChangeText={setAmountPaid} />
            )}
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ color: colors.sub }}>Change to give</Text>
              <Text style={{ fontWeight: '800', color: change > 0 ? colors.primary : colors.text }}>{formatCurrency(change, s)}</Text>
            </Row>
            {payment !== 'credit' && paidVal > 0 && paidVal < totals.total ? (
              <Text style={{ color: colors.warning, marginTop: 4 }}>Short by {formatCurrency(remaining, s)}</Text>
            ) : null}
            <Button label={`Complete sale · ${formatCurrency(totals.total, s)}`} onPress={submit} loading={busy} icon="checkmark-circle-outline" />
            <Button label="Cancel" variant="subtle" onPress={() => setPayOpen(false)} />
          </View>
        </View>
      </Modal>

      <Modal visible={!!done} transparent animationType="fade" onRequestClose={() => setDone(null)}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(15,23,42,0.5)', padding: 20 }}>
          <View style={{ backgroundColor: colors.card, borderRadius: 20, padding: 24, width: '100%', alignItems: 'center' }}>
            <Ionicons name="checkmark-circle" size={56} color={colors.primary} />
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text, marginTop: 8 }}>Sale complete!</Text>
            {done ? <Text style={{ color: colors.sub, marginTop: 4 }}>{done.invoiceNumber} · {formatCurrency(done.totalAmount, s)}</Text> : null}
            <Button label="View receipt" variant="primary" icon="receipt-outline" onPress={() => { if (done) { const id = done.id; setDone(null); navigation.navigate('Receipt', { id }); } }} />
            <Button label="New sale" variant="subtle" onPress={() => setDone(null)} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function SummaryRow({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginVertical: 3 }}>
      <Text style={{ color: colors.sub }}>{label}</Text>
      <Text style={{ color: valueColor || colors.text, fontWeight: '600' }}>{value}</Text>
    </Row>
  );
}

function TextInputSmall({ value, onChangeText, suffix }: { value: string; onChangeText: (t: string) => void; suffix: string }) {
  return (
    <Row>
      <TextInput value={value} onChangeText={onChangeText} keyboardType="numeric" style={{ flex: 1, color: colors.text, fontWeight: '600', padding: 0, fontSize: 13 }} />
      <Text style={{ color: colors.sub, fontSize: 11 }}>{suffix}</Text>
    </Row>
  );
}

const stepper = { width: 28, height: 28, borderRadius: 8, backgroundColor: colors.bg, alignItems: 'center' as const, justifyContent: 'center' as const };
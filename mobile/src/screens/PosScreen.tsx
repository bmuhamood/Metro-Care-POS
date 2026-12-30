import React, { useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, Image, ScrollView, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { Button, Card, ConfirmModal, Divider, FilterChips, InfoBanner, Input, PageHeader, Picker, Row, SearchBar, SectionTitle, Sheet } from '../ui';
import { formatCurrency } from '../lib/format';
import { Product, Sale, uid } from '../lib/api';
import { scanBarcode } from '../lib/barcodeScanner';
import { SAME_CODE_COOLDOWN_MS, barcodesMatch, normalizeBarcode } from '../lib/barcodeProtocol';
import { parseScaleBarcode, gramsToBaseQty } from '../lib/scaleBarcode';
import { useT } from '../lib/i18n';

interface CartUnit { id: string; label: string; factor: number; isDefault?: boolean; price?: number }
interface CartLine { lineId: string; productId: string; unit: CartUnit; quantity: number; discount: number; unitPrice: number; catalogPrice: number }
interface PayLine { method: string; amount: string; reference: string }

const MEASURED = ['kg', 'g', 'l', 'ml', 'm', 'cm'];
const PAY_METHODS: { id: string; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'cash', label: 'Cash', icon: 'cash-outline' },
  { id: 'mtn_momo', label: 'MTN MoMo', icon: 'phone-portrait-outline' },
  { id: 'airtel_money', label: 'Airtel Money', icon: 'phone-portrait-outline' },
  { id: 'bank', label: 'Bank', icon: 'business-outline' },
  { id: 'card', label: 'Card', icon: 'card-outline' },
  { id: 'credit', label: 'Credit', icon: 'document-text-outline' },
];
const QUICK_COLORS: Record<string, string> = {
  emerald: '#0f766e', blue: '#1e3a5f', orange: '#c2410c', purple: '#6d28d9', red: '#b91c1c', cyan: '#0e7490',
};

function unitsOf(p: Product): CartUnit[] {
  const base = (p.baseUnit || 'piece').toUpperCase();
  const list = (p.sellingUnits || []).map((u) => ({
    id: u.id, label: u.label, factor: Number(u.factorToBase) || 1,
    isDefault: u.isDefault, price: u.price,
  }));
  return list.length ? list : [{ id: 'base', label: base === 'PIECE' ? 'Each' : `1 ${base}`, factor: 1, isDefault: true }];
}
const fmtQty = (n: number) => String(Math.round(n * 1000) / 1000);

export default function PosScreen() {
  const app = useApp();
  const t = useT();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, getStock, getProduct, completeSale, catchErr, toast, myBranch, user } = app;
  const s = data.settings;
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [payLines, setPayLines] = useState<PayLine[]>([{ method: 'cash', amount: '', reference: '' }]);
  const [customerId, setCustomerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Sale | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [confirmSale, setConfirmSale] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [scanning, setScanning] = useState(false);
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);
  const [sheetProduct, setSheetProduct] = useState<{ product: Product; unit: CartUnit } | null>(null);
  const [rescanPrompt, setRescanPrompt] = useState<{ product: Product; unit: CartUnit } | null>(null);
  const [sheetQty, setSheetQty] = useState('1');
  const [changeUnitLine, setChangeUnitLine] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string>(myBranch?.id || data.branches[0]?.id || '');
  const clientRef = useRef(uid('sale'));

  const activeBranchId = user?.role === 'admin' ? (branchId || data.branches[0]?.id || '') : (myBranch?.id || data.branches[0]?.id || '');
  const canOverridePrice = user?.role === 'admin' || (user?.permissions || []).includes('sales.custom_price');

  const categories = useMemo(() => [
    { id: 'all', label: t('all') },
    ...data.categories.filter((c) => c.isActive).map((c) => ({ id: c.id, label: c.name })),
  ], [data.categories]);

  const quickButtons = useMemo(() => data.quickSaleButtons.filter(
    (q) => q.isActive && (q.branchScope === 'all' || q.branchScope === activeBranchId)
  ), [data.quickSaleButtons, activeBranchId]);

  const results = useMemo(() => {
    const active = data.products.filter((p) => p.isActive && (category === 'all' || p.categoryId === category));
    const q = search.trim().toLowerCase();
    const nq = normalizeBarcode(search).toLowerCase();
    return q
      ? active.filter((p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          (!!nq && p.barcode.toLowerCase().includes(nq)) ||
          data.productBarcodes.some((b) => b.productId === p.id && (b.barcode.toLowerCase().includes(q) || (!!nq && b.barcode.toLowerCase().includes(nq)))))
      : active;
  }, [data.products, data.productBarcodes, search, category]);

  /** Branch-specific selling price wins, exactly like web POS and create_sale RPC. */
  const priceFor = (product: Product) => {
    const own = data.branchStocks.find((b) => b.productId === product.id && b.branchId === activeBranchId)?.sellingPrice;
    return own != null && Number.isFinite(own) && own > 0 ? own : product.sellingPrice;
  };
  const catalogUnitPrice = (p: Product, u: CartUnit) => {
    const own = (p.sellingUnits || []).find((x) => x.id === u.id)?.price;
    const factor = Number.isFinite(u.factor) && u.factor > 0 ? u.factor : 1;
    return own != null && Number.isFinite(own) && own > 0 ? own : Math.round(priceFor(p) * factor);
  };
  const calcLine = (p: Product, unit: CartUnit, qty: number, discountPct: number, overridePrice?: number) => {
    const price = overridePrice != null && overridePrice > 0 ? overridePrice : catalogUnitPrice(p, unit);
    const gross = price * qty;
    const discAmount = gross * (discountPct / 100);
    const base = gross - discAmount;
    const vat = base * (p.vatPercent / 100);
    return { price, gross, discAmount, base, vat, total: base + vat };
  };

  const stockOf = (productId: string) => {
    const bs = data.branchStocks.find((b) => b.productId === productId && b.branchId === activeBranchId);
    return bs ? bs.quantity : 0;
  };
  const stockLeftFor = (productId: string, exceptLine?: string, factor = 1) => {
    const usedBase = cart
      .filter((i) => i.productId === productId && i.lineId !== exceptLine)
      .reduce((a, i) => a + i.quantity * i.unit.factor, 0);
    return Math.max(0, stockOf(productId) - usedBase) / factor;
  };

  const addToCart = (product: Product, unit?: CartUnit, qty = 1, exceptLine?: string): boolean => {
    const u = unit || unitsOf(product).find((x) => x.isDefault) || unitsOf(product)[0];
    const q = Number(qty);
    if (!Number.isFinite(q) || q <= 0) { toast('Enter a quantity greater than zero.'); return false; }
    const free = stockLeftFor(product.id, exceptLine, u.factor);
    if (free <= 0) { toast(`${product.name} is out of stock at ${data.branches.find((b) => b.id === activeBranchId)?.name || 'this branch'}.`); return false; }
    if (q > free + 0.0001) {
      toast(`Only ${fmtQty(free)} ${product.baseUnit || u.label} of ${product.name} left in stock.`);
      return false;
    }
    const lineId = `${product.id}::${u.id}`;
    const catalog = catalogUnitPrice(product, u);
    const line = calcLine(product, u, q, 0);
    setCart((prev) => {
      const ex = prev.find((i) => i.lineId === lineId);
      if (ex) return prev.map((i) => i.lineId === lineId ? { ...i, quantity: Math.round((i.quantity + q) * 1000) / 1000 } : i);
      return [...prev, { lineId, productId: product.id, unit: u, quantity: q, discount: 0, unitPrice: catalog, catalogPrice: catalog }];
    });
    const msg = `Added ${fmtQty(q)} ${u.label} of ${product.name} at ${formatCurrency(line.price, s)} each`;
    setLastAdded(msg);
    toast(msg, 'success');
    return true;
  };

  /** POS safety: tapping a product always asks for confirmation before adding to cart
   * (prevents accidental taps when product list and cart share the screen). The sheet
   * also lets the cashier confirm quantity/unit before commit. */
  const tapProduct = (product: Product) => {
    const units = unitsOf(product);
    setSheetProduct({ product, unit: units.find((u) => u.isDefault) || units[0] });
    setSheetQty('1');
  };

  const handleBarcode = (code: string) => {
    const raw = code.trim();
    const c = normalizeBarcode(raw) || raw;
    if (!c) return;
    // International barcode/POS standard: suppress accidental duplicate reads of the
    // SAME code within the cooldown (one presentation = one action). A deliberate
    // rescan after the cooldown asks for confirmation instead of auto-incrementing.
    const now = Date.now();
    const last = lastScanRef.current;
    if (last && last.code === c && now - last.at < SAME_CODE_COOLDOWN_MS) return;
    lastScanRef.current = { code: c, at: now };

    const pkg = data.productBarcodes.find((b) => barcodesMatch(b.barcode, c));
    const product = pkg
      ? data.products.find((p) => p.id === pkg.productId && p.isActive)
      : data.products.find((p) => p.isActive && (barcodesMatch(p.barcode, c) || p.sku.toLowerCase() === c.toLowerCase()));
    if (product) {
      const units = unitsOf(product);
      const unit = (pkg?.unitId ? units.find((u) => u.id === pkg.unitId) : undefined)
        || (pkg?.unitLabel ? units.find((u) => u.label.toLowerCase() === String(pkg.unitLabel).toLowerCase()) : undefined)
        || units.find((u) => u.isDefault) || units[0];
      setSearch('');
      if (units.length > 1 || MEASURED.includes((product.baseUnit || '').toLowerCase())) {
        setSheetProduct({ product, unit });
        setSheetQty('1');
      } else if (cart.some((i) => i.lineId === `${product.id}::${unit.id}`)) {
        setRescanPrompt({ product, unit });
      } else {
        addToCart(product, unit, 1);
      }
      return;
    }
    // Weighing-scale EAN-13 label: 2 + 6-digit PLU + 5-digit grams + check digit
    const scale = parseScaleBarcode(c);
    if (scale) {
      const item = data.products.find((p) => p.isActive && (p.barcode === scale.plu || p.barcode === `2${scale.plu}`));
      const q = item ? gramsToBaseQty(scale.grams, item.baseUnit || '') : null;
      if (item && q && q > 0) {
        const baseU = unitsOf(item).find((u) => u.factor === 1) || unitsOf(item)[0];
        setSearch('');
        if (addToCart(item, baseU, q)) toast(`${item.name} ${fmtQty(q)} ${item.baseUnit || ''} added`, 'success');
        return;
      }
      toast(item ? `${item.name} is not sold by weight. Set its unit to KG.` : 'Unknown scale label. Put the 6-digit product code in the product barcode field.', 'error');
      return;
    }
    toast(`No product matches barcode ${c}. Save it in Products first.`, 'error');
  };

  const openScanner = async () => {
    if (scanning) return;
    setScanning(true);
    try {
      const code = await scanBarcode();
      if (code) handleBarcode(code);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not open camera scanner. Check camera permission.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleQuickSale = (qbId: string) => {
    const qb = data.quickSaleButtons.find((q) => q.id === qbId);
    if (!qb) return;
    let next = [...cart];
    for (const it of qb.items) {
      const p = getProduct(it.productId);
      if (!p || !p.isActive) continue;
      const u = unitsOf(p).find((x) => x.factor === 1) || unitsOf(p)[0];
      const used = next.filter((i) => i.productId === p.id).reduce((a, i) => a + i.quantity * i.unit.factor, 0);
      const free = Math.max(0, stockOf(p.id) - used) / u.factor;
      if (free < it.quantity) { toast(`Not enough stock for ${p.name}.`); return; }
      const lineId = `${p.id}::${u.id}`;
      const catalog = catalogUnitPrice(p, u);
      const ex = next.find((i) => i.lineId === lineId);
      if (ex) next = next.map((i) => i.lineId === lineId ? { ...i, quantity: i.quantity + it.quantity } : i);
      else next = [...next, { lineId, productId: p.id, unit: u, quantity: it.quantity, discount: 0, unitPrice: catalog, catalogPrice: catalog }];
    }
    setCart(next);
    const msg = `${qb.label} added to cart. Review the items, then pay.`;
    setLastAdded(msg);
    toast(msg, 'success');
  };

  const setQty = (lineId: string, qty: number) => {
    const line = cart.find((c) => c.lineId === lineId);
    if (!line) return;
    const free = stockLeftFor(line.productId, lineId, line.unit.factor) + line.quantity;
    const clamped = Math.min(Math.max(0, qty), Math.floor(free * 1000) / 1000);
    if (clamped <= 0) { removeLine(lineId); return; }
    setCart((prev) => prev.map((c) => c.lineId === lineId ? { ...c, quantity: clamped } : c));
  };
  const setDisc = (lineId: string, d: number) => {
    setCart((prev) => prev.map((c) => c.lineId === lineId ? { ...c, discount: Math.max(0, Math.min(100, d)) } : c));
  };
  const setPrice = (lineId: string, p: number) => {
    if (!canOverridePrice) return;
    setCart((prev) => prev.map((c) => c.lineId === lineId ? { ...c, unitPrice: Math.max(0, p) } : c));
  };
  const removeLine = (lineId: string) => {
    setCart((prev) => prev.filter((c) => c.lineId !== lineId));
    if (changeUnitLine === lineId) setChangeUnitLine(null);
  };
  const changeUnit = (lineId: string, unit: CartUnit) => {
    const line = cart.find((c) => c.lineId === lineId);
    const p = line ? getProduct(line.productId) : undefined;
    if (!line || !p) return;
    const oldBase = line.quantity * line.unit.factor;
    const newQty = Math.round((oldBase / unit.factor) * 1000) / 1000;
    if (newQty <= 0 || newQty > stockLeftFor(p.id, lineId, unit.factor) + 1e-6) {
      toast('Cannot switch to that unit with current stock.'); return;
    }
    const newId = `${p.id}::${unit.id}`;
    setCart((prev) => prev.map((c) => c.lineId === lineId ? { ...c, lineId: newId, unit, quantity: newQty, unitPrice: catalogUnitPrice(p, unit), catalogPrice: catalogUnitPrice(p, unit) } : c));
    setChangeUnitLine(null);
    toast(`Unit changed to ${unit.label} (${fmtQty(newQty)}). Review before payment.`, 'success');
  };

  const totals = useMemo(() => {
    let subtotal = 0, vat = 0, discount = 0, count = 0;
    for (const line of cart) {
      const p = getProduct(line.productId);
      if (!p) continue;
      count += line.quantity;
      const l = calcLine(p, line.unit, line.quantity, line.discount, line.unitPrice !== line.catalogPrice ? line.unitPrice : undefined);
      subtotal += l.gross;
      discount += l.discAmount;
      vat += l.vat;
    }
    return { subtotal, vat, discount, total: subtotal - discount + vat, count };
  }, [cart, getProduct, priceFor]);

  const paidTotal = payLines.reduce((a, p) => a + (Number(p.amount) || 0), 0);
  const hasCreditLine = payLines.some((p) => p.method === 'credit');
  const change = Math.max(0, paidTotal - totals.total);
  const remaining = Math.max(0, totals.total - paidTotal);
  const customerOptions = data.customers.filter((c) => c.isActive).map((c) => ({ label: `${c.name} (owing ${formatCurrency(c.creditBalance, s)})`, value: c.id }));

  const openPayment = () => {
    setPayLines([{ method: 'cash', amount: String(Math.ceil(totals.total)), reference: '' }]);
    setPayOpen(true);
  };

  const submit = async () => {
    if (cart.length === 0) return;
    if (remaining > 0.01 && !hasCreditLine) {
      toast(`${formatCurrency(remaining, s)} is still unpaid. Add another payment method or choose Credit.`);
      return;
    }
    if ((hasCreditLine || remaining > 0.01) && !customerId) { toast('Choose the customer for credit or part payment.'); return; }
    setConfirmSale(false);
    setBusy(true);
    try {
      const sale = await completeSale({
        branchId: activeBranchId,
        clientRef: clientRef.current,
        customerId: customerId || undefined,
        items: cart.map((c) => {
          const p = getProduct(c.productId);
          const l = p ? calcLine(p, c.unit, c.quantity, c.discount, c.unitPrice !== c.catalogPrice ? c.unitPrice : undefined) : { price: c.unitPrice, discAmount: 0 };
          return {
            productId: c.productId,
            quantity: c.quantity,
            discount: l.discAmount,
            unitId: c.unit.id === 'base' ? undefined : c.unit.id,
            unitPrice: l.price,
          };
        }),
        payments: payLines
          .map((p) => ({ method: p.method, amount: Number(p.amount) || 0, reference: p.reference.trim() || undefined }))
          .filter((p) => p.amount > 0),
      });
      setCart([]);
      setLastAdded(null);
      setCustomerId('');
      setPayOpen(false);
      setDone(sale);
      clientRef.current = uid('sale');
      toast(`Sale ${sale.invoiceNumber} completed`, 'success');
    } catch (e) {
      // Keep the same clientRef on failure so a retry can never double-charge.
      catchErr(e, 'Could not complete sale');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <PageHeader title={t('sell')} subtitle={`Branch: ${data.branches.find((b) => b.id === activeBranchId)?.name || 'Main'}`} right={
          <View style={{ backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="cart-outline" size={16} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '800', marginLeft: 5 }}>{fmtQty(totals.count)}</Text>
          </View>
        } />

        {user?.role === 'admin' && data.branches.length > 1 ? (
          <Picker label="Selling from branch" value={activeBranchId}
            options={data.branches.filter((b) => b.isActive).map((b) => ({ label: b.name, value: b.id }))}
            onChange={setBranchId} />
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <SearchBar
              value={search}
              onChange={setSearch}
              placeholder={t('type_product_name')}
              onSubmit={handleBarcode}
            />
          </View>
          <Button label={t('scan_barcode')} icon="scan-outline" loading={scanning} onPress={openScanner} style={{ marginBottom: 10 }} />
        </View>
        <Text style={{ color: colors.sub, fontSize: 11, marginBottom: 10 }}>
          Tip: tap a product to add it. For barcodes, tap Scan.
        </Text>

        <FilterChips items={categories} value={category} onChange={setCategory} />

        {quickButtons.length > 0 ? (
          <>
            <SectionTitle title="Quick sale" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: 16, marginBottom: 12 }}>
              {quickButtons.map((qb) => (
                <Pressable
                  key={qb.id}
                  onPress={() => handleQuickSale(qb.id)}
                  style={{ backgroundColor: QUICK_COLORS[qb.color] || colors.primary, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, marginRight: 8, minWidth: 110, alignItems: 'center' }}
                >
                  <Ionicons name="flash-outline" size={16} color="#fff" />
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13, marginTop: 4 }} numberOfLines={1}>{qb.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : null}

        <Divider />
        <SectionTitle title={`Products (${results.length})`} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          {results.length === 0 ? <Text style={{ color: colors.sub, padding: 12 }}>{t('no_products_found')}</Text> : null}
          {results.slice(0, 80).map((p) => {
            const units = unitsOf(p);
            const stock = stockOf(p.id);
            const out = stock <= 0;
            const measured = MEASURED.includes((p.baseUnit || '').toLowerCase());
            const unitLabel = units.length > 1 ? `${units.length} units` : (measured ? p.baseUnit?.toUpperCase() : units[0].label);
            return (
              <Pressable key={p.id} onPress={() => tapProduct(p)} disabled={out}
                style={{ width: '48%', backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.border, marginBottom: 8, overflow: 'hidden', opacity: out ? 0.55 : 1 }}>
                {p.imageUrl ? (
                  <Image source={{ uri: p.imageUrl }} style={{ width: '100%', height: 58 }} resizeMode="cover" />
                ) : (
                  <View style={{ height: 58, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="cube-outline" size={20} color={colors.primary} />
                  </View>
                )}
                <View style={{ padding: 7 }}>
                  <Text style={{ fontWeight: '700', color: colors.text, fontSize: 12 }} numberOfLines={1}>{p.name}</Text>
                  <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
                    <Text style={{ color: colors.primaryDark, fontWeight: '800', fontSize: 12 }}>{formatCurrency(priceFor(p), s)}</Text>
                    <Text style={{ color: colors.sub, fontSize: 9 }}>{unitLabel}</Text>
                  </Row>
                  <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
                    <Text style={{ color: out ? colors.danger : stock <= p.minimumStock ? colors.warning : colors.sub, fontSize: 9, fontWeight: '700' }}>
                      {out ? 'OUT OF STOCK' : `${fmtQty(stock)} ${p.baseUnit || ''}`}
                    </Text>
                    {(units.length > 1 || measured) ? <Ionicons name="scale-outline" size={12} color={colors.primary} /> : null}
                  </Row>
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={{ height: 2, backgroundColor: colors.primary, marginTop: 14, borderRadius: 2, opacity: 0.6 }} />
        <View style={{ backgroundColor: colors.primarySoft, borderRadius: 10, paddingHorizontal: 10, marginTop: 4 }}>
          <SectionTitle title={`Cart (${fmtQty(totals.count)})`} action={
            cart.length > 0 ? <Pressable onPress={() => setConfirmClear(true)}><Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>Clear cart</Text></Pressable> : undefined
          } />
        </View>
        <InfoBanner tone="info" text={t('check_before_pay')} />
        {lastAdded ? <InfoBanner tone="success" icon="checkmark-circle" text={lastAdded} /> : null}
        {cart.length === 0 ? (
          <Card><Text style={{ color: colors.sub }}>{t('cart_empty')}</Text></Card>
        ) : (
          cart.map((line) => {
            const p = getProduct(line.productId);
            if (!p) return null;
            const units = unitsOf(p);
            const measured = MEASURED.includes((p.baseUnit || '').toLowerCase());
            const l = calcLine(p, line.unit, line.quantity, line.discount, line.unitPrice !== line.catalogPrice ? line.unitPrice : undefined);
            return (
              <Card key={line.lineId} style={{ padding: 11 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800', color: colors.text }} numberOfLines={1}>{p.name}</Text>
                    <Text style={{ color: colors.sub, fontSize: 11, marginTop: 2 }}>{formatCurrency(line.unitPrice, s)} / {line.unit.label}</Text>
                  </View>
                  <Text style={{ fontWeight: '800', color: colors.primaryDark, fontSize: 15 }}>
                    {formatCurrency(l.base + l.vat, s)}
                  </Text>
                </Row>
                <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
                  <Row>
                    <Pressable onPress={() => setQty(line.lineId, line.quantity - (measured ? 0.5 : 1))} style={stepper}>
                      <Ionicons name="remove" size={16} color={colors.primary} />
                    </Pressable>
                    <TextInput
                      value={String(fmtQty(line.quantity))}
                      onChangeText={(t) => setQty(line.lineId, Number(t) || 0)}
                      keyboardType="decimal-pad"
                      style={{ width: 52, textAlign: 'center', color: colors.text, fontWeight: '800', fontSize: 15, padding: 0 }}
                    />
                    <Pressable onPress={() => setQty(line.lineId, line.quantity + (measured ? 0.5 : 1))} style={stepper}>
                      <Ionicons name="add" size={16} color={colors.primary} />
                    </Pressable>
                  </Row>
                  <Row>
                    {units.length > 1 ? (
                      <Pressable onPress={() => setChangeUnitLine(changeUnitLine === line.lineId ? null : line.lineId)}
                        style={{ backgroundColor: colors.primarySoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, marginRight: 8 }}>
                        <Text style={{ color: colors.primaryDark, fontWeight: '700', fontSize: 11 }}>{line.unit.label} ▾</Text>
                      </Pressable>
                    ) : null}
                    <View style={{ width: 60, backgroundColor: colors.bg, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 4 }}>
                      <Row>
                        <TextInput value={String(line.discount)} onChangeText={(t) => setDisc(line.lineId, Number(t) || 0)} keyboardType="numeric" style={{ flex: 1, color: colors.text, fontWeight: '700', padding: 0, fontSize: 13 }} />
                        <Text style={{ color: colors.sub, fontSize: 10 }}>%</Text>
                      </Row>
                    </View>
                    <Pressable onPress={() => removeLine(line.lineId)} hitSlop={10} style={{ marginLeft: 8 }}>
                      <Ionicons name="trash-outline" size={18} color={colors.danger} />
                    </Pressable>
                  </Row>
                </Row>
                {canOverridePrice ? (
                  <Row style={{ marginTop: 6 }}>
                    <Text style={{ color: colors.sub, fontSize: 11, marginRight: 8 }}>{t('negotiated_price')}:</Text>
                    <TextInput value={String(line.unitPrice)} onChangeText={(t) => setPrice(line.lineId, Number(t) || 0)}
                      keyboardType="numeric" style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, color: colors.text, fontWeight: '700', fontSize: 12, width: 100 }} />
                    {line.unitPrice !== line.catalogPrice ? (
                      <Pressable onPress={() => setPrice(line.lineId, line.catalogPrice)} style={{ marginLeft: 8 }}>
                        <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>{t('reset')}</Text>
                      </Pressable>
                    ) : null}
                  </Row>
                ) : null}
                {line.unitPrice !== line.catalogPrice ? (
                  <Text style={{ color: colors.warning, fontSize: 10, fontWeight: '700', marginTop: 2 }}>({t('negotiated')})</Text>
                ) : null}
                {changeUnitLine === line.lineId ? (
                  <View style={{ marginTop: 8, flexDirection: 'row', flexWrap: 'wrap' }}>
                    {units.map((u) => (
                      <Pressable key={u.id} onPress={() => changeUnit(line.lineId, u)}
                        style={{ backgroundColor: u.id === line.unit.id ? colors.primary : colors.bg, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginRight: 6, marginBottom: 6, borderWidth: 1, borderColor: colors.border }}>
                        <Text style={{ color: u.id === line.unit.id ? '#fff' : colors.text, fontSize: 11, fontWeight: '700' }}>
                          {u.label} ({formatCurrency(catalogUnitPrice(p, u), s)})
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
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
              <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{t('total')}</Text>
              <Text style={{ fontSize: 19, fontWeight: '900', color: colors.primary }}>{formatCurrency(totals.total, s)}</Text>
            </Row>
            <Button label={t('pay_now')} icon="card-outline" onPress={openPayment} style={{ marginTop: 8 }} />
          </Card>
        ) : null}
      </ScrollView>

      {/* Confirm before adding a tapped product to cart (prevents accidental taps). */}
      <Sheet visible={!!sheetProduct} title={sheetProduct ? `${t('confirm_add_product')} ${sheetProduct.product.name}` : ''} onClose={() => setSheetProduct(null)}>
        {sheetProduct ? (
          <>
            <InfoBanner tone="info" text={t('confirm_add_hint')} />
            <Card style={{ marginBottom: 12 }}>
              <Text style={{ fontWeight: '800', fontSize: 15, color: colors.text }}>{sheetProduct.product.name}</Text>
              <SummaryRow label="Available" value={`${fmtQty(stockLeftFor(sheetProduct.product.id, undefined, sheetProduct.unit.factor))} ${sheetProduct.unit.label}`} />
              <SummaryRow label="Price per unit" value={formatCurrency(catalogUnitPrice(sheetProduct.product, sheetProduct.unit), s)} />
            </Card>
            <Text style={{ color: colors.sub, fontSize: 13, fontWeight: '700', marginBottom: 8 }}>Selling unit</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
              {unitsOf(sheetProduct.product).map((u) => {
                const active = u.id === sheetProduct.unit.id;
                return (
                  <Pressable key={u.id} onPress={() => setSheetProduct({ ...sheetProduct, unit: u })}
                    style={{ backgroundColor: active ? colors.primary : colors.card, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, marginRight: 8, marginBottom: 8, borderWidth: 1, borderColor: active ? colors.primary : colors.border, minWidth: 90, alignItems: 'center' }}>
                    <Text style={{ color: active ? '#fff' : colors.text, fontWeight: '800', fontSize: 13 }}>{u.label}</Text>
                    <Text style={{ color: active ? '#dbeafe' : colors.sub, fontSize: 11, marginTop: 2 }}>{formatCurrency(catalogUnitPrice(sheetProduct.product, u), s)}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Input
              label={`Quantity (${sheetProduct.unit.label})`}
              value={sheetQty}
              onChangeText={setSheetQty}
              keyboardType="decimal-pad"
              placeholder="e.g. 1.5"
            />
            <Card>
              <SummaryRow label="Line total" value={formatCurrency(calcLine(sheetProduct.product, sheetProduct.unit, Number(sheetQty) || 0, 0).total, s)} valueColor={colors.primaryDark} />
            </Card>
            <Button
              label={`${t('add_to_cart')}: ${fmtQty(Number(sheetQty) || 0)} ${sheetProduct.unit.label}`}
              icon="add-circle-outline"
              onPress={() => {
                if (addToCart(sheetProduct.product, sheetProduct.unit, Number(sheetQty))) setSheetProduct(null);
              }}
            />
            <Button label={t('cancel')} variant="outline" onPress={() => setSheetProduct(null)} style={{ marginTop: 8 }} />
          </>
        ) : null}
      </Sheet>

      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(11,21,36,0.55)' }}>
          <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 40 }}>
            <Text style={{ fontSize: 19, fontWeight: '900', color: colors.primary, marginBottom: 4 }}>{t('payment')}</Text>
            <Text style={{ color: colors.sub, fontSize: 13, marginBottom: 14 }}>Total due: {formatCurrency(totals.total, s)} ({fmtQty(totals.count)} items)</Text>

            {payLines.map((pl, idx) => (
              <Card key={idx} style={{ padding: 10, marginBottom: 8 }}>
                <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>Payment {idx + 1}</Text>
                  {payLines.length > 1 ? (
                    <Pressable onPress={() => setPayLines((l) => l.filter((_, i) => i !== idx))}>
                      <Ionicons name="trash-outline" size={16} color={colors.danger} />
                    </Pressable>
                  ) : null}
                </Row>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ marginBottom: 8 }}>
                  {PAY_METHODS.map((m) => (
                    <Pressable key={m.id} onPress={() => setPayLines((l) => l.map((x, i) => i === idx ? { ...x, method: m.id } : x))}
                      style={{ backgroundColor: pl.method === m.id ? colors.primary : colors.bg, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginRight: 6, borderWidth: 1, borderColor: pl.method === m.id ? colors.primary : colors.border }}>
                      <Text style={{ color: pl.method === m.id ? '#fff' : colors.text, fontWeight: '700', fontSize: 11 }}>{m.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Row>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Input label={t('amount_paid_ugx')} keyboardType="numeric" value={pl.amount}
                      onChangeText={(t) => setPayLines((l) => l.map((x, i) => i === idx ? { ...x, amount: t } : x))} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input label="Reference (optional)" value={pl.reference} placeholder="MoMo ID / receipt"
                      onChangeText={(t) => setPayLines((l) => l.map((x, i) => i === idx ? { ...x, reference: t } : x))} />
                  </View>
                </Row>
              </Card>
            ))}

            <Row style={{ marginBottom: 10 }}>
              <Pressable onPress={() => setPayLines((l) => [...l, { method: 'mtn_momo', amount: String(Math.max(0, Math.ceil(remaining))), reference: '' }])}
                style={{ backgroundColor: colors.primarySoft, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7, marginRight: 8 }}>
                <Text style={{ color: colors.primaryDark, fontWeight: '700', fontSize: 12 }}>+ Split payment</Text>
              </Pressable>
              <Pressable onPress={() => setPayLines([{ method: 'cash', amount: String(Math.ceil(totals.total)), reference: '' }])}
                style={{ backgroundColor: colors.primarySoft, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 }}>
                <Text style={{ color: colors.primaryDark, fontWeight: '700', fontSize: 12 }}>Exact amount</Text>
              </Pressable>
            </Row>

            {(hasCreditLine || remaining > 0.01) ? (
              <Picker label="Customer (credit / part payment)" value={customerId} options={customerOptions} onChange={setCustomerId} />
            ) : null}
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ color: colors.sub }}>Change to give</Text>
              <Text style={{ fontWeight: '900', color: change > 0 ? '#0f766e' : colors.text }}>{formatCurrency(change, s)}</Text>
            </Row>
            {hasCreditLine || remaining > 0.01 ? (
              <Text style={{ color: colors.sub, fontSize: 12, marginTop: 4 }}>Balance on credit: {formatCurrency(remaining, s)}</Text>
            ) : remaining > 0 ? (
              <Text style={{ color: colors.danger, fontWeight: '700', marginTop: 4 }}>Short by {formatCurrency(remaining, s)}</Text>
            ) : null}
            <Button label={`Confirm sale - ${formatCurrency(totals.total, s)}`} icon="checkmark-circle-outline"
              onPress={() => setConfirmSale(true)} disabled={busy} />
            <Button label="Back to cart" variant="subtle" onPress={() => setPayOpen(false)} />
          </View>
        </View>
      </Modal>

      <ConfirmModal
        visible={confirmSale}
        title="Complete this sale?"
        message={`${fmtQty(totals.count)} item(s) totaling ${formatCurrency(totals.total, s)}. Stock will be deducted immediately and the receipt will be ready.`}
        confirmLabel="Complete sale"
        tone="primary"
        busy={busy}
        onCancel={() => setConfirmSale(false)}
        onConfirm={submit}
      />
      <ConfirmModal
        visible={confirmClear}
        title="Clear the cart?"
        message="All items currently in the cart will be removed. This cannot be undone."
        confirmLabel="Clear cart"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => { setCart([]); setLastAdded(null); setConfirmClear(false); }}
      />
      <ConfirmModal
        visible={!!rescanPrompt}
        title="Add one more?"
        message={rescanPrompt ? `${rescanPrompt.product.name} (${rescanPrompt.unit.label}) is already in the cart. Add 1 more?` : ''}
        confirmLabel="Add 1 more"
        tone="primary"
        onCancel={() => setRescanPrompt(null)}
        onConfirm={() => {
          if (rescanPrompt) addToCart(rescanPrompt.product, rescanPrompt.unit, 1);
          setRescanPrompt(null);
        }}
      />

      <Modal visible={!!done} transparent animationType="fade" onRequestClose={() => setDone(null)}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,21,36,0.6)', padding: 20 }}>
          <View style={{ backgroundColor: colors.card, borderRadius: 20, padding: 24, width: '100%', alignItems: 'center' }}>
            <Ionicons name="checkmark-circle" size={60} color="#0f766e" />
            <Text style={{ fontSize: 21, fontWeight: '900', color: colors.primary, marginTop: 10 }}>Sale complete!</Text>
            {done ? <Text style={{ color: colors.sub, marginTop: 6 }}>{done.invoiceNumber} - {formatCurrency(done.totalAmount, s)}</Text> : null}
            <Button label="View receipt" icon="receipt-outline" onPress={() => { if (done) { const id = done.id; setDone(null); navigation.navigate('Receipt', { id }); } }} />
            <Button label="New sale" variant="outline" onPress={() => setDone(null)} />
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
      <Text style={{ color: valueColor || colors.text, fontWeight: '700' }}>{value}</Text>
    </Row>
  );
}

const stepper = { width: 30, height: 30, borderRadius: 8, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, alignItems: 'center' as const, justifyContent: 'center' as const };

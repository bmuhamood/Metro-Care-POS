import React, { useState, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import {
  ShoppingCart,
  Search,
  Plus,
  Minus,
  Trash2,
  CreditCard,
  X,
  Printer,
  Check,
  AlertTriangle,
  Zap,
  Barcode,
  Camera,
  Delete,
  Tag,
  RotateCcw,
  UserRound,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { formatCurrency, formatQuantity } from '../../data/seedData';
import { reportError } from '../../utils/errorBus';
import { Product, ProductBarcode, PaymentMethod, QuickSaleButton } from '../../types';
import { api } from '../../services/api';
import { QuantitySheet } from './QuantitySheet';
const BarcodeScannerModal = lazy(() => import('./BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal })));
import { PosGuide } from './PosGuide';
import { printReceipt } from '../../utils/printReceipt';
import { parseScaleBarcode, gramsToBaseQty } from '../../utils/scaleBarcode';
import { can } from '../../utils/permissions';
import { barcodeMatchKeys, barcodesMatch, normalizeBarcode } from '../../utils/barcodeProtocol';

interface CartUnit { id: string; label: string; factor: number; isDefault?: boolean }
interface CartItem {
  lineId: string;          // product + selling unit: the same product in two units is two lines
  product: Product;
  unit: CartUnit;
  quantity: number;        // in the selected selling unit
  discount: number;
  unitPrice: number;       // price of ONE selling unit (sent to server when negotiated)
  catalogPrice?: number;   // original catalog price when unitPrice was overridden
}
interface SplitPayment { method: PaymentMethod; amount: number; reference: string }

const PAY_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'mtn_momo', label: 'MTN MoMo' },
  { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'bank', label: 'Bank' },
  { id: 'card', label: 'Card' },
  { id: 'credit', label: 'Credit (pay later)' },
];

/** Units a product can be sold in. Falls back to a single base unit. */
function unitsOf(product: Product): CartUnit[] {
  const base = (product.baseUnit || 'piece').toUpperCase();
  const list = (product.sellingUnits || []).map((u) => ({ id: u.id, label: u.label, factor: Number(u.factorToBase) || 1, isDefault: u.isDefault }));
  return list.length ? list : [{ id: 'base', label: base === 'PIECE' ? 'Each' : `1 ${base}`, factor: 1 }];
}

export const PointOfSale: React.FC = () => {
  const {
    products,
    categories,
    branchStocks,
    branches,
    currentUser,
    customers,
    createSale,
    quickSaleButtons,
    settings,
  } = useStore();

  const isAdmin = currentUser?.role === 'admin';
  const userBranchId = currentUser?.branchId;

  // For admins, let them select which branch to sell from
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    userBranchId || branches[0]?.id || ''
  );

  // The active branch for this sale session - always a string
  const activeBranchId: string = isAdmin ? selectedBranchId : (userBranchId || branches[0]?.id || '');

  // Per-branch pricing: the active branch's own selling price wins, otherwise the product default.
  const branchStockFor = (productId: string) =>
    branchStocks.find((bs) => bs.productId === productId && bs.branchId === activeBranchId);
  const priceFor = (product: Product) => {
    const own = branchStockFor(product.id)?.sellingPrice;
    const p = own != null && Number.isFinite(own) && own > 0 ? own : product.sellingPrice;
    return Number.isFinite(p) ? p : 0;
  };
  /** Price of one selling unit: the unit's own price if set, else the base price x its size. */
  const unitPrice = (product: Product, u: CartUnit) => {
    const own = (product.sellingUnits || []).find((x) => x.id === u.id)?.price;
    return own != null && Number.isFinite(own) && own > 0 ? own : Math.round(priceFor(product) * (Number.isFinite(u.factor) && u.factor > 0 ? u.factor : 1));
  };
  const baseUsed = (productId: string, exceptLine?: string) =>
    cart.reduce((n, i) => (i.product.id === productId && i.lineId !== exceptLine ? n + i.quantity * i.unit.factor : n), 0);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [payRef, setPayRef] = useState('');
  const [splits, setSplits] = useState<SplitPayment[]>([]);
  const [customQty, setCustomQty] = useState('');
  const [sheetProduct, setSheetProduct] = useState<Product | null>(null);
  const [rescanPrompt, setRescanPrompt] = useState<{ product: Product; unit: CartUnit } | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [showGuide, setShowGuide] = useState(() => {
    try { return localStorage.getItem('pos-guide-seen') !== '1'; } catch { return false; }
  });
  const closeGuide = () => {
    setShowGuide(false);
    try { localStorage.setItem('pos-guide-seen', '1'); } catch { /* private mode: fine */ }
  };
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID());
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [lastSale, setLastSale] = useState<any>(null);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [packageBarcodes, setPackageBarcodes] = useState<ProductBarcode[]>([]);
  const [checkoutError, setCheckoutError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; message: string } | null>(null);
  const [showChangeOnReceipt, setShowChangeOnReceipt] = useState(true);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keypad state: which cart line is selected and what is being typed
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [padMode, setPadMode] = useState<'qty' | 'disc' | 'price'>('qty');
  const [padBuffer, setPadBuffer] = useState('');
  // Discounts / custom prices are permission-gated (admins always allowed)
  const canDiscount = can(currentUser, 'sales.discount') || can(currentUser, 'settings.manage');
  const canCustomPrice =
    can(currentUser, 'sales.custom_price') ||
    can(currentUser, 'sales.discount') ||
    can(currentUser, 'settings.manage');

  // Quick sale buttons visible at the active branch
  const visibleQuickButtons = quickSaleButtons.filter(
    (qb) => qb.isActive && (qb.branchScope === 'all' || qb.branchScope === activeBranchId)
  );

  const QUICK_COLORS: Record<string, string> = {
    emerald: 'bg-emerald-500 hover:bg-emerald-600 active:scale-95',
    blue: 'bg-blue-500 hover:bg-blue-600 active:scale-95',
    orange: 'bg-orange-500 hover:bg-orange-600 active:scale-95',
    purple: 'bg-purple-500 hover:bg-purple-600 active:scale-95',
    red: 'bg-red-500 hover:bg-red-600 active:scale-95',
    cyan: 'bg-cyan-500 hover:bg-cyan-600 active:scale-95',
  };

  // Print the receipt for the sale currently shown in the receipt modal
  const handlePrintLastSale = () => {
    if (!lastSale) return;
    const branch = branches.find((b) => b.id === lastSale.branchId);
    const customer = lastSale.customerId
      ? customers.find((c) => c.id === lastSale.customerId)
      : undefined;

    printReceipt({
      format: settings.receiptFormat,
      taxId: settings.taxId,
      businessName: settings.businessName,
      businessAddress: settings.businessAddress,
      businessPhone: settings.businessPhone,
      logoUrl: settings.logoUrl,
      branchName: branch?.name,
      invoiceNumber: lastSale.invoiceNumber,
      dateTime: new Date(lastSale.createdAt).toLocaleString(),
      cashierName: currentUser ? `${currentUser.firstName} ${currentUser.lastName}` : undefined,
      customerName: customer?.name || 'Walk-in Customer',
      customerPhone: customer?.phone && customer.phone !== 'N/A' ? customer.phone : undefined,
      paymentMethod: lastSale.paymentMethod,
      items: lastSale.items.map((item: any) => {
        const product = products.find((p) => p.id === item.productId);
        return {
          name: product?.name || 'Unknown item',
          quantity: item.quantity,
          unitLabel: item.unitLabel,
          baseQuantity: item.baseQuantity,
          baseUnit: item.baseUnit,
          unitPrice: item.unitPrice,
          total: item.total,
        };
      }),
      subtotal: lastSale.subtotal,
      discount: lastSale.totalDiscount,
      vat: lastSale.totalVat,
      total: lastSale.totalAmount,
      amountPaid: lastSale.amountPaid,
      balance: lastSale.balance,
      footer: settings.receiptFooter,
      isRefunded: !!lastSale.isReturned,
      showChange: showChangeOnReceipt,
    });
  };

  const handleQuickSale = (qb: QuickSaleButton) => {
    const items = qb.items
      .map((i) => {
        const product = products.find((p) => p.id === i.productId);
        if (!product || !product.isActive) return null;
        return { product, qty: i.quantity, stock: getStock(i.productId) };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (items.length === 0) {
      setToast({ ok: false, message: `Products in "${qb.label}" are unavailable.` });
      window.setTimeout(() => setToast(null), 3500);
      return;
    }

    const unmet = items.find((i) => i.stock <= 0);
    if (unmet) {
      setToast({ ok: false, message: `${unmet.product.name} is out of stock.` });
      window.setTimeout(() => setToast(null), 3500);
      return;
    }

    setCart((prev) => {
      const next = [...prev];
      for (const i of items) {
        const u = unitsOf(i.product).find((x) => x.factor === 1) || unitsOf(i.product)[0];
        const line: CartItem = {
          lineId: `${i.product.id}:${u.id}`,
          product: i.product,
          unit: u,
          quantity: i.qty,
          discount: 0,
          unitPrice: unitPrice(i.product, u),
        };
        const existing = next.find((item) => item.lineId === line.lineId);
        if (existing) {
          existing.quantity = parseFloat((existing.quantity + line.quantity).toFixed(4));
        } else {
          next.push(line);
        }
      }
      return next;
    });

    setToast({ ok: true, message: `${qb.label} added to cart. Add more items, then pay.` });
    window.setTimeout(() => setToast(null), 3500);
  };

  const getStock = (productId: string) => {
    const stock = branchStocks.find(
      (bs) => bs.productId === productId && bs.branchId === activeBranchId
    );
    return stock?.quantity || 0;
  };

  const getStockBadge = (product: Product) => {
    const stock = getStock(product.id);
    if (stock <= 0) {
      return { label: 'Out of stock', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' };
    }
    if (stock <= product.minimumStock) {
      return { label: `Low: ${stock}`, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' };
    }
    return { label: `${stock} in stock`, cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' };
  };

  const visibleCategories = categories.filter((cat) => cat.isActive);

  const filteredProducts = products.filter((product) => {
    if (!product.isActive) return false;
    if (activeCategory && product.categoryId !== activeCategory) return false;
    const stock = getStock(product.id);
    const matchesSearch =
      product.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      product.sku.toLowerCase().includes(searchTerm.toLowerCase()) ||
      product.barcode.includes(searchTerm) ||
      (!!normalizeBarcode(searchTerm) && barcodesMatch(product.barcode, normalizeBarcode(searchTerm)));
    return matchesSearch && stock > 0;
  });

  // Line helpers. A discount can never exceed the line's gross value.
  const grossOf = (item: CartItem) => Math.round(item.unitPrice * item.quantity);
  const discOf = (item: CartItem) => Math.min(Math.max(0, Math.round(item.discount)), grossOf(item));

  // UGX is a zero-decimal currency — round every money value to whole shillings.
  // This also kills floating-point dust (e.g. 14160.00000002) that was keeping
  // the "Complete Sale" button disabled when the user typed the exact amount.
  const cartSubtotal = Math.round(
    cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  );

  const cartDiscount = cart.reduce((sum, item) => sum + discOf(item), 0);

  const cartVat = Math.round(
    cart.reduce((sum, item) => {
      const itemTotal = item.unitPrice * item.quantity - discOf(item);
      return sum + (itemTotal * item.product.vatPercent) / 100;
    }, 0)
  );

  const cartTotal = cartSubtotal - cartDiscount + cartVat;

  /** Products sold by weight/volume or in several sizes open the big "How much?" screen; simple items add straight away. */
  const openProduct = (product: Product) => {
    const units = unitsOf(product);
    const measured = ['kg', 'g', 'l', 'ml', 'm', 'cm'].includes((product.baseUnit || '').toLowerCase());
    if (units.length > 1 || measured) setSheetProduct(product);
    else addToCart(product, units[0], 1);
  };

  const flash = (ok: boolean, message: string) => {
    setToast({ ok, message });
    window.setTimeout(() => setToast(null), 3500);
  };

  // Short beep so the cashier gets confirmation without looking at the screen.
  // Runs on a user gesture (scan/add click) so browsers allow audio.
  const playScanSound = (ok: boolean) => {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ok ? 60 : [40, 40, 40]);
    } catch { /* unsupported */ }
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      gain.gain.value = 0.07;
      const beep = (freq: number, start: number, dur: number) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(gain);
        osc.start(ctx.currentTime + start);
        osc.stop(ctx.currentTime + start + dur);
      };
      if (ok) { beep(880, 0, 0.08); beep(1320, 0.1, 0.1); }
      else { beep(220, 0, 0.18); }
      window.setTimeout(() => { ctx.close().catch(() => {}); }, 500);
    } catch { /* audio blocked */ }
  };

  const addToCart = (product: Product, unit?: CartUnit, qty = 1): boolean => {
    const u = unit || unitsOf(product).find((x) => x.isDefault) || unitsOf(product)[0];
    const lineId = `${product.id}:${u.id}`;
    setSelectedLineId(lineId);
    setPadBuffer('');
    setPadMode('qty');
    const free = getStock(product.id) - baseUsed(product.id);
    if (!settings.allowNegativeStock && qty * u.factor > free + 1e-9) {
      flash(false, `Only ${formatQuantity(Math.max(0, free))} ${product.baseUnit || ''} of ${product.name} left.`);
      return false;
    }
    setCart((prev) => {
      const ex = prev.find((i) => i.lineId === lineId);
      if (ex) return prev.map((i) => (i.lineId === lineId ? { ...i, quantity: parseFloat((i.quantity + qty).toFixed(4)) } : i));
      return [...prev, { lineId, product, unit: u, quantity: qty, discount: 0, unitPrice: unitPrice(product, u) }];
    });
    return true;
  };

  const updateQuantity = (lineId: string, delta: number) => {
    const line = cart.find((i) => i.lineId === lineId);
    if (!line) return;
    const q = parseFloat((line.quantity + delta).toFixed(4));
    if (q <= 0) { removeFromCart(lineId); return; }
    setQuantityDirectly(lineId, String(q));
  };

  const setQuantityDirectly = (lineId: string, value: string) => {
    const qty = parseFloat(value);
    if (isNaN(qty)) return;
    if (qty <= 0) { removeFromCart(lineId); return; }
    setCart((prev) => {
      const line = prev.find((i) => i.lineId === lineId);
      if (!line) return prev;
      const free = getStock(line.product.id) - prev.reduce((n, i) => (i.product.id === line.product.id && i.lineId !== lineId ? n + i.quantity * i.unit.factor : n), 0);
      const maxQty = settings.allowNegativeStock ? qty : Math.floor((free / line.unit.factor) * 10000) / 10000;
      const clamped = parseFloat(Math.min(qty, Math.max(0, maxQty)).toFixed(4));
      if (clamped <= 0) return prev;
      return prev.map((i) => (i.lineId === lineId ? { ...i, quantity: clamped } : i));
    });
  };

  const changeUnit = (lineId: string, u: CartUnit) => {
    const line = cart.find((i) => i.lineId === lineId);
    if (!line) return;
    const newId = `${line.product.id}:${u.id}`;
    setCart((prev) => {
      const others = prev.filter((i) => i.lineId !== lineId);
      const merged = others.find((i) => i.lineId === newId);
      if (merged) return others.map((i) => (i.lineId === newId ? { ...i, quantity: parseFloat((i.quantity + line.quantity).toFixed(4)) } : i));
      return prev.map((i) => (i.lineId === lineId ? { ...i, lineId: newId, unit: u, unitPrice: unitPrice(line.product, u), discount: 0 } : i));
    });
    setSelectedLineId(newId);
  };

  const removeFromCart = (lineId: string) => {
    const remaining = cart.filter((item) => item.lineId !== lineId);
    setCart(remaining);
    if (selectedLineId === lineId) {
      setSelectedLineId(remaining.length ? remaining[remaining.length - 1].lineId : null);
      setPadBuffer('');
    }
  };

  const selectLine = (lineId: string) => {
    setSelectedLineId(lineId);
    setPadBuffer('');
  };

  const activeLine = cart.find((i) => i.lineId === selectedLineId) ?? null;

  // Keep the selected cart line visible when the list is long
  useEffect(() => {
    if (!selectedLineId) return;
    document.getElementById(`cart-line-${selectedLineId}`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedLineId, cart.length]);

  // Package barcodes (e.g. 500ml bottle vs carton) are managed in Products → Product Details
  const loadPackageBarcodes = async (): Promise<ProductBarcode[]> => {
    try {
      const rows = await api.listProductBarcodes();
      setPackageBarcodes(rows);
      return rows;
    } catch {
      return packageBarcodes;
    }
  };
  useEffect(() => { loadPackageBarcodes(); }, [activeBranchId]);

  // Cached, indexed lookup so scanned barcodes / SKUs / printed identifiers resolve instantly.
  const productIndex = useMemo(() => {
    const byCode = new Map<string, Product>();
    const known = new Map<string, string>();
    const add = (key: string, product: Product) => {
      const rawKey = key.trim().toLowerCase();
      if (!rawKey) return;
      for (const k of new Set([rawKey, ...barcodeMatchKeys(key)])) {
        if (!byCode.has(k)) byCode.set(k, product);
      }
      const canon = (product.barcode || product.sku || '').trim();
      const ocrKey = normalizeBarcode(rawKey).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (canon && ocrKey.length >= 5 && !known.has(ocrKey)) known.set(ocrKey, canon);
    };
    for (const p of products) {
      if (p.barcode) add(p.barcode, p);
      if (p.sku) add(p.sku, p);
      // Distinctive single-word brand token for OCR fallback (e.g. "Colgate" on packaging).
      const firstWord = (p.name || '').trim().split(/[^A-Za-z0-9]+/)[0] || '';
      if (/^[A-Za-z]{4,}$/.test(firstWord)) {
        const k = firstWord.toUpperCase();
        if (!known.has(k)) known.set(k, (p.barcode || p.sku || '').trim());
      }
    }
    for (const pb of packageBarcodes) {
      const prod = products.find((p) => p.id === pb.productId);
      if (prod) add(pb.barcode, prod);
    }
    return { byCode, known };
  }, [products, packageBarcodes]);

  const setLineDiscount = (lineId: string, amount: number) => {
    setCart((prev) =>
      prev.map((item) =>
        item.lineId === lineId
          ? { ...item, discount: Math.min(Math.max(0, Math.round(amount)), grossOf(item)) }
          : item
      )
    );
  };

  const setLinePrice = (lineId: string, price: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.lineId !== lineId) return item;
        const catalog = item.catalogPrice ?? item.unitPrice;
        const next = Math.max(0, Math.round(price));
        return {
          ...item,
          catalogPrice: catalog,
          unitPrice: next,
          // Keep discount within the new gross
          discount: Math.min(item.discount, Math.round(next * item.quantity)),
        };
      })
    );
  };

  // On-screen keypad: digits replace the value of the selected line (Qty, Discount, or Price)
  const pressKey = (key: string) => {
    if (!activeLine) return;
    const id = activeLine.lineId;

    if (key === 'back') {
      if (padBuffer === '') {
        if (padMode === 'disc') setLineDiscount(id, 0);
        if (padMode === 'price' && activeLine.catalogPrice != null) setLinePrice(id, activeLine.catalogPrice);
        return;
      }
      const next = padBuffer.slice(0, -1);
      setPadBuffer(next);
      if (padMode === 'disc') setLineDiscount(id, next === '' ? 0 : parseFloat(next) || 0);
      else if (padMode === 'price') setLinePrice(id, next === '' ? 0 : parseFloat(next) || 0);
      else if (next !== '' && parseFloat(next) > 0) setQuantityDirectly(id, next);
      return;
    }

    let next = padBuffer;
    if (key === '.') {
      if (padMode === 'disc' || padMode === 'price' || next.includes('.')) return; // whole shillings
      next = next === '' ? '0.' : next + '.';
    } else {
      if (next === '0') next = key;
      else next += key;
    }
    if (next.length > 9) return;
    if (next.includes('.') && next.split('.')[1].length > 4) return; // 4 decimal places max

    setPadBuffer(next);
    const num = parseFloat(next);
    if (padMode === 'disc') setLineDiscount(id, num || 0);
    else if (padMode === 'price') setLinePrice(id, num || 0);
    else if (num > 0) setQuantityDirectly(id, next);
  };

  const resetLineValue = () => {
    if (!activeLine) return;
    setPadBuffer('');
    if (padMode === 'disc') setLineDiscount(activeLine.lineId, 0);
    else if (padMode === 'price' && activeLine.catalogPrice != null) setLinePrice(activeLine.lineId, activeLine.catalogPrice);
    else setQuantityDirectly(activeLine.lineId, '1');
  };

  const clearCart = () => {
    setCart([]);
    setSelectedLineId(null);
    setPadBuffer('');
  };

  const handleBarcodeScan = async (barcode: string) => {
    const raw = barcode.trim();
    if (!raw) return;
    const code = normalizeBarcode(raw) || raw;
    // 1) Package barcodes first - a carton or 500ml bottle can each have its own code
    //    mapped to the right selling unit (and therefore the right stock conversion).
    let hit = packageBarcodes.find((pb) => barcodesMatch(pb.barcode, code) || barcodesMatch(pb.barcode, raw));
    if (!hit) {
      const fresh = await loadPackageBarcodes();
      hit = fresh.find((pb) => barcodesMatch(pb.barcode, code) || barcodesMatch(pb.barcode, raw));
    }
    if (hit) {
      const product = products.find((p) => p.id === hit.productId && p.isActive);
      if (product) {
        const units = unitsOf(product);
        const unit = units.find((u) => hit.unitId && u.id === hit.unitId)
          || units.find((u) => hit.unitLabel && u.label.toLowerCase() === hit.unitLabel.toLowerCase())
          || units.find((u) => u.isDefault)
          || units[0];
        if (cart.some((i) => i.lineId === `${product.id}:${unit.id}`)) {
          setRescanPrompt({ product, unit });
        } else {
          const added = addToCart(product, unit);
          if (added) { playScanSound(true); flash(true, `${product.name} (${unit.label}) added.`); }
          else playScanSound(false);
        }
        setBarcodeInput('');
        return;
      }
    }
    // 2) Cached/indexed primary barcode, SKU, or OCR-matched product identifier.
    //    The matched product's existing SKU is read directly and never overwritten.
    const product = productIndex.byCode.get(code.toLowerCase())
      || productIndex.byCode.get(raw.toLowerCase())
      || products.find((p) => barcodesMatch(p.barcode, code));
    if (product && product.isActive) {
      const unit = unitsOf(product).find((x) => x.isDefault) || unitsOf(product)[0];
      if (cart.some((i) => i.lineId === `${product.id}:${unit.id}`)) {
        setRescanPrompt({ product, unit });
      } else {
        const added = addToCart(product);
        if (added) { playScanSound(true); flash(true, `${product.name} added.`); }
        else playScanSound(false);
      }
      setBarcodeInput('');
      return;
    }
    // Label printed by a weighing scale: the product code and the weight are inside the barcode.
    const scale = parseScaleBarcode(code);
    if (scale) {
      const item = products.find((p) => p.isActive && (p.barcode === scale.plu || p.barcode === `2${scale.plu}`));
      const q = item ? gramsToBaseQty(scale.grams, item.baseUnit || '') : null;
      if (item && q && q > 0) {
        const baseU = unitsOf(item).find((u) => u.factor === 1) || unitsOf(item)[0];
        const added = addToCart(item, baseU, q);
        if (added) { playScanSound(true); flash(true, `${item.name} ${formatQuantity(q)} ${item.baseUnit || ''} added.`); }
        else playScanSound(false);
        setBarcodeInput('');
        return;
      }
      playScanSound(false);
      flash(false, item ? `${item.name} is not sold by weight. Set its unit to KG.` : 'Unknown scale label. Put the 6-digit product code in the product barcode field.');
      return;
    }
    playScanSound(false);
    flash(false, `No product matches ${barcode}. Add it in Products with this barcode, then scan again.`);
  };

  const tenderedNow = (paymentMethod === 'credit' ? 0 : Math.max(0, Math.round(Number.isFinite(amountPaid) ? amountPaid : 0)));
  const tenderedTotal = splits.reduce((n, x) => n + x.amount, 0) + tenderedNow;

  const resetPayment = () => {
    setSplits([]);
    setAmountPaid(0);
    setPayRef('');
    setPaymentMethod('cash');
  };

  const addPartPayment = () => {
    if (paymentMethod === 'credit' || tenderedNow <= 0) return;
    const left = Math.max(0, cartTotal - tenderedTotal);
    setSplits((prev) => [...prev, { method: paymentMethod, amount: tenderedNow, reference: payRef.trim() }]);
    setPayRef('');
    setAmountPaid(left);
    setPaymentMethod(paymentMethod === 'cash' ? 'mtn_momo' : 'cash');
  };

  const handlePayment = async () => {
    if (isProcessing) return;
    setCheckoutError('');

    if (cart.length === 0) {
      setCheckoutError('Your cart is empty. Add products before checking out.');
      return;
    }

    const payments: SplitPayment[] = [
      ...splits,
      ...(tenderedNow > 0 ? [{ method: paymentMethod, amount: tenderedNow, reference: payRef.trim() }] : []),
    ];
    const shortfall = cartTotal - tenderedTotal;

    if (shortfall > 0 && paymentMethod !== 'credit') {
      setCheckoutError(
        `${formatCurrency(shortfall)} is still unpaid. Enter the full amount, add another payment method, or choose Credit for the balance.`
      );
      return;
    }
    if (shortfall > 0 && !selectedCustomer) {
      setCheckoutError('Credit and part payments need a customer. Select a customer in the cart, or add one from Customers.');
      return;
    }

    setIsProcessing(true);
    try {
      // The SERVER prices the sale, checks stock and permissions, and numbers the invoice.
      // The same clientRef is reused on retry, so a double-tap or a bad network can never create two sales.
      const sale = await createSale({
        branchId: activeBranchId,
        customerId: selectedCustomer || undefined,
        clientRef,
        items: cart.map((item) => ({
          productId: item.product.id,
          unitId: item.unit.id === 'base' ? undefined : item.unit.id,
          qty: item.quantity,
          discount: discOf(item),
          // Always send unitPrice so negotiated prices persist; server still validates permission
          unitPrice: item.unitPrice,
        })),
        payments: payments.map((x) => ({ method: x.method, amount: x.amount, reference: x.reference })),
      });

      // Receipts show money handed over, and a negative balance means the customer still owes.
      setLastSale({ ...sale, amountPaid: sale.amountPaid + sale.change, balance: sale.change > 0 ? sale.change : -sale.balance });
      const buyer = selectedCustomer ? customers.find((c) => c.id === selectedCustomer) : undefined;
      setWhatsappNumber(buyer?.phone && buyer.phone !== 'N/A' ? buyer.phone : '');
      setShowPaymentModal(false);
      setShowReceiptModal(true);
      setCart([]);
      setSelectedCustomer('');
      resetPayment();
      setClientRef(crypto.randomUUID());
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed. Please try again.');
      reportError(err, 'Checkout');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCustomAmount = (value: string) => {
    const cleaned = value.replace(/[^0-9.]/g, '');
    if (cleaned === '') { setAmountPaid(0); return; }
    const num = Number(cleaned);
    setAmountPaid(Number.isFinite(num) ? num : 0);
  };

  const handleQuickAmount = (amount: number) => {
    setAmountPaid(amount);
  };

  const keyBase =
    'h-11 [@media(max-height:860px)]:h-10 rounded-xl text-xl font-semibold border transition-all active:scale-95 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60 disabled:opacity-40 disabled:active:scale-100 flex items-center justify-center select-none';
  const keyDigit = `${keyBase} bg-white dark:bg-slate-700 border-slate-200 dark:border-slate-600 text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-600`;
  const keyMode = (active: boolean, tone: 'emerald' | 'amber') =>
    `${keyBase} text-base ${
      active
        ? tone === 'emerald'
          ? 'bg-emerald-600 border-emerald-600 text-white'
          : 'bg-amber-500 border-amber-500 text-white'
        : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
    }`;

  const openPayment = () => {
    if (cart.length === 0) return;
    setCheckoutError('');
    setSplits([]);
    setPayRef('');
    setPaymentMethod('cash');
    setAmountPaid(cartTotal);
    setShowPaymentModal(true);
  };

  const fieldCls =
    'w-full h-11 pl-10 pr-3 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl text-base text-slate-800 dark:text-white placeholder:text-slate-400 focus:ring-4 focus:ring-emerald-400/40 focus:border-emerald-500 outline-none';

  return (
    <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 lg:h-[calc(100dvh-9rem)] pb-16 lg:pb-0">
      {/* ───────── RIGHT: products (shown first on phones) ───────── */}
      <div className="flex-1 min-w-0 flex flex-col lg:min-h-0 order-1 lg:order-2">
        {/* Search / barcode / branch */}
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <div className="flex-1 min-w-48 relative">
            <Search size={20} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search products…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={fieldCls}
            />
          </div>
          <div className="w-full sm:w-52 relative">
            <Barcode size={20} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Scan barcode…"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && barcodeInput) {
                  handleBarcodeScan(barcodeInput);
                }
              }}
              className={fieldCls}
            />
          </div>
          <button
            type="button"
            onClick={() => setShowScanner(true)}
            title="Scan Product with camera"
            aria-label="Scan Product with camera"
            className="h-11 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white flex items-center justify-center gap-2 text-sm font-semibold transition-all outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60"
          >
            <Camera size={18} />
            <span className="hidden sm:inline">Scan</span>
          </button>
          {isAdmin && (
            <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Branch
              <select
                value={selectedBranchId}
                onChange={(e) => {
                  setSelectedBranchId(e.target.value);
                  clearCart(); // Clear cart when switching branches
                }}
                className="h-11 px-3 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl text-sm font-semibold normal-case tracking-normal text-slate-800 dark:text-white focus:ring-4 focus:ring-emerald-400/40 outline-none"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Category buttons */}
        {visibleCategories.length > 0 && (
          <div className="flex items-stretch gap-2 overflow-x-auto pb-2 mb-1 -mx-1 px-1">
            {['', ...visibleCategories.map((cat) => cat.id)].map((catId) => {
              const cat = catId ? categories.find((x) => x.id === catId) : null;
              const active = catId === activeCategory;
              return (
                <button
                  key={catId || 'all'}
                  onClick={() => setActiveCategory(catId)}
                  className={`shrink-0 min-w-28 h-12 px-5 rounded-xl text-[15px] font-bold transition-all active:scale-95 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60 ${
                    active
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
                      : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 dark:text-emerald-100'
                  }`}
                >
                  {cat ? cat.name : 'All Products'}
                </button>
              );
            })}
          </div>
        )}

        {/* Quick Sale Buttons — one tap adds the pack to the cart, then the cashier pays */}
        {visibleQuickButtons.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-1">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5 shrink-0 pr-1">
              <Zap size={15} className="text-amber-500" />
              Quick Add
            </p>
            {visibleQuickButtons.map((qb) => (
              <button
                key={qb.id}
                onClick={() => handleQuickSale(qb)}
                className={`${QUICK_COLORS[qb.color] || QUICK_COLORS.emerald} shrink-0 h-10 text-white rounded-xl px-4 text-sm font-bold whitespace-nowrap shadow-sm transition-all flex items-center gap-1.5 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60`}
                title={`Add to cart: ${qb.items.map((i) => `${products.find((p) => p.id === i.productId)?.name || ''} × ${formatQuantity(i.quantity)}`).join(', ')}`}
              >
                <Zap size={15} />
                {qb.label}
              </button>
            ))}
          </div>
        )}

        {/* Product tiles */}
        <div className="flex-1 lg:overflow-y-auto lg:min-h-0 -mx-1 px-1 pb-2">
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2">
            {filteredProducts.map((product) => {
              const badge = getStockBadge(product);
              const inCart = cart.find((i) => i.product.id === product.id);
              return (
                <button
                  key={product.id}
                  onClick={() => openProduct(product)}
                  className={`group relative flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-slate-800 border-2 shadow-sm hover:shadow-lg active:scale-[0.97] transition-all text-left outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60 ${
                    inCart
                      ? 'border-emerald-500'
                      : 'border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                  }`}
                >
                  <div className="relative w-full h-20 sm:h-24 bg-slate-50 dark:bg-slate-700/40 flex items-center justify-center overflow-hidden">
                    {product.imageUrl ? (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-300 dark:text-slate-500 group-hover:text-emerald-500 transition-colors">
                        <ShoppingCart size={26} />
                      </div>
                    )}
                    {inCart && (
                      <span className="absolute top-1.5 right-1.5 min-w-6 h-6 px-1.5 rounded-full bg-emerald-600 text-white text-xs font-extrabold tabular-nums flex items-center justify-center shadow-lg ring-2 ring-white dark:ring-slate-800">
                        {formatQuantity(inCart.quantity)}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 flex flex-col justify-between gap-1 px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-900/25 border-t border-emerald-100 dark:border-emerald-900/50">
                    <p className="font-bold text-slate-900 dark:text-white text-[13px] leading-snug line-clamp-2 min-h-[2.1rem]">
                      {product.name}
                    </p>
                    <div className="flex flex-wrap items-end justify-between gap-x-1.5 gap-y-0.5">
                      <p className="text-emerald-700 dark:text-emerald-300 font-black text-base leading-none">
                        {formatCurrency(priceFor(product))}
                      </p>
                      <span className={`inline-flex px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          {filteredProducts.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500">
              <ShoppingCart size={48} className="mb-4 opacity-50" />
              <p className="text-lg font-semibold">No products found</p>
              {(searchTerm || activeCategory) && (
                <button
                  onClick={() => {
                    setSearchTerm('');
                    setActiveCategory('');
                  }}
                  className="mt-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  Clear search and category filter
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ───────── LEFT: order, keypad and payment ───────── */}
      <div className="order-2 lg:order-1 lg:w-[22rem] xl:w-[25rem] 2xl:w-[28rem] lg:shrink-0 lg:min-h-0 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col">
        {/* Header */}
        <div className="px-4 pt-3 pb-2 flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            Current Order
            <button type="button" onClick={() => setShowGuide(true)} aria-label="How to use the till" title="How to use the till" className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 text-sm font-black">?</button>
            <span className="text-sm font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
              {cart.length}
            </span>
          </h3>
          {cart.length > 0 && (
            <button
              onClick={clearCart}
              className="text-sm font-semibold text-slate-500 hover:text-red-600 flex items-center gap-1 px-2 py-1 rounded-lg outline-none focus-visible:ring-4 focus-visible:ring-red-300/60"
            >
              <Trash2 size={15} /> Clear
            </button>
          )}
        </div>

        {/* Cart lines */}
        <div className="flex-1 min-h-28 overflow-y-auto px-2 pb-2 border-t border-slate-100 dark:border-slate-700/60 pt-2 space-y-1">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center py-8 text-slate-400">
              <ShoppingCart size={44} className="mb-3 opacity-60" />
              <p className="font-semibold text-slate-500 dark:text-slate-400">Cart is empty</p>
              <p className="text-sm">Tap a product to add it</p>
            </div>
          ) : (
            cart.map((item) => {
              const selected = item.lineId === selectedLineId;
              const disc = discOf(item);
              return (
                <div
                  key={item.lineId}
                  id={`cart-line-${item.lineId}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => selectLine(item.lineId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectLine(item.lineId);
                    }
                  }}
                  className={`rounded-xl px-3 py-2 cursor-pointer border-2 transition-colors outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/50 ${
                    selected
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-700/40'
                  }`}
                >
                  <div className="flex justify-between items-start gap-3">
                    <p className="font-bold text-base leading-snug text-slate-900 dark:text-white">
                      {item.product.name}
                    </p>
                    <p className="font-extrabold text-base tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {formatCurrency(grossOf(item) - disc)}
                    </p>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                    <span
                      className={`px-2 py-0.5 rounded-md border font-bold tabular-nums text-slate-900 dark:text-white bg-white dark:bg-slate-900 ${
                        selected && padMode === 'qty' ? 'border-emerald-500' : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {formatQuantity(item.quantity)}
                    </span>
                    <span>
                      {item.unit.label} × {formatCurrency(item.unitPrice)}
                      {item.catalogPrice != null && item.catalogPrice !== item.unitPrice && (
                        <span className="ml-1 text-amber-600 dark:text-amber-400 text-xs font-semibold">(negotiated)</span>
                      )}
                    </span>
                  </div>
                  {disc > 0 && (
                    <p className="mt-0.5 text-sm italic text-red-600 dark:text-red-400">
                      Discount −{formatCurrency(disc)}
                    </p>
                  )}
                  {(
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setPadBuffer('');
                          updateQuantity(item.lineId, -1);
                        }}
                        className="w-11 h-11 flex items-center justify-center bg-white dark:bg-slate-700 border-2 border-slate-300 dark:border-slate-600 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-600 active:scale-95 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60"
                        title="Decrease by 1"
                        aria-label="Decrease quantity by 1"
                      >
                        <Minus size={20} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setPadBuffer('');
                          updateQuantity(item.lineId, 1);
                        }}
                        className="w-11 h-11 flex items-center justify-center bg-white dark:bg-slate-700 border-2 border-slate-300 dark:border-slate-600 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-600 active:scale-95 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60"
                        title="Increase by 1"
                        aria-label="Increase quantity by 1"
                      >
                        <Plus size={20} />
                      </button>
                      <span className="flex-1 text-center text-base font-black tabular-nums">{formatQuantity(item.quantity)} {item.unit.label}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromCart(item.lineId);
                        }}
                        className="h-11 px-3 flex items-center gap-1.5 text-sm font-bold text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-xl hover:bg-red-50 dark:hover:bg-red-900/20 active:scale-95 outline-none focus-visible:ring-4 focus-visible:ring-red-300/60"
                        aria-label={`Remove ${item.product.name}`}
                      >
                        <Trash2 size={16} /> Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Totals */}
        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/30">
          {(cartDiscount > 0 || cartVat > 0) && (
            <div className="space-y-0.5 mb-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Subtotal</span>
                <span className="tabular-nums text-slate-700 dark:text-slate-200">{formatCurrency(cartSubtotal)}</span>
              </div>
              {cartDiscount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Discount</span>
                  <span className="tabular-nums text-red-600 dark:text-red-400">−{formatCurrency(cartDiscount)}</span>
                </div>
              )}
              {cartVat > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">VAT (18%)</span>
                  <span className="tabular-nums text-slate-700 dark:text-slate-200">{formatCurrency(cartVat)}</span>
                </div>
              )}
            </div>
          )}
          <div className="flex items-baseline justify-between">
            <span className="text-lg font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-200">Total</span>
            <span className="text-3xl font-black tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatCurrency(cartTotal)}
            </span>
          </div>
        </div>

        {/* Customer + keypad + payment */}
        <div className="px-4 pb-3 pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
          <div className="relative">
            <UserRound size={20} className={`absolute left-3 top-1/2 -translate-y-1/2 ${paymentMethod === 'credit' && !selectedCustomer ? 'text-orange-500' : 'text-emerald-600'}`} />
            <select
              value={selectedCustomer}
              onChange={(e) => setSelectedCustomer(e.target.value)}
              aria-label="Customer — pick this first to sell on credit"
              className={`w-full h-10 pl-10 pr-3 bg-white dark:bg-slate-700 border rounded-xl text-base font-semibold focus:ring-4 outline-none ${
                paymentMethod === 'credit' && !selectedCustomer
                  ? 'border-orange-400 text-orange-700 dark:text-orange-300 focus:ring-orange-400/40 focus:border-orange-500 animate-pulse'
                  : 'border-slate-200 dark:border-slate-600 text-emerald-700 dark:text-emerald-300 focus:ring-emerald-400/40 focus:border-emerald-500'
              }`}
            >
              <option value="">Walk-in Customer</option>
              {customers
                .filter((c) => c.isActive)
                .map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
            </select>
            {paymentMethod === 'credit' && !selectedCustomer && (
              <p className="mt-1 text-xs font-semibold text-orange-600 dark:text-orange-400">
                Pick a customer here for the credit sale (not Walk-in)
              </p>
            )}
          </div>

          <button type="button" onClick={() => setShowMore(!showMore)} className="w-full text-sm font-semibold text-slate-500 hover:text-slate-700 py-1">
            {showMore ? 'Hide extra options ▲' : 'More options (keypad, discount) ▼'}
          </button>

          {/* Selling units for the selected product: Quarter KG, Half KG ... Custom */}
          {showMore && activeLine && (() => {
            const units = unitsOf(activeLine.product);
            const baseUnit = units.find((u) => u.factor === 1) || units[0];
            if (units.length < 2 && !activeLine.product.baseUnit) return null;
            return (
              <div aria-label="Selling unit" className="flex flex-wrap gap-1.5">
                {units.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => (u.id === activeLine.unit.id ? addToCart(activeLine.product, u) : changeUnit(activeLine.lineId, u))}
                    className={`h-9 px-3 rounded-lg text-sm font-bold border transition-all active:scale-95 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60 ${
                      u.id === activeLine.unit.id
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-emerald-50'
                    }`}
                    title={u.id === activeLine.unit.id ? 'Tap again to add one more' : `Sell in ${u.label}`}
                  >
                    {u.label}
                  </button>
                ))}
                <button
                  onClick={() => { changeUnit(activeLine.lineId, baseUnit); setPadMode('qty'); setPadBuffer(''); }}
                  className="h-9 px-3 rounded-lg text-sm font-bold border border-dashed border-emerald-500 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 active:scale-95"
                  title="Type any quantity, e.g. 0.35"
                >
                  Custom
                </button>
                <label className="lg:hidden flex items-center gap-1 text-sm font-semibold text-slate-600 w-full">
                  Qty
                  <input
                    inputMode="decimal"
                    value={customQty !== '' ? customQty : String(activeLine.quantity)}
                    onFocus={() => setCustomQty(String(activeLine.quantity))}
                    onChange={(e) => { setCustomQty(e.target.value); setQuantityDirectly(activeLine.lineId, e.target.value); }}
                    onBlur={() => setCustomQty('')}
                    className="flex-1 h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-center font-bold"
                  />
                  <span className="text-xs text-slate-500">{activeLine.unit.label}</span>
                </label>
              </div>
            );
          })()}

          {/* Keypad (tablet / desktop) */}
          <div className={`${showMore ? 'hidden lg:grid' : 'hidden'} grid-cols-4 gap-2`} role="group" aria-label="Quantity keypad">
            {['1', '2', '3'].map((k) => (
              <button key={k} onClick={() => pressKey(k)} disabled={!activeLine} className={keyDigit}>{k}</button>
            ))}
            <button
              onClick={() => { setPadMode('qty'); setPadBuffer(''); }}
              disabled={!activeLine}
              className={keyMode(padMode === 'qty', 'emerald')}
            >
              Qty
            </button>
            {['4', '5', '6'].map((k) => (
              <button key={k} onClick={() => pressKey(k)} disabled={!activeLine} className={keyDigit}>{k}</button>
            ))}
            <button
              onClick={() => { setPadMode('disc'); setPadBuffer(''); }}
              disabled={!activeLine || !canDiscount}
              title={canDiscount ? 'Discount in UGX for the selected item' : 'Discounts need manager permission'}
              className={`${keyMode(padMode === 'disc', 'amber')} gap-1`}
            >
              <Tag size={14} /> Disc
            </button>
            {['7', '8', '9'].map((k) => (
              <button key={k} onClick={() => pressKey(k)} disabled={!activeLine} className={keyDigit}>{k}</button>
            ))}
            <button
              onClick={() => { setPadMode('price'); setPadBuffer(''); }}
              disabled={!activeLine || !canCustomPrice}
              title={canCustomPrice ? 'Set negotiated unit price (UGX)' : 'Custom price needs permission'}
              className={`${keyMode(padMode === 'price', 'amber')} text-sm`}
            >
              Price
            </button>
            <button
              onClick={() => pressKey('.')}
              disabled={!activeLine || padMode === 'disc' || padMode === 'price'}
              className={keyDigit}
            >
              .
            </button>
            <button onClick={() => pressKey('0')} disabled={!activeLine} className={keyDigit}>0</button>
            <button onClick={() => pressKey('back')} disabled={!activeLine} aria-label="Backspace" className={keyDigit}>
              <Delete size={22} />
            </button>
            <button
              onClick={resetLineValue}
              disabled={!activeLine}
              title={padMode === 'disc' ? 'Remove discount' : 'Reset quantity to 1'}
              aria-label="Reset"
              className={`${keyBase} bg-slate-100 dark:bg-slate-700/60 border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600`}
            >
              <RotateCcw size={18} />
            </button>
          </div>

          <button
            onClick={openPayment}
            disabled={cart.length === 0}
            className="w-full h-16 [@media(max-height:860px)]:h-14 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:bg-slate-300 dark:disabled:bg-slate-600 disabled:text-slate-500 text-white text-xl font-black tracking-widest uppercase rounded-2xl shadow-lg shadow-emerald-600/25 disabled:shadow-none transition-all flex items-center justify-center gap-3 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60"
          >
            <CreditCard size={24} />
            {cart.length ? `PAY ${formatCurrency(cartTotal)}` : 'Payment'}
          </button>
        </div>
      </div>

      {showGuide && <PosGuide onClose={closeGuide} />}

      {showScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            onDetected={(code) => handleBarcodeScan(code)}
            onClose={() => setShowScanner(false)}
            knownIdentifiers={productIndex.known}
          />
        </Suspense>
      )}

      {rescanPrompt && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-sm p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-800 dark:text-white">Add one more?</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
              {rescanPrompt.product.name} ({rescanPrompt.unit.label}) is already in the cart. Add 1 more?
            </p>
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={() => setRescanPrompt(null)}
                className="flex-1 py-2.5 rounded-lg border border-slate-200 dark:border-slate-600 font-medium text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const added = addToCart(rescanPrompt.product, rescanPrompt.unit, 1);
                  if (added) { playScanSound(true); flash(true, `${rescanPrompt.product.name} added.`); }
                  else playScanSound(false);
                  setRescanPrompt(null);
                }}
                className="flex-1 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-semibold"
              >
                Add 1 more
              </button>
            </div>
          </div>
        </div>
      )}

      {sheetProduct && (
        <QuantitySheet
          product={sheetProduct}
          units={unitsOf(sheetProduct)}
          priceOf={(u) => unitPrice(sheetProduct, u)}
          freeBase={settings.allowNegativeStock ? Infinity : getStock(sheetProduct.id) - baseUsed(sheetProduct.id)}
          onClose={() => setSheetProduct(null)}
          onAdd={(u, qty) => {
            addToCart(sheetProduct, u, qty);
            setSheetProduct(null);
          }}
        />
      )}

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md max-h-[92vh] overflow-y-auto my-auto">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-slate-800 dark:text-white">
                  Payment
                </h3>
                <button
                  onClick={() => {
                    setShowPaymentModal(false);
                    setCheckoutError('');
                  }}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                >
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-6">
              {/* Checkout Error Banner */}
              {checkoutError && (
                <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg flex items-start gap-2 text-red-600 dark:text-red-400">
                  <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
                  <span className="text-sm">{checkoutError}</span>
                </div>
              )}

              {/* Total Display */}
              <div className="text-center mb-4">
                <p className="text-slate-500 mb-1">Amount Due</p>
                <p className="text-5xl font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(cartTotal)}
                </p>
              </div>

              {/* Part payments already taken */}
              {splits.length > 0 && (
                <div className="mb-3 rounded-xl border border-slate-200 dark:border-slate-600 divide-y divide-slate-100 dark:divide-slate-700">
                  {splits.map((x, idx) => (
                    <div key={idx} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="font-semibold">{PAY_METHODS.find((m) => m.id === x.method)?.label || x.method}{x.reference ? ` · ${x.reference}` : ''}</span>
                      <span className="flex items-center gap-3 tabular-nums font-bold">
                        {formatCurrency(x.amount)}
                        <button onClick={() => setSplits((prev) => prev.filter((_, i) => i !== idx))} className="text-red-500 text-xs font-bold" aria-label="Remove payment">Remove</button>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Payment Methods */}
              <div className="grid grid-cols-3 gap-2 mb-4">
                {PAY_METHODS.map((method) => (
                  <button
                    key={method.id}
                    onClick={() => {
                      setPaymentMethod(method.id);
                      setAmountPaid(method.id === 'credit' ? 0 : Math.max(0, cartTotal - splits.reduce((n, x) => n + x.amount, 0)));
                    }}
                    className={`h-14 rounded-2xl border-2 text-[15px] font-bold transition-all outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60 active:scale-95 ${
                      paymentMethod === method.id
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    {method.label}
                  </button>
                ))}
              </div>

              {paymentMethod !== 'credit' && (
                <>
                  <div className="mb-3">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                      Amount ({PAY_METHODS.find((m) => m.id === paymentMethod)?.label})
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={amountPaid === 0 ? '' : String(amountPaid)}
                      onChange={(e) => handleCustomAmount(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl text-3xl font-black text-center focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
                      placeholder="0"
                    />
                  </div>
                  {paymentMethod !== 'cash' && (
                    <input
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder={paymentMethod === 'bank' || paymentMethod === 'card' ? 'Reference (optional)' : 'Transaction ID / phone (optional)'}
                      className="w-full mb-3 px-3 h-11 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl text-sm outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  )}
                  <div className="grid grid-cols-5 gap-2 mb-3">
                    {[5000, 10000, 20000, 50000].map((amount) => (
                      <button
                        key={amount}
                        onClick={() => handleQuickAmount(amount)}
                        className="py-3 text-base font-bold bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl transition-colors active:scale-95"
                      >
                        {amount / 1000}K
                      </button>
                    ))}
                    <button
                      onClick={() => handleQuickAmount(Math.max(0, cartTotal - splits.reduce((n, x) => n + x.amount, 0)))}
                      className="py-3 text-sm font-bold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 rounded-xl transition-colors active:scale-95"
                    >
                      Exact
                    </button>
                  </div>
                  {tenderedTotal < cartTotal && tenderedNow > 0 && (
                    <button
                      onClick={addPartPayment}
                      className="w-full py-2.5 mb-3 border-2 border-dashed border-emerald-400 text-emerald-700 dark:text-emerald-300 rounded-xl text-sm font-bold hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
                    >
                      + Add as part payment, then pay the rest another way
                    </button>
                  )}
                </>
              )}

              {/* Change / remaining */}
              {tenderedTotal > 0 && (() => {
                const settled = tenderedTotal >= cartTotal;
                return (
                  <div className={`p-4 rounded-xl text-center mb-4 ${settled ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-red-50 dark:bg-red-900/20'}`}>
                    <p className={`text-sm ${settled ? 'text-emerald-600' : 'text-red-600'}`}>{settled ? 'Change to give' : 'Remaining'}</p>
                    <p className={`text-2xl font-bold ${settled ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {formatCurrency(Math.abs(tenderedTotal - cartTotal))}
                    </p>
                  </div>
                );
              })()}

              {(paymentMethod === 'credit' || (tenderedTotal < cartTotal && tenderedTotal > 0)) && (
                <div className="mb-3 p-3 bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg">
                  <p className="text-sm text-orange-700 dark:text-orange-400 flex items-start gap-2">
                    <CreditCard size={16} className="mt-0.5 flex-shrink-0" />
                    <span>
                      <strong>On credit:</strong> <strong>{formatCurrency(Math.max(0, cartTotal - tenderedTotal))}</strong> will be added to{' '}
                      {selectedCustomer ? "the customer's account" : 'a customer account — select a customer in the cart first'}.
                    </span>
                  </p>
                </div>
              )}

              <div className="sticky bottom-0 -mx-6 -mb-6 px-6 pb-6 pt-3 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700">
              <button
                onClick={handlePayment}
                disabled={cart.length === 0 || isProcessing}
                className="w-full h-16 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-600 text-white text-xl font-black tracking-wide uppercase rounded-2xl shadow-lg shadow-emerald-600/25 disabled:shadow-none transition-all flex items-center justify-center gap-2 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60"
              >
                {isProcessing ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Processing…
                  </>
                ) : (
                  <>
                    <Check size={20} />
                    {tenderedTotal < cartTotal ? 'Complete Credit Sale' : 'Complete Payment'}
                  </>
                )}
              </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Modal */}
      {showReceiptModal && lastSale && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-sm max-h-[92vh] overflow-y-auto my-auto">
            {/* Receipt Content */}
            <div className="p-6" id="receipt">
              <div className="text-center mb-4">
                <h2 className="text-xl font-bold">{settings.businessName || 'Metro Care POS'}</h2>
                {settings.businessAddress && (
                  <p className="text-xs text-slate-500">{settings.businessAddress}</p>
                )}
                {settings.businessPhone && (
                  <p className="text-xs text-slate-500">{settings.businessPhone}</p>
                )}
              </div>

              <div className="border-t border-dashed border-slate-300 my-4" />

              <div className="text-sm space-y-1 mb-4">
                <div className="flex justify-between">
                  <span className="text-slate-500">Invoice:</span>
                  <span className="font-medium">{lastSale.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Branch:</span>
                  <span className="font-medium">
                    {branches.find((b) => b.id === lastSale.branchId)?.name || 'Unknown'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Date:</span>
                  <span>
                    {new Date(lastSale.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Time:</span>
                  <span>
                    {new Date(lastSale.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Cashier:</span>
                  <span>
                    {currentUser?.firstName} {currentUser?.lastName}
                  </span>
                </div>
                {/* Customer Name */}
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer:</span>
                  <span className="font-medium">
                    {lastSale.customerId
                      ? customers.find((c) => c.id === lastSale.customerId)?.name || 'Walk-in Customer'
                      : 'Walk-in Customer'}
                  </span>
                </div>
                {/* Customer Phone (if available) */}
                {lastSale.customerId && (() => {
                  const customer = customers.find((c) => c.id === lastSale.customerId);
                  return customer?.phone && customer.phone !== 'N/A' ? (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Phone:</span>
                      <span>{customer.phone}</span>
                    </div>
                  ) : null;
                })()}
                {/* Payment Method */}
                <div className="flex justify-between">
                  <span className="text-slate-500">Payment:</span>
                  <span className="font-medium uppercase">
                    {lastSale.paymentMethod.replace('_', ' ')}
                  </span>
                </div>
              </div>

              <div className="border-t border-dashed border-slate-300 my-4" />

              <div className="text-sm space-y-2 mb-4">
                {lastSale.items.map((item: any, index: number) => {
                  const product = products.find(
                    (p) => p.id === item.productId
                  );
                  return (
                    <div key={index}>
                      <div className="flex justify-between">
                        <span className="font-medium">{product?.name || 'Item'}</span>
                      </div>
                      <div className="flex justify-between text-slate-500">
                        <span>
                          {formatQuantity(item.quantity)} {item.unitLabel || ''} x {formatCurrency(item.unitPrice)}
                        </span>
                        <span>{formatCurrency(item.total)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-dashed border-slate-300 my-4" />

              <div className="text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subtotal:</span>
                  <span>{formatCurrency(lastSale.subtotal)}</span>
                </div>
                {lastSale.totalDiscount > 0 && (
                  <div className="flex justify-between text-red-500">
                    <span>Discount:</span>
                    <span>-{formatCurrency(lastSale.totalDiscount)}</span>
                  </div>
                )}
                {lastSale.totalVat > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">VAT:</span>
                    <span>{formatCurrency(lastSale.totalVat)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-lg pt-2 border-t border-slate-300">
                  <span>Total:</span>
                  <span>{formatCurrency(lastSale.totalAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Amount received:</span>
                  <span>{formatCurrency(lastSale.amountPaid)}</span>
                </div>
                {/* Show Change for cash sales (positive balance) */}
                {lastSale.balance > 0 && (
                  <div className="flex justify-between text-emerald-600 font-medium">
                    <span>Change to give customer:</span>
                    <span>{formatCurrency(lastSale.balance)}</span>
                  </div>
                )}
                {/* Show Outstanding Balance for credit sales (negative balance) */}
                {lastSale.balance < 0 && (
                  <div className="mt-3 p-2 bg-orange-50 border-2 border-orange-300 rounded">
                    <div className="flex justify-between text-orange-700 font-bold">
                      <span>BALANCE OWED:</span>
                      <span>{formatCurrency(Math.abs(lastSale.balance))}</span>
                    </div>
                    <p className="text-xs text-orange-600 mt-1 text-center">
                      *** CREDIT SALE - Payment Pending ***
                    </p>
                  </div>
                )}
              </div>

              <div className="text-center mt-6 text-xs text-slate-500">
                <p>Thank you for shopping with us!</p>
                <p>Visit us again</p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="p-4 border-t border-slate-200 flex flex-col gap-3">
              {lastSale.balance > 0 && (
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={showChangeOnReceipt}
                    onChange={(e) => setShowChangeOnReceipt(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
                  />
                  Show change to give customer on receipt
                </label>
              )}
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <span className="whitespace-nowrap font-medium">WhatsApp no.</span>
                <input
                  type="tel"
                  inputMode="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="07XX XXX XXX (optional)"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:border-green-500"
                />
              </label>
              <div className="flex flex-wrap gap-3">
              <button
                onClick={() => handlePrintLastSale()}
                className="flex-1 min-w-[7rem] py-2 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-colors"
              >
                <Printer size={16} />
                Print
              </button>
              <button
                onClick={() => {
                  if (!lastSale) return;
                  const digits = whatsappNumber.replace(/\D/g, '');
                  // Uganda default: if local 07... convert to 2567...
                  let wa = digits;
                  if (wa.startsWith('0') && wa.length === 10) wa = '256' + wa.slice(1);
                  const lines = [
                    `*${settings.businessName || 'Receipt'}*`,
                    `Invoice: ${lastSale.invoiceNumber}`,
                    `Date: ${new Date(lastSale.createdAt).toLocaleString()}`,
                    '',
                    ...lastSale.items.map((item: any) => {
                      const product = products.find((p) => p.id === item.productId);
                      return `• ${product?.name || 'Item'} ${formatQuantity(item.quantity)} ${item.unitLabel || ''} x ${formatCurrency(item.unitPrice)} = ${formatCurrency(item.total)}`;
                    }),
                    '',
                    `Total: ${formatCurrency(lastSale.totalAmount)}`,
                    `Paid: ${formatCurrency(lastSale.amountPaid)}`,
                    lastSale.balance < 0 ? `Balance due: ${formatCurrency(-lastSale.balance)}` : '',
                    '',
                    settings.receiptFooter || 'Thank you!',
                  ].filter(Boolean).join('\n');
                  const url = wa.length >= 9
                    ? `https://wa.me/${wa}?text=${encodeURIComponent(lines)}`
                    : `https://wa.me/?text=${encodeURIComponent(lines)}`;
                  window.open(url, '_blank', 'noopener,noreferrer');
                }}
                className="flex-1 min-w-[7rem] py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-colors"
              >
                WhatsApp
              </button>
              <button
                onClick={() => {
                  setShowReceiptModal(false);
                  setLastSale(null);
                }}
                className="flex-1 min-w-[7rem] py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-colors"
              >
                <Check size={16} />
                Done
              </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast feedback for quick sales */}
      {toast && (
        <div
          className={`fixed top-20 left-1/2 -translate-x-1/2 z-[80] px-4 py-3 rounded-xl shadow-lg text-sm font-medium text-white max-w-[90vw] text-center transition-all ${
            toast.ok ? 'bg-emerald-600' : 'bg-red-600'
          }`}
        >
          {toast.ok ? <Check size={18} className="inline-block mr-1 -mt-0.5" /> : <AlertTriangle size={18} className="inline-block mr-1 -mt-0.5" />}
          {toast.message}
        </div>
      )}

      {/* Mobile sticky checkout bar — always visible on phones when cart has items */}
      {cart.length > 0 && !showPaymentModal && !showReceiptModal && (
        <div className="lg:hidden fixed bottom-[60px] left-0 right-0 z-30 px-3 pb-1">
          <button
            onClick={() => {
              setCheckoutError('');
              setPaymentMethod('cash');
              setAmountPaid(cartTotal);
              setShowPaymentModal(true);
            }}
            className="w-full flex items-center justify-between gap-3 px-5 py-3.5 bg-emerald-500 hover:bg-emerald-600 active:scale-[0.99] text-white rounded-2xl shadow-xl shadow-emerald-500/30 transition-all"
          >
            <span className="flex items-center gap-2 font-semibold">
              <ShoppingCart size={20} />
              Payment
              <span className="bg-white/20 rounded-full px-2 py-0.5 text-xs">
                {cart.length} item{cart.length !== 1 ? 's' : ''}
              </span>
            </span>
            <span className="font-bold text-lg">{formatCurrency(cartTotal)}</span>
          </button>
        </div>
      )}
    </div>
  );
};

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, uid, emptySettings, AppData, User, Branch, Product, Category, Supplier, Sale, SaleItem, BranchStock, StockMovement, StockRequest, StockRequestItem, StockAddition, StockTransfer, TransferItem, Customer, CreditSale, Notification, AuditLog, Expense, Capital, AccountBalance, Settings } from '../lib/api';
import { todayISO } from '../lib/format';
import { setTheme, getThemeMode, ThemeMode } from '../theme';

const SESSION_KEY = 'mcpos-session-legacy';
const THEME_KEY = 'mcpos-theme';

function emptyData(): AppData {
  return {
    users: [], branches: [], categories: [], suppliers: [], customers: [], products: [], productBarcodes: [],
    branchStocks: [], stockMovements: [], sales: [], stockTransfers: [], notifications: [],
    auditLogs: [], expenses: [], creditSales: [], accountBalances: [], capitals: [],
    stockRequests: [], stockAdditions: [], quickSaleButtons: [], settings: emptySettings(),
  };
}

const byId = <T extends { id: string }>(list: T[]) => {
  const m: Record<string, T> = {};
  list.forEach((i) => { m[i.id] = i; });
  return m;
};

export interface CompleteSaleParams {
  items: { productId: string; quantity: number; discount: number; unitId?: string; unitPrice?: number }[];
  paymentMethod?: string;
  amountPaid?: number;
  payments?: { method: string; amount: number; reference?: string }[];
  customerId?: string;
  branchId?: string;
  clientRef?: string;
}

interface Ctx {
  user: User | null;
  data: AppData;
  loading: boolean;
  refreshing: boolean;
  offline: boolean;
  flash: { type: 'success' | 'error' | 'warning'; text: string } | null;
  clearFlash: () => void;
  notify: (text: string) => void;
  toast: (text: string, type?: 'success' | 'error' | 'warning') => void;
  catchErr: (e: unknown, msg: string) => void;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
  myBranch: Branch | null;
  getStock: (productId: string) => number;
  getProduct: (id: string) => Product | undefined;
  getCustomer: (id: string) => Customer | undefined;
  getBranch: (id: string | null | undefined) => Branch | undefined;
  getUser: (id: string) => User | undefined;
  lowStock: Product[];
  todaySales: Sale[];
  todayRevenue: number;
  outstandingCredit: number;
  hasPerm: (module: string) => boolean;
  themeMode: ThemeMode;
  setThemeMode: (m: ThemeMode) => void;
  subscription: any;
  subscriptionWarning: string | null;
  subscriptionBlocked: boolean;
  refreshSubscription: () => Promise<void>;
  submitPayment: (input: { planId: string; months: number; method: string; reference: string; amount?: number }) => Promise<void>;
  // entity actions
  saveProduct: (p: Product, image?: { uri: string; name: string }) => Promise<void>;
  saveCategory: (c: Category) => Promise<void>;
  saveSupplier: (s: Supplier) => Promise<void>;
  saveCustomer: (c: Customer) => Promise<void>;
  saveUser: (u: User, password?: string) => Promise<void>;
  saveSettings: (s: Settings) => Promise<void>;
  completeSale: (p: CompleteSaleParams) => Promise<Sale>;
  returnSale: (saleId: string, reason: string, items?: { saleItemId: string; qty: number }[]) => Promise<void>;
  adjustStock: (productId: string, delta: number, reason: string) => Promise<void>;
  createTransfer: (toBranchId: string, items: TransferItem[], notes: string) => Promise<void>;
  completeTransfer: (id: string, received: Record<string, number>) => Promise<void>;
  addStockRequest: (items: { productId: string; quantity: number }[], notes: string) => Promise<void>;
  approveStockRequest: (id: string, approved: Record<string, number>) => Promise<void>;
  rejectStockRequest: (id: string, reason: string) => Promise<void>;
  addExpense: (category: string, description: string, amount: number) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  payCredit: (creditId: string, amount: number) => Promise<void>;
  addCapital: (amount: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const Ctx = createContext<Ctx>(null as any);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [data, setData] = useState<AppData>(emptyData());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [flash, setFlash] = useState<Ctx['flash']>(null);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(getThemeMode());
  const [subscription, setSubscription] = useState<any>(null);
  const [subscriptionWarning, setSubscriptionWarning] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(THEME_KEY).then((saved) => {
      const m = saved === 'dark' ? 'dark' : saved === 'light' ? 'light' : null;
      if (m && m !== getThemeMode()) { setTheme(m); setThemeModeState(m); }
    }).catch(() => {});
  }, []);

  const setThemeMode = useCallback((m: ThemeMode) => {
    setTheme(m);
    setThemeModeState(m);
    AsyncStorage.setItem(THEME_KEY, m).catch(() => {});
  }, []);

  const dataRef = useRef(data);
  const userRef = useRef(user);
  const loadData = useCallback(async () => {
    const d = await api.loadAll();
    setOffline(false);
    dataRef.current = d;
    setData(d);
  }, []);

  const clearFlash = useCallback(() => setFlash(null), []);
  const notify = useCallback((text: string) => setFlash({ type: 'success', text }), []);
  const toast = useCallback((text: string, type: 'success' | 'error' | 'warning' = 'warning') => setFlash({ type, text }), []);
  const catchErr = useCallback((e: unknown, msg: string) => {
    const raw = (() => {
      if (e instanceof Error) return e.message;
      if (typeof e === 'string') return e;
      if (e && typeof e === 'object') {
        const any = e as any;
        return String(any.message || any.error_description || any.error || any.details || any.hint || msg || 'Something went wrong.');
      }
      return String(e || msg || 'Something went wrong.');
    })();
    if (/fetch|network|internet|connection|timeout|offline|unreachable|failed to fetch|network request failed/i.test(raw)) {
      setOffline(true);
      setFlash({ type: 'error', text: "You're offline or the server is unreachable. Please check your connection and try again." });
      return;
    }
    const clean = !raw || raw === '[object Object]' ? msg : raw;
    setFlash({ type: 'error', text: clean || msg || 'Something went wrong. Please try again.' });
  }, []);

  const push = useCallback(<K extends keyof AppData>(key: K, value: AppData[K]) => {
    dataRef.current = { ...dataRef.current, [key]: value };
    setData(dataRef.current);
  }, []);

  const add = useCallback(<T,>(key: 'notifications' | 'auditLogs', ...items: T[]) => {
    const list = [...(dataRef.current[key] as unknown as T[])];
    list.unshift(...items);
    push(key, list as never);
  }, [push]);

  const saveAudit = useCallback((action: string, module: string, description: string) => {
    const log: AuditLog = {
      id: uid('log'), action, module, description,
      userId: userRef.current?.id || '', branchId: userRef.current?.branchId || undefined,
      createdAt: todayISO(),
    };
    add('auditLogs', log);
    api.saveAudit(log).catch((e) => catchErr(e, 'Failed to save audit log'));
  }, [add, catchErr]);

  const saveNotification = useCallback((type: string, title: string, message: string, branchId?: string) => {
    const n: Notification = { id: uid('ntf'), type, title, message, branchId, isRead: false, createdAt: todayISO() };
    add('notifications', n);
    api.saveNotification(n).catch((e) => catchErr(e, 'Failed to save notification'));
  }, [add, catchErr]);

  const daysUntil = (iso?: string | null) => iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000) : null;

  const refreshSubscription = useCallback(async () => {
    try {
      const sub = await api.mySubscription();
      setSubscription(sub);
      if (!sub) { setSubscriptionWarning(null); return; }
      const end = sub.periodEnd || sub.trialEndsAt;
      const left = daysUntil(end);
      const graceLeft = daysUntil(sub.graceEndsAt);
      const blocked = sub.writable === false;
      let warning: string | null = null;
      if (blocked) {
        warning = 'Your subscription has ended. Selling and editing are paused until your payment is confirmed.';
      } else if (sub.status === 'past_due' || (graceLeft !== null && graceLeft <= 7 && (left === null || left <= 0))) {
        warning = `Payment overdue. You have ${Math.max(0, graceLeft ?? 7)} day(s) of grace left to pay before the app is blocked.`;
      } else if (left !== null && left <= 7) {
        warning = `Your subscription ends in ${Math.max(0, left)} day(s). Please pay now; a 7-day grace allowance applies after expiry.`;
      }
      setSubscriptionWarning(warning);
      if (warning && !dataRef.current.notifications.some((n) => n.type === 'subscription' && n.message === warning)) {
        saveNotification('subscription', blocked ? 'Subscription paused' : 'Subscription payment reminder', warning);
      }
    } catch {
      // Offline: keep last known subscription status.
    }
  }, [saveNotification]);

  const submitPayment = useCallback(async (input: { planId: string; months: number; method: string; reference: string; amount?: number }) => {
    await api.submitSubscriptionPayment(input);
    await refreshSubscription();
  }, [refreshSubscription]);

  const requireWritable = useCallback(() => {
    if (subscription && subscription.writable === false) {
      throw new Error('Subscription expired. Submit a payment to unlock selling and editing.');
    }
  }, [subscription]);

  const boot = useCallback(async () => {
    try {
      // The Supabase session (kept in AsyncStorage by the client) is the only credential; the profile
      // is re-read from the database so a stale or edited local copy can never grant access.
      const u = await api.loadMyProfile().catch(() => null);
      if (u) {
        setUser(u);
        userRef.current = u;
        try { await loadData(); } catch { /* offline boot ok */ }
        await refreshSubscription();
      }
    } catch (e) {
      catchErr(e, 'Failed to restore session');
    } finally {
      setLoading(false);
    }
  }, [loadData, catchErr, refreshSubscription]);

  useEffect(() => { boot(); }, [boot]);

  const login = useCallback(async (username: string, password: string) => {
    const u = await api.login(username, password);
    setUser(u);
    userRef.current = u;
    await loadData();
    await refreshSubscription();
    api.saveUser({ ...u, lastLogin: todayISO() } as User).catch(() => {});
  }, [loadData, refreshSubscription]);

  const logout = useCallback(async () => {
    await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
    await api.signOut().catch(() => {});
    setUser(null);
    userRef.current = null;
    setSubscription(null);
    setSubscriptionWarning(null);
    setData(emptyData());
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
      await refreshSubscription();
    } catch {
      setOffline(true);
    } finally {
      setRefreshing(false);
    }
  }, [loadData, refreshSubscription]);

  const myBranch = user?.branchId ? data.branches.find((b) => b.id === user.branchId) || null : null;
  const getStock = useCallback((productId: string) => {
    const rows = dataRef.current.branchStocks.filter((s) => s.productId === productId);
    const mine = rows.find((s) => s.branchId === userRef.current?.branchId);
    return mine ? mine.quantity : 0;
  }, []);
  const getProduct = useCallback((id: string) => byId(dataRef.current.products)[id], []);
  const getCustomer = useCallback((id: string) => byId(dataRef.current.customers)[id], []);
  const getBranch = useCallback((id: string | null | undefined) => id ? byId(dataRef.current.branches)[id] : undefined, []);
  const getUser = useCallback((id: string) => byId(dataRef.current.users)[id], []);

  const productsById = data ? byId(data.products) : {} as Record<string, Product>;
  const lowStock = data.products.filter((p) => p.isActive && getStock(p.id) <= p.minimumStock);
  const scopedSales = data.sales.filter((s) => user?.role === 'admin' || !user?.branchId || s.branchId === user.branchId);
  const todaySales = scopedSales.filter((s) => new Date(s.createdAt).toDateString() === new Date().toDateString());
  const todayRevenue = todaySales.filter((s) => s.paymentMethod !== 'credit').reduce((a, s) => a + s.amountPaid, 0);
  const CREDIT_OPEN = ['pending', 'partial', 'outstanding'];
  const outstandingCredit = data.creditSales.filter((c) => CREDIT_OPEN.includes(c.status) && (user?.role === 'admin' || !user?.branchId || c.branchId === user.branchId)).reduce((a, c) => a + c.balance, 0);
  const hasPerm = useCallback((module: string) => {
    if (userRef.current?.role === 'admin') return true;
    const denied = ['stock', 'stock-approval', 'capital', 'transfers', 'credits', 'reports', 'users', 'audit', 'settings'];
    return !denied.includes(module);
  }, []);

  // ---------- ENTITY ACTIONS ----------
  const saveProduct = useCallback(async (p: Product, image?: { uri: string; name: string; mimeType?: string }) => {
    requireWritable();
    let imageUrl = p.imageUrl;
    if (image) imageUrl = await api.uploadImage(image.uri, image.name, p.id, image.mimeType);
    const final: Product = { ...p, imageUrl };
    const list = dataRef.current.products.filter((x) => x.id !== p.id);
    push('products', [...list, final]);
    await api.saveProduct(final);
    saveAudit('create/update', 'products', `Saved product "${p.name}"`);
  }, [push, saveAudit, requireWritable]);

  const saveCategory = useCallback(async (c: Category) => {
    const list = dataRef.current.categories.filter((x) => x.id !== c.id);
    push('categories', [...list, c]);
    await api.saveCategory(c);
    saveAudit('create/update', 'categories', `Saved category "${c.name}"`);
  }, [push, saveAudit]);

  const saveSupplier = useCallback(async (s: Supplier) => {
    const list = dataRef.current.suppliers.filter((x) => x.id !== s.id);
    push('suppliers', [...list, s]);
    await api.saveSupplier(s);
    saveAudit('create/update', 'suppliers', `Saved supplier "${s.name}"`);
  }, [push, saveAudit]);

  const saveCustomer = useCallback(async (c: Customer) => {
    const list = dataRef.current.customers.filter((x) => x.id !== c.id);
    push('customers', [...list, c]);
    await api.saveCustomer(c);
    saveAudit('create/update', 'customers', `Saved customer "${c.name}"`);
  }, [push, saveAudit]);

  const saveUser = useCallback(async (u: User, password?: string) => {
    const list = dataRef.current.users.filter((x) => x.id !== u.id);
    push('users', [...list, u]);
    await api.saveUser(u, password);
    saveAudit('create/update', 'users', `Saved user "${u.username}"`);
    if (u.id === userRef.current?.id) {
      const next = { ...userRef.current, ...u };
      userRef.current = next;
      setUser(next);
    }
  }, [push, saveAudit]);

  const saveSettings = useCallback(async (s: Settings) => {
    push('settings', s);
    await api.saveSettings(s);
    saveAudit('update', 'settings', 'Updated business settings');
  }, [push, saveAudit]);

  const requireBranch = (me: User | null): string => {
    if (!me) throw new Error('You are not signed in. Please sign in again.');
    if (!me.branchId) {
      throw new Error('Your account has no branch assigned. Open Settings and assign your branch (or ask the admin to do it in Users) before managing stock, sales, expenses or credit.');
    }
    return me.branchId;
  };

  // ---------- POS ----------
  const completeSale = useCallback(async (params: CompleteSaleParams): Promise<Sale> => {
    requireWritable();
    const me = userRef.current;
    if (!me) throw new Error('Not logged in');
    const branchId = params.branchId || requireBranch(me);

    // Server-side atomic sale: prices, VAT, discounts, unit conversion, stock deduction,
    // invoice numbering, payments and credit records all match the web POS exactly.
    const methodMap: Record<string, string> = { cash: 'cash', mobile_money: 'mtn_momo', bank: 'bank', credit: 'credit' };
    const raw = await api.createSale({
      branchId,
      clientRef: params.clientRef || uid('sale-ref'),
      customerId: params.customerId,
      items: params.items.map((it) => ({
        productId: it.productId,
        unitId: it.unitId,
        qty: it.quantity,
        discount: it.discount || 0,
        ...(it.unitPrice != null ? { unitPrice: it.unitPrice } : {}),
      })),
      payments: params.payments && params.payments.length > 0
        ? params.payments
        : [{ method: methodMap[params.paymentMethod || 'cash'] || 'cash', amount: params.amountPaid ?? 0 }],
    });

    // Reload from cloud so stock, sales history, credits and notifications stay fresh.
    try { await loadData(); } catch { /* keep returned sale even if refresh fails */ }

    const sale: Sale = {
      id: String(raw.id),
      invoiceNumber: String(raw.invoiceNumber || ''),
      branchId: String(raw.branchId || branchId),
      customerId: raw.customerId ? String(raw.customerId) : undefined,
      userId: String(raw.userId || me.id),
      items: (raw.items || []).map((i: any) => ({
        id: String(i.id || ''), productId: String(i.productId),
        quantity: Number(i.quantity || 0), unitPrice: Number(i.unitPrice || 0),
        discount: Number(i.discount || 0), vatAmount: Number(i.vatAmount || 0),
        total: Number(i.total || 0),
      })),
      subtotal: Number(raw.subtotal || 0), totalDiscount: Number(raw.totalDiscount || 0),
      totalVat: Number(raw.totalVat || 0), totalAmount: Number(raw.totalAmount || 0),
      amountPaid: Number(raw.amountPaid || 0), balance: Number(raw.balance || 0),
      paymentMethod: String(raw.paymentMethod || params.paymentMethod || params.payments?.[0]?.method || 'cash'),
      profit: 0, createdAt: String(raw.createdAt || todayISO()), isReturned: false,
    };
    return sale;
  }, [loadData, requireBranch, requireWritable]);

  const myBranchName = (me: User) => dataRef.current.branches.find((b) => b.id === me.branchId)?.name || '';

  // ---------- STOCK ----------
  const adjustStock = useCallback(async (productId: string, delta: number, reason: string) => {
    const me = userRef.current;
    if (!me) throw new Error('Not logged in');
    const branchId = requireBranch(me);
    const mbrName = dataRef.current.branches.find((b) => b.id === branchId)?.name || '';
    const existing = dataRef.current.branchStocks.find((s) => s.productId === productId && s.branchId === branchId);
    const prev = existing?.quantity || 0;
    const next = Math.max(0, prev + delta);
    const stockRow: BranchStock = { id: existing ? existing.id : uid('bst'), productId, branchId, quantity: next, lastUpdated: todayISO() };
    const mov: StockMovement = { id: uid('smv'), productId, branchId, movementType: delta > 0 ? 'adjustment_in' : 'adjustment_out', quantity: Math.abs(delta), previousStock: prev, newStock: next, reason, userId: me.id, createdAt: todayISO() };
    const stocks = dataRef.current.branchStocks.filter((s) => s.id !== stockRow.id);
    push('branchStocks', [...stocks, stockRow]);
    push('stockMovements', [mov, ...dataRef.current.stockMovements]);
    await Promise.all([api.saveStock(stockRow), api.saveMovement(mov)]);
    const p = byId(dataRef.current.products)[productId];
    if (p && next <= p.minimumStock) saveNotification('low-stock', 'Low stock', `${p.name} in ${mbrName} is now ${next} (min ${p.minimumStock}).`, branchId);
    saveAudit('adjust_stock', 'stock', `Adjusted ${p?.name || productId} by ${delta} in ${mbrName} (${reason})`);
  }, [push, saveAudit, catchErr, saveNotification, requireBranch]);

  // ---------- TRANSFERS ----------
  const createTransfer = useCallback(async (toBranchId: string, items: TransferItem[], notes: string) => {
    const me = userRef.current;
    if (!me) throw new Error('Not logged in');
    const fromBranchId = requireBranch(me);
    const t: StockTransfer = { id: uid('trf'), fromBranchId, toBranchId, status: 'pending', notes, createdBy: me.id, createdAt: todayISO(), items };
    push('stockTransfers', [t, ...dataRef.current.stockTransfers]);
    await api.saveTransfer(t);
    saveNotification('transfer', 'New stock transfer', `Transfer ${t.id.slice(-6)} pending to ${getBranch(toBranchId)?.name || toBranchId}.`, toBranchId);
    saveAudit('create', 'transfers', `Created transfer of ${items.length} item(s) to ${getBranch(toBranchId)?.name || toBranchId}`);
  }, [push, saveAudit, saveNotification, getBranch, requireBranch]);

  const completeTransfer = useCallback(async (id: string, received: Record<string, number>) => {
    const me = userRef.current;
    if (!me) throw new Error('Not logged in');
    const t = dataRef.current.stockTransfers.find((x) => x.id === id);
    if (!t) throw new Error('Transfer not found');
    const nextItems = t.items.map((i) => ({ ...i, receivedQuantity: received[i.productId] ?? i.quantity }));
    const updated: StockTransfer = { ...t, items: nextItems, status: 'completed', completedAt: todayISO() };
    push('stockTransfers', dataRef.current.stockTransfers.map((x) => x.id === id ? updated : x));

    const transferBranch = t.toBranchId;
    for (const item of nextItems) {
      const qty = item.receivedQuantity ?? item.quantity;
      if (qty <= 0) continue;
      const fromRow = dataRef.current.branchStocks.find((s) => s.productId === item.productId && s.branchId === t.fromBranchId);
      const toRow = dataRef.current.branchStocks.find((s) => s.productId === item.productId && s.branchId === transferBranch);
      const fromPrev = fromRow?.quantity || 0;
      const addToRow: BranchStock = { id: toRow ? toRow.id : uid('bst'), productId: item.productId, branchId: transferBranch, quantity: (toRow?.quantity || 0) + qty, lastUpdated: todayISO() };
      const stocks = dataRef.current.branchStocks.filter((s) => s.id !== addToRow.id);
      push('branchStocks', [...stocks, addToRow]);
      api.saveStock(addToRow).catch(() => {});
      if (fromRow) {
        push('branchStocks', dataRef.current.branchStocks.map((s) => s.id === fromRow.id ? { ...s, quantity: Math.max(0, fromPrev - qty), lastUpdated: todayISO() } : s));
        api.saveStock({ ...fromRow, quantity: Math.max(0, fromPrev - qty), lastUpdated: todayISO() }).catch(() => {});
      }
    }
    await api.saveTransfer(updated);
    saveAudit('complete', 'transfers', `Completed transfer ${id.slice(-6)}`);
  }, [push, saveAudit, catchErr]);

  // ---------- STOCK REQUESTS ----------
  const addStockRequest = useCallback(async (items: { productId: string; quantity: number }[], notes: string) => {
    const me = userRef.current;
    if (!me) throw new Error('Not logged in');
    const branchId = requireBranch(me);
    const reqItems: StockRequestItem[] = items.map((i) => {
      const p = byId(dataRef.current.products)[i.productId];
      return { productId: i.productId, requestedQuantity: i.quantity, unitCost: p?.buyingPrice || 0, totalCost: (p?.buyingPrice || 0) * i.quantity };
    });
    const req: StockRequest = {
      id: uid('req'), requestNumber: `REQ-${Math.floor(100000 + Math.random() * 900000)}`,
      branchId, requestedBy: me.id, items: reqItems,
      totalCost: reqItems.reduce((a, i) => a + i.totalCost, 0),
      status: 'pending', notes, createdAt: todayISO(), updatedAt: todayISO(),
    };
    push('stockRequests', [req, ...dataRef.current.stockRequests]);
    await api.saveRequest(req);
    saveNotification('stock-request', 'New stock request', `${req.requestNumber} for ${myBranchName(me)} (${req.items.length} item(s)).`);
    saveAudit('create', 'stock-requests', `Submitted ${req.requestNumber}`);
  }, [push, saveAudit, saveNotification, requireBranch]);

  const approveStockRequest = useCallback(async (id: string, approved: Record<string, number>) => {
    const me = userRef.current;
    const req = dataRef.current.stockRequests.find((x) => x.id === id);
    if (!req) throw new Error('Request not found');
    const items = req.items.map((i) => ({ ...i, approvedQuantity: approved[i.productId] ?? i.requestedQuantity }));
    const updated: StockRequest = { ...req, items, status: 'approved', approvedBy: me?.id, approvedAt: todayISO(), updatedAt: todayISO() };
    push('stockRequests', dataRef.current.stockRequests.map((x) => x.id === id ? updated : x));
    let totalCost = 0;
    for (const it of items) {
      const qty = it.approvedQuantity || 0;
      if (qty <= 0) continue;
      totalCost += it.unitCost * qty;
      const row = dataRef.current.branchStocks.find((s) => s.productId === it.productId && s.branchId === req.branchId);
      const nr: BranchStock = { id: row ? row.id : uid('bst'), productId: it.productId, branchId: req.branchId, quantity: (row?.quantity || 0) + qty, lastUpdated: todayISO() };
      push('branchStocks', [...dataRef.current.branchStocks.filter((s) => s.id !== nr.id), nr]);
      api.saveStock(nr).catch(() => {});
    }
    const addition: StockAddition = { id: uid('add'), requestId: req.id, branchId: req.branchId, addedBy: me?.id || '', items, totalCost, addedAt: todayISO() };
    push('stockAdditions', [addition, ...dataRef.current.stockAdditions]);
    await Promise.all([api.saveRequest(updated), api.saveAddition(addition)]);
    saveNotification('stock-request', 'Request approved', `${req.requestNumber} was approved.`, req.branchId);
    saveAudit('approve', 'stock-requests', `Approved ${req.requestNumber}`);
  }, [push, saveAudit, saveNotification]);

  const rejectStockRequest = useCallback(async (id: string, reason: string) => {
    const me = userRef.current;
    const req = dataRef.current.stockRequests.find((x) => x.id === id);
    if (!req) throw new Error('Request not found');
    const updated: StockRequest = { ...req, status: 'rejected', rejectionReason: reason, approvedBy: me?.id, approvedAt: todayISO(), updatedAt: todayISO() };
    push('stockRequests', dataRef.current.stockRequests.map((x) => x.id === id ? updated : x));
    await api.saveRequest(updated);
    saveNotification('stock-request', 'Request rejected', `${req.requestNumber} was rejected.`, req.branchId);
    saveAudit('reject', 'stock-requests', `Rejected ${req.requestNumber}`);
  }, [push, saveAudit, saveNotification]);

  // ---------- EXPENSES ----------
  const addExpense = useCallback(async (category: string, description: string, amount: number) => {
    const me = userRef.current;
    if (!me) throw new Error('Not logged in');
    const branchId = requireBranch(me);
    const e: Expense = { id: uid('exp'), branchId, category, description, amount, date: todayISO(), recordedBy: me.id, createdAt: todayISO() };
    push('expenses', [e, ...dataRef.current.expenses]);
    await api.saveExpense(e);
    saveAudit('create', 'expenses', `Recorded expense ${category} ${amount}`);
  }, [push, saveAudit, requireBranch]);

  const deleteExpense = useCallback(async (id: string) => {
    push('expenses', dataRef.current.expenses.filter((x) => x.id !== id));
    await api.deleteExpense(id);
    saveAudit('delete', 'expenses', `Deleted expense ${id.slice(-6)}`);
  }, [push, saveAudit]);

  // ---------- SALE RETURNS ----------
  const returnSale = useCallback(async (saleId: string, reason: string, items?: { saleItemId: string; qty: number }[]) => {
    requireWritable();
    await api.returnSale(saleId, reason, items);
    try { await loadData(); } catch { /* keep going */ }
    saveAudit('return', 'sales', `Returned items on sale ${saleId.slice(-6)}: ${reason}`);
  }, [loadData, saveAudit, requireWritable]);

  // ---------- CREDITS ----------
  const payCredit = useCallback(async (creditId: string, amount: number) => {
    const cr = dataRef.current.creditSales.find((x) => x.id === creditId);
    if (!cr) throw new Error('Credit record not found');
    const newPaid = cr.amountPaid + amount;
    const newBal = Math.max(0, cr.balance - amount);
    const updated: CreditSale = { ...cr, amountPaid: newPaid, balance: newBal, status: newBal <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'pending', updatedAt: todayISO() };
    push('creditSales', dataRef.current.creditSales.map((x) => x.id === creditId ? updated : x));
    api.saveCredit(updated).catch(() => {});
    const cust = byId(dataRef.current.customers)[cr.customerId];
    if (cust) {
      push('customers', dataRef.current.customers.map((c) => c.id === cust.id ? { ...c, creditBalance: Math.max(0, c.creditBalance - amount) } : c));
      api.saveCustomer({ ...cust, creditBalance: Math.max(0, cust.creditBalance - amount) }).catch(() => {});
    }
    saveNotification('credit', 'Payment received', amount + ' received on ' + (cust?.name || '') + '\'s credit account.');
    saveAudit('payment', 'credits', `Collected ${amount} on credit ${creditId.slice(-6)}`);
  }, [push, saveAudit, saveNotification]);

  // ---------- CAPITAL ----------
  const addCapital = useCallback(async (amount: number) => {
    const me = userRef.current;
    if (!me) throw new Error('Not logged in');
    const branchId = requireBranch(me);
    const existing = dataRef.current.capitals.find((c) => c.branchId === branchId);
    const updated: Capital = {
      id: existing ? existing.id : uid('cap'), branchId,
      initialCapital: (existing?.initialCapital || 0) + amount,
      additionalCapital: (existing?.additionalCapital || 0) + amount,
      totalCapital: (existing?.totalCapital || 0) + amount,
      stockValue: existing?.stockValue || 0, cashInHand: existing?.cashInHand || 0, lastUpdated: todayISO(),
    };
    push('capitals', [...dataRef.current.capitals.filter((c) => c.id !== updated.id), updated]);
    await api.saveCapital(updated);
    const acc = dataRef.current.accountBalances.find((b) => b.branchId === branchId);
    const totalSales = dataRef.current.sales.filter((s) => s.branchId === branchId && s.paymentMethod !== 'credit').reduce((a, s) => a + s.amountPaid, 0);
    const totalExpenses = dataRef.current.expenses.filter((e) => e.branchId === branchId).reduce((a, e) => a + e.amount, 0);
    const ab: AccountBalance = {
      id: acc ? acc.id : uid('bal'), branchId,
      openingBalance: acc?.openingBalance || 0, totalSales,
      totalExpenses, totalReceived: acc?.totalReceived || 0,
      currentBalance: (acc?.openingBalance || 0) + totalSales - totalExpenses + amount,
      lastUpdated: todayISO(),
    };
    push('accountBalances', [...dataRef.current.accountBalances.filter((b) => b.id !== ab.id), ab]);
    await api.saveAccountBalance(ab);
    saveAudit('add', 'capital', `Added capital ${amount}`);
  }, [push, saveAudit, requireBranch]);

  // ---------- NOTIFICATIONS ----------
  const markAllNotificationsRead = useCallback(async () => {
    push('notifications', dataRef.current.notifications.map((n) => ({ ...n, isRead: true })));
    await Promise.all(dataRef.current.notifications.filter((n) => !n.isRead).map((n) => api.saveNotification({ ...n, isRead: true })));
  }, [push]);

  const value: Ctx = {
    user, data, loading, refreshing, offline, flash, clearFlash, notify, toast, catchErr, login, logout, refresh,
    myBranch, getStock, getProduct, getCustomer, getBranch, getUser, lowStock, todaySales, todayRevenue,
    outstandingCredit, hasPerm, themeMode, setThemeMode,
    subscription, subscriptionWarning, subscriptionBlocked: subscription?.writable === false, refreshSubscription, submitPayment,
    saveProduct, saveCategory, saveSupplier, saveCustomer, saveUser, saveSettings, completeSale, returnSale,
    adjustStock, createTransfer, completeTransfer, addStockRequest, approveStockRequest,
    rejectStockRequest, addExpense, deleteExpense, payCredit, addCapital, markAllNotificationsRead,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export type { Sale, SaleItem, Product, Customer, Branch, CreditSale, AppData };
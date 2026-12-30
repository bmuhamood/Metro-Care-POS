import type {
  AccountBalance,
  AuditLog,
  Branch,
  BranchStock,
  Capital,
  CashCredit,
  CashCreditRepayment,
  Category,
  CreditSale,
  Customer,
  Expense,
  Notification,
  Product,
  ProductBarcode,
  QuickSaleButton,
  Sale,
  StockAddition,
  StockMovement,
  StockRequest,
  StockTransfer,
  Supplier,
  SystemSettings,
  User,
} from '../types';
import { supabase, isSupabaseConfigured } from './supabase';
import { uploadCloudinaryImage, type UploadCategory } from './cloudinary';
import { getActiveTenantId, loginEmail, normalizeLogin, resolveActiveBusiness, setActiveTenantId } from './tenant';
import { normalizeMessage, reportError } from '../utils/errorBus';
import { barcodeMatchKeys, normalizeBarcode } from '../utils/barcodeProtocol';

declare global {
  interface ImportMeta {
    env: Record<string, string | undefined>;
  }
}

export const clearApiTokens = () => {
  // Supabase auth manages the session; no manual token cleanup needed.
};

const guardConfigured = () => {
  if (!isSupabaseConfigured) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
};

// ---------- Direct Supabase writes ----------
const opId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

type PendingOp = {
  id: string;
  mode: 'upsert' | 'delete';
  table: string;
  row?: Record<string, unknown>;
  column?: string;
  value?: unknown;
};

/** True only when the server rejected our access token (never for role/RLS permission errors). */
export const isAuthTokenError = (err: unknown): boolean => {
  if (!err) return false;
  const e = err as { code?: string; status?: number; message?: string };
  const code = String(e.code || '').toUpperCase();
  if (code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303') return true;
  if (e.status === 401) return true;
  const msg = String(e.message || (typeof err === 'string' ? err : ''));
  return /jwt expired|jwt is expired|invalid jwt|token is expired|token has expired|invalid authentication credentials/i.test(msg);
};

let refreshInFlight: Promise<any | null> | null = null;

/** Refresh the Supabase session once, sharing concurrent refresh attempts. */
const refreshSessionShared = async (): Promise<any | null> => {
  if (!refreshInFlight) {
    refreshInFlight = supabase.auth.refreshSession()
      .then(({ data }) => data.session || null)
      .catch(() => null)
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
};

const sessionExpiresSoon = (s: { expires_at?: number } | null | undefined): boolean =>
  !s || !s.expires_at || s.expires_at * 1000 < Date.now() + 30_000;

/** Returns a live session, refreshing proactively when missing or expiring within 30s. */
export const ensureSession = async () => {
  guardConfigured();
  const { data: { session } } = await supabase.auth.getSession();
  if (session && !sessionExpiresSoon(session)) return session;
  const refreshed = await refreshSessionShared();
  if (refreshed) return refreshed;
  // Offline with an expired token: let the request fail with its real network error.
  if (session?.access_token) return session;
  throw new Error('Your sign-in has expired. Please sign in again.');
};

/**
 * Runs a Supabase query/RPC with a pre-session check and ONE refresh-and-retry if the server
 * rejects the access token. `make` must capture the SAME pre-built args/row/client_ref so a
 * retry can never create a duplicate or change the payload.
 */
const runWithAuthRetry = async <T extends { error: any }>(
  make: () => PromiseLike<T>,
): Promise<T> => {
  await ensureSession();
  let res = await make();
  if (res?.error && isAuthTokenError(res.error)) {
    const refreshed = await refreshSessionShared();
    if (refreshed) res = await make();
  }
  return res;
};

const runOps = async (ops: PendingOp[]) => {
  await ensureSession();
  for (const op of ops) {
    if (op.mode === 'delete') {
      const { error } = await runWithAuthRetry(() => supabase.from(op.table).delete().eq(op.column!, op.value));
      if (error) throw new Error(friendlyDbError(error.message));
    } else {
      const tenantId = getActiveTenantId();
      const row = tenantId && op.row && op.row.tenant_id === undefined ? { ...op.row, tenant_id: tenantId } : op.row!;
      const { error } = await runWithAuthRetry(() => supabase.from(op.table).upsert(row));
      if (error) throw new Error(friendlyDbError(error.message));
    }
  }
};

/** Re-check a login/password pair with Supabase Auth (does not replace the current session). */
export const verifyPassword = async (username: string, password: string): Promise<boolean> => {
  guardConfigured();
  const { data: sess } = await supabase.auth.getSession();
  const { error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password });
  if (sess.session && error) {
    // A failed attempt must not log the current user out.
    await supabase.auth.setSession({ access_token: sess.session.access_token, refresh_token: sess.session.refresh_token });
  }
  return !error;
};

/**
 * DISABLED. The old "Reset All Data" deleted every table from the browser. In a multi-business
 * system that is never allowed from the client; databases are reset by the platform operator only.
 */
export const clearAllData = async () => {
  throw new Error('Resetting all data is disabled. Contact the platform administrator.');
};

/**
 * Upload an image through the server-signed Cloudinary endpoint and return its HTTPS URL.
 * The Cloudinary API secret is never present in browser code.
 */
export const uploadProductImage = async (
  file: File,
  key: string,
  category: UploadCategory = 'products',
  previousUrl?: string | null,
): Promise<string> => uploadCloudinaryImage(file, key, category, previousUrl);

/** Delete a previous Cloudinary image owned by the active tenant. */
export { deleteCloudinaryImage } from './cloudinary';

/**
 * Look up a product by barcode, SKU, or other printed identifier (used by OCR fallback
 * and manufacturer-barcode SKU preservation). Tenant scoping is enforced by RLS.
 */
export const findProductByIdentifier = async (identifier: string): Promise<Product | null> => {
  guardConfigured();
  const raw = String(identifier || '').trim();
  if (!raw || /[%(),]/.test(raw)) return null;
  const keys = barcodeMatchKeys(raw);
  const norm = normalizeBarcode(raw);
  let { data } = keys.length
    ? await runWithAuthRetry(() => supabase.from('products').select('*').in('barcode', keys).limit(1).maybeSingle())
    : { data: null };
  if (!data) {
    ({ data } = await runWithAuthRetry(() => supabase.from('products').select('*').ilike('sku', raw).limit(1).maybeSingle()));
  }
  if (data) return productFromDb(data);
  // Fall back to package / secondary barcodes.
  const { data: pkg } = keys.length
    ? await runWithAuthRetry(() => supabase.from('product_barcodes').select('product_id, barcode').in('barcode', keys).limit(1).maybeSingle())
    : { data: null };
  if (pkg?.product_id) {
    const { data: prod } = await runWithAuthRetry(() => supabase.from('products').select('*').eq('id', pkg.product_id).maybeSingle());
    if (prod) return productFromDb(prod);
  }
  // Last resort: stored barcode may itself be a GS1 Digital Link URL; normalize locally.
  const { data: allRows } = await runWithAuthRetry(() => supabase.from('products').select('*').not('barcode', 'is', null).limit(2000));
  if (Array.isArray(allRows) && norm) {
    const hit = allRows.find((r: any) => barcodeMatchKeys(r.barcode).some((k) => keys.includes(k)) || normalizeBarcode(r.barcode) === norm);
    if (hit) return productFromDb(hit);
  }
  return null;
};

/**
 * Backfills product image URLs from files that already exist in the
 * `product-images` bucket for rows whose image_url is empty (e.g. products
 * created before persistence was wired up). Returns the repaired products.
 */
export const backfillProductImages = async (products: Product[]): Promise<Product[]> => {
  if (!isSupabaseConfigured) return [];
  const missing = products.filter((p) => !p.imageUrl);
  if (missing.length === 0) return [];

  const { data, error } = await supabase.storage
    .from('product-images')
    .list('products', { limit: 1000 });
  if (error || !data || data.length === 0) return [];

  const baseUrl = `${String(import.meta.env.VITE_SUPABASE_URL).replace(/\/+$/, '')}/storage/v1/object/public/product-images/`;
  const repaired: Product[] = [];

  for (const product of missing) {
    const match = data.find((file) => file.name.startsWith(`${product.id}-`));
    if (!match) continue;
    const url = `${baseUrl}products/${match.name}`;
    const { error: updateError } = await supabase
      .from('products')
      .update({ image_url: url })
      .eq('id', product.id);
    if (!updateError) {
      repaired.push({ ...product, imageUrl: url });
    }
  }

  return repaired;
};

// ---------- Mappers: app <-> db (snake_case) ----------

const snapQty = (n: unknown) => Math.round((Number(n) || 0) * 10000) / 10000;

const userFromDb = (u: any): User => ({
  id: String(u.id),
  username: u.username,
  email: u.email || '',
  password: '',
  firstName: u.first_name || '',
  lastName: u.last_name || '',
  role: u.role,
  branchId: u.branch_id || null,
  isActive: u.is_active,
  createdAt: u.created_at,
  lastLogin: u.last_login || undefined,
  avatar: u.avatar || undefined,
  permissions: Array.isArray(u.permissions) ? u.permissions.filter((p: unknown) => typeof p === 'string') : undefined,
});

const branchToDb = (b: Branch) => ({ id: b.id, name: b.name, address: b.address, phone: b.phone, email: b.email, manager: b.manager, is_active: b.isActive, created_at: b.createdAt });
const branchFromDb = (b: any): Branch => ({ id: String(b.id), name: b.name, address: b.address || '', phone: b.phone || '', email: b.email || '', manager: b.manager || '', isActive: b.is_active, createdAt: b.created_at });

const categoryToDb = (c: Category) => ({ id: c.id, name: c.name, description: c.description, is_active: c.isActive });
const categoryFromDb = (c: any): Category => ({ id: String(c.id), name: c.name, description: c.description || '', isActive: c.is_active });

const supplierToDb = (s: Supplier) => ({ id: s.id, name: s.name, contact_person: s.contactPerson, phone: s.phone, email: s.email, address: s.address, is_active: s.isActive, created_at: s.createdAt });
const supplierFromDb = (s: any): Supplier => ({ id: String(s.id), name: s.name, contactPerson: s.contact_person || '', phone: s.phone || '', email: s.email || '', address: s.address || '', isActive: s.is_active, createdAt: s.created_at });

const customerToDb = (c: Customer) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email || null, address: c.address || null, credit_balance: c.creditBalance, total_purchases: c.totalPurchases, created_at: c.createdAt, is_active: c.isActive });
const customerFromDb = (c: any): Customer => ({ id: String(c.id), name: c.name, phone: c.phone || '', email: c.email || undefined, address: c.address || undefined, creditBalance: Number(c.credit_balance || 0), totalPurchases: Number(c.total_purchases || 0), createdAt: c.created_at, isActive: c.is_active });

/** Cleans selling/purchase units so a bad saved row can never break the till (missing size, name or id). */
export const normalizeUnits = (raw: any): { id: string; label: string; factorToBase: number; price?: number; isDefault?: boolean }[] => {
  if (!Array.isArray(raw)) return [];
  const out: { id: string; label: string; factorToBase: number; price?: number; isDefault?: boolean }[] = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const label = String(e.label ?? e.name ?? '').trim();
    const factor = Number(e.factorToBase ?? e.factor_to_base ?? e.factor);
    if (!label || !Number.isFinite(factor) || factor <= 0) continue;
    const id = String(e.id || '').trim() || label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `u${out.length}`;
    const price = Number(e.price);
    out.push({ id, label, factorToBase: factor, ...(Number.isFinite(price) && price > 0 ? { price } : {}), ...(e.isDefault ? { isDefault: true } : {}) });
  }
  return out;
};

const cleanFk = (v: unknown): string | null => {
  const t = String(v ?? '').trim();
  return t && t !== 'null' && t !== 'undefined' ? t : null;
};
// Costs live in RLS-protected product_costs (merged via get_cost_data for costs.view roles).
// Never write products.buying_price: cutover keeps it 0 so cashiers cannot read costs from products.
const productToDb = (p: Product) => ({
  base_unit: p.baseUnit || 'piece', selling_units: normalizeUnits(p.sellingUnits), purchase_units: normalizeUnits(p.purchaseUnits),
  id: p.id, name: String(p.name || '').trim(), sku: String(p.sku || '').trim(),
  barcode: cleanFk(p.barcode), category_id: cleanFk(p.categoryId), supplier_id: cleanFk(p.supplierId),
  description: p.description || '', selling_price: Number(p.sellingPrice || 0), vat_percent: Number(p.vatPercent || 0),
  minimum_stock: snapQty(p.minimumStock), expiry_date: p.expiryDate || null, image_url: p.imageUrl || null,
  is_active: p.isActive !== false, created_at: p.createdAt || new Date().toISOString(),
});
const productFromDb = (p: any): Product => ({ id: String(p.id), name: p.name, sku: p.sku, barcode: p.barcode ? String(p.barcode) : '', categoryId: cleanFk(p.category_id) || '', supplierId: cleanFk(p.supplier_id) || '', description: p.description || '', buyingPrice: 0, sellingPrice: Number(p.selling_price), vatPercent: Number(p.vat_percent || 0), minimumStock: snapQty(p.minimum_stock), expiryDate: p.expiry_date || undefined, imageUrl: p.image_url || undefined, isActive: p.is_active, createdAt: p.created_at, baseUnit: p.base_unit || 'piece', sellingUnits: normalizeUnits(p.selling_units), purchaseUnits: normalizeUnits(p.purchase_units) });

const stockFromDb = (s: any): BranchStock => ({ id: String(s.id), productId: String(s.product_id), branchId: String(s.branch_id), quantity: snapQty(s.quantity), lastUpdated: s.last_updated, sellingPrice: s.selling_price != null ? Number(s.selling_price) : undefined, buyingPrice: undefined });

const movementFromDb = (m: any): StockMovement => ({ id: String(m.id), productId: String(m.product_id), branchId: String(m.branch_id), movementType: m.movement_type, quantity: snapQty(m.quantity), previousStock: snapQty(m.previous_stock), newStock: snapQty(m.new_stock), reason: m.reason || '', userId: String(m.user_id || ''), referenceId: m.reference_id || undefined, createdAt: m.created_at });

const transferToDb = (t: StockTransfer) => ({ id: t.id, from_branch_id: t.fromBranchId, to_branch_id: t.toBranchId, status: t.status, notes: t.notes, created_by: t.createdBy, created_at: t.createdAt, completed_at: t.completedAt || null });
const transferFromDb = (t: any, items: any[] = []): StockTransfer => ({ id: String(t.id), fromBranchId: String(t.from_branch_id), toBranchId: String(t.to_branch_id), status: t.status, notes: t.notes || '', createdBy: String(t.created_by || ''), createdAt: t.created_at, completedAt: t.completed_at || undefined, items: items.map((i) => ({ productId: String(i.product_id), quantity: snapQty(i.quantity), receivedQuantity: i.received_quantity != null ? snapQty(i.received_quantity) : undefined })) });

const saleFromDb = (s: any, items: any[] = []): Sale => ({ id: String(s.id), invoiceNumber: s.invoice_number, branchId: String(s.branch_id), customerId: s.customer_id ? String(s.customer_id) : undefined, userId: String(s.user_id || ''), items: items.map((i) => ({ id: String(i.id), productId: String(i.product_id), quantity: snapQty(i.quantity), unitPrice: Number(i.unit_price), discount: Number(i.discount || 0), vatAmount: Number(i.vat_amount || 0), total: Number(i.total), unitLabel: i.unit_label || undefined, baseQuantity: i.base_quantity != null ? Number(i.base_quantity) : undefined, baseUnit: i.base_unit || undefined, conversionFactor: i.conversion_factor != null ? Number(i.conversion_factor) : undefined, returnedQty: i.returned_qty != null ? Number(i.returned_qty) : 0 })), subtotal: Number(s.subtotal), totalDiscount: Number(s.total_discount || 0), totalVat: Number(s.total_vat || 0), totalAmount: Number(s.total_amount), amountPaid: Number(s.amount_paid), balance: Number(s.balance || 0), paymentMethod: s.payment_method, profit: 0, createdAt: s.created_at, isReturned: s.is_returned, returnId: s.return_id || undefined });


const notificationToDb = (n: Notification) => ({ id: n.id, type: n.type, title: n.title, message: n.message, branch_id: n.branchId || null, is_read: n.isRead, created_at: n.createdAt });
const notificationFromDb = (n: any): Notification => ({ id: String(n.id), type: n.type, title: n.title, message: n.message, branchId: n.branch_id || undefined, isRead: n.is_read, createdAt: n.created_at });

const auditToDb = (a: AuditLog) => ({ id: a.id, action: a.action, module: a.module, description: a.description, user_id: a.userId, branch_id: a.branchId || null, ip_address: a.ipAddress || null, metadata: a.metadata || null, created_at: a.createdAt });
const auditFromDb = (a: any): AuditLog => ({ id: String(a.id), action: a.action, module: a.module, description: a.description, userId: String(a.user_id || ''), branchId: a.branch_id || undefined, ipAddress: a.ip_address || undefined, metadata: a.metadata || undefined, createdAt: a.created_at });
// Each business has exactly one settings row. Reuse its id when loaded; new businesses get a tenant-specific id
// (a shared fixed id would collide across businesses because ids are global primary keys).
let settingsRowId: string | null = null;
const settingsToDb = (s: SystemSettings) => ({ id: settingsRowId || `settings-${getActiveTenantId() || '1'}`, business_name: s.businessName, business_address: s.businessAddress, business_phone: s.businessPhone, business_email: s.businessEmail, logo_url: s.logoUrl, tax_rate: s.taxRate, currency: s.currency, low_stock_threshold: s.lowStockThreshold, receipt_footer: s.receiptFooter, invoice_prefix: s.invoicePrefix || null, allow_negative_stock: !!s.allowNegativeStock, receipt_format: s.receiptFormat || '80mm', tax_id: s.taxId || null, timezone: s.timezone || 'Africa/Kampala', country: s.country || 'UG' });

const settingsFromDb = (s: any): SystemSettings => ({ businessName: s.business_name, businessAddress: s.business_address || '', businessPhone: s.business_phone || '', businessEmail: s.business_email || '', logoUrl: s.logo_url || '', taxRate: Number(s.tax_rate || 0), currency: s.currency, lowStockThreshold: Number(s.low_stock_threshold || 0), receiptFooter: s.receipt_footer || '', invoicePrefix: s.invoice_prefix || '', allowNegativeStock: !!s.allow_negative_stock, receiptFormat: s.receipt_format || '80mm', taxId: s.tax_id || '', timezone: s.timezone || 'Africa/Kampala', country: s.country || 'UG' });

const expenseToDb = (e: Expense) => ({ id: e.id, branch_id: e.branchId, category: e.category, description: e.description, amount: e.amount, date: e.date, recorded_by: e.recordedBy || null, created_at: e.createdAt });
const expenseFromDb = (e: any): Expense => ({ id: String(e.id), branchId: String(e.branch_id), category: e.category, description: e.description || '', amount: Number(e.amount), date: e.date, recordedBy: e.recorded_by ? String(e.recorded_by) : '', createdAt: e.created_at });

const creditToDb = (c: CreditSale) => ({ id: c.id, sale_id: c.saleId, customer_id: c.customerId, branch_id: c.branchId, total_amount: c.totalAmount, amount_paid: c.amountPaid, balance: c.balance, due_date: c.dueDate || null, status: c.status, created_at: c.createdAt, updated_at: c.updatedAt });
const creditFromDb = (c: any): CreditSale => ({ id: String(c.id), saleId: String(c.sale_id), customerId: String(c.customer_id), branchId: String(c.branch_id), totalAmount: Number(c.total_amount), amountPaid: Number(c.amount_paid), balance: Number(c.balance), dueDate: c.due_date || undefined, status: c.status, createdAt: c.created_at, updatedAt: c.updated_at });

const balanceToDb = (b: AccountBalance) => ({ id: b.id, branch_id: b.branchId, opening_balance: b.openingBalance, total_sales: b.totalSales, total_expenses: b.totalExpenses, total_received: b.totalReceived, current_balance: b.currentBalance, last_updated: b.lastUpdated });
const balanceFromDb = (b: any): AccountBalance => ({ id: String(b.id), branchId: String(b.branch_id), openingBalance: Number(b.opening_balance), totalSales: Number(b.total_sales), totalExpenses: Number(b.total_expenses), totalReceived: Number(b.total_received), currentBalance: Number(b.current_balance), lastUpdated: b.last_updated });

const capitalToDb = (c: Capital) => ({ id: c.id, branch_id: c.branchId, initial_capital: c.initialCapital, additional_capital: c.additionalCapital, total_capital: c.totalCapital, stock_value: c.stockValue, cash_in_hand: c.cashInHand, last_updated: c.lastUpdated });
const capitalFromDb = (c: any): Capital => ({ id: String(c.id), branchId: String(c.branch_id), initialCapital: Number(c.initial_capital), additionalCapital: Number(c.additional_capital), totalCapital: Number(c.total_capital), stockValue: Number(c.stock_value), cashInHand: Number(c.cash_in_hand), lastUpdated: c.last_updated });

const requestToDb = (r: StockRequest) => ({ id: r.id, request_number: r.requestNumber, branch_id: r.branchId, requested_by: r.requestedBy, total_cost: r.totalCost, status: r.status, notes: r.notes || '', approved_by: r.approvedBy || null, approved_at: r.approvedAt || null, rejection_reason: r.rejectionReason || null, created_at: r.createdAt, updated_at: r.updatedAt });
const requestItemToDb = (requestId: string, i: any) => ({ id: `${requestId}-${i.productId}`, request_id: requestId, product_id: i.productId, requested_quantity: i.requestedQuantity, approved_quantity: i.approvedQuantity ?? null, unit_cost: i.unitCost, total_cost: i.totalCost });
const requestFromDb = (r: any, items: any[] = []): StockRequest => ({ id: String(r.id), requestNumber: r.request_number, branchId: String(r.branch_id), requestedBy: String(r.requested_by || ''), items: items.map((i) => ({ productId: String(i.product_id), requestedQuantity: Number(i.requested_quantity), approvedQuantity: i.approved_quantity != null ? Number(i.approved_quantity) : undefined, unitCost: Number(i.unit_cost), totalCost: Number(i.total_cost) })), totalCost: Number(r.total_cost || 0), status: r.status, notes: r.notes || '', approvedBy: r.approved_by ? String(r.approved_by) : undefined, approvedAt: r.approved_at || undefined, rejectionReason: r.rejection_reason || undefined, createdAt: r.created_at, updatedAt: r.updated_at });

const additionToDb = (a: StockAddition) => ({ id: a.id, request_id: a.requestId, branch_id: a.branchId, added_by: a.addedBy, items: a.items, total_cost: a.totalCost, added_at: a.addedAt });
const additionFromDb = (a: any): StockAddition => ({ id: String(a.id), requestId: String(a.request_id), branchId: String(a.branch_id), addedBy: String(a.added_by || ''), items: a.items || [], totalCost: Number(a.total_cost), addedAt: a.added_at });

const repaymentToDb = (cashCreditId: string, r: CashCreditRepayment) => ({ id: r.id, cash_credit_id: cashCreditId, amount: r.amount, date: r.date, note: r.note || '', recorded_by: r.recordedBy });
const repaymentFromDb = (r: any): CashCreditRepayment => ({ id: String(r.id), amount: Number(r.amount || 0), date: r.date || '', note: r.note || '', recordedBy: r.recorded_by || '' });

const cashCreditToDb = (c: CashCredit) => ({ id: c.id, reference: c.reference, branch_id: c.branchId, recipient_name: c.recipientName, recipient_user_id: c.recipientUserId || null, type: c.type, reason: c.reason, amount: c.amount, amount_repaid: c.amountRepaid, balance: c.balance, status: c.status, date: c.date, due_date: c.dueDate || null, recorded_by: c.recordedBy, created_at: c.createdAt, updated_at: c.updatedAt });
const cashCreditFromDb = (c: any, repayments: CashCreditRepayment[] = []): CashCredit => ({ id: String(c.id), reference: c.reference || c.id, branchId: String(c.branch_id), recipientName: c.recipient_name || '', recipientUserId: c.recipient_user_id ? String(c.recipient_user_id) : undefined, type: c.type, reason: c.reason || '', amount: Number(c.amount || 0), amountRepaid: Number(c.amount_repaid || 0), balance: Number(c.balance || 0), status: c.status, date: c.date || '', dueDate: c.due_date || undefined, repayments, recordedBy: c.recorded_by || '', createdAt: c.created_at, updatedAt: c.updated_at });

const quickButtonToDb = (b: QuickSaleButton) => ({ id: b.id, label: b.label, items: b.items, color: b.color, branch_scope: b.branchScope, is_active: b.isActive, created_by: b.createdBy, created_at: b.createdAt });
const quickButtonFromDb = (b: any): QuickSaleButton => ({ id: String(b.id), label: b.label, items: b.items || [], color: b.color, branchScope: b.branch_scope || 'all', isActive: b.is_active, createdBy: b.created_by || '', createdAt: b.created_at });

// ---------- API ----------

const fetchAll = async <T>(table: string, mapper: (row: any) => T): Promise<T[]> => {
  guardConfigured();
  const tenantId = getActiveTenantId();
  const { data, error } = await runWithAuthRetry(() => {
    let query = supabase.from(table).select('*');
    if (tenantId) query = query.eq('tenant_id', tenantId);
    return query;
  });
  if (error) throw new Error(friendlyDbError(error.message));
  return (data || []).map(mapper);
};

// Best-effort read: one missing or broken table must never take down
// the whole load. Failures are surfaced as toasts and return [].
const safeRows = async <T>(table: string, mapper: (row: any) => T): Promise<T[]> => {
  try {
    return await fetchAll(table, mapper);
  } catch (e) {
    reportError(e, `Load ${table}`);
    return [];
  }
};

/** Tables loaded by loadAll(): used by live auto-sync to subscribe to changes. */
export const REALTIME_TABLES = [
  'users', 'branches', 'categories', 'suppliers', 'customers', 'products',
  'branch_stock', 'stock_movements', 'sales', 'stock_transfers', 'notifications',
  'audit_logs', 'expenses', 'credit_sales', 'account_balances', 'capitals',
  'stock_requests', 'stock_additions', 'sale_items', 'stock_request_items',
  'transfer_items', 'quick_sale_buttons', 'cash_credits', 'cash_credit_repayments',
  'system_settings',
] as const;

const friendlyDbError = (m: string): string => normalizeMessage(m);
let costAccess = false;
export const canSeeCosts = () => costAccess;

export const api = {
  backfillProductImages,

  async login(username: string, password: string): Promise<User> {
    guardConfigured();
    if (!normalizeLogin(username)) throw new Error('Enter your mobile number.');
    const { data: auth, error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password });
    if (error || !auth.user) throw new Error('Incorrect mobile number or password. Please try again.');
    const business = await resolveActiveBusiness();
    if (!business) {
      await supabase.auth.signOut();
      throw new Error('This account is not linked to any active business. Please contact your administrator.');
    }
    const { data: row, error: rowErr } = await supabase
      .from('users').select('*')
      .eq('auth_user_id', auth.user.id).eq('tenant_id', business.business_id).maybeSingle();
    if (rowErr) throw rowErr;
    if (!row) {
      await supabase.auth.signOut();
      throw new Error('Your profile was not found. Please contact your administrator.');
    }
    if (!row.is_active) {
      await supabase.auth.signOut();
      throw new Error('This account is deactivated. Please contact your administrator.');
    }
    return userFromDb(row);
  },

  /** Restores the business context for an existing Supabase session (page reload). */
  async restoreBusiness(): Promise<boolean> {
    guardConfigured();
    const { data } = await supabase.auth.getSession();
    if (!data.session) return false;
    return !!(await resolveActiveBusiness());
  },

  async signOut() {
    setActiveTenantId(null);
    settingsRowId = null;
    if (isSupabaseConfigured) await supabase.auth.signOut();
  },

  /**
   * Loads the business data. `only` limits the reload to the tables that changed (live sync and after
   * an RPC), which keeps the app fast: the result then contains only those keys.
   */
  async loadAll(strict = false, only?: string[]) {
    if (isSupabaseConfigured && !getActiveTenantId()) await resolveActiveBusiness();
    const getRows = strict ? fetchAll : safeRows;
    const groups: Record<string, string[]> = {
      sales: ['sales', 'sale_items'], sale_items: ['sales', 'sale_items'],
      stock_transfers: ['stock_transfers', 'transfer_items'], transfer_items: ['stock_transfers', 'transfer_items'],
      stock_requests: ['stock_requests', 'stock_request_items'], stock_request_items: ['stock_requests', 'stock_request_items'],
      cash_credits: ['cash_credits', 'cash_credit_repayments'], cash_credit_repayments: ['cash_credits', 'cash_credit_repayments'],
    };
    const want = new Set<string>();
    (only || REALTIME_TABLES as readonly string[]).forEach((t) => (groups[t] || [t]).forEach((x) => want.add(x)));
    const L = <T,>(table: string, map: (r: any) => T): Promise<T[]> => (want.has(table) ? getRows(table, map) : Promise.resolve([] as T[]));
    const out: Record<string, unknown> = {};
    const [
      users, branches, categories, suppliers, customers, products, branchStocks,
      stockMovements, sales, stockTransfers, notifications, auditLogs, expenses,
      creditSales, accountBalances, capitals, stockRequests, stockAdditions,
      saleItems, requestItemRows, transferItemRows, quickSaleButtons, cashCreditRows, repaymentRows,
    ] = await Promise.all([
      L('users', userFromDb), L('branches', branchFromDb), L('categories', categoryFromDb), L('suppliers', supplierFromDb),
      L('customers', customerFromDb), L('products', productFromDb), L('branch_stock', stockFromDb), L('stock_movements', movementFromDb),
      L('sales', (r: any) => r), L('stock_transfers', (r: any) => r), L('notifications', notificationFromDb), L('audit_logs', auditFromDb),
      L('expenses', expenseFromDb), L('credit_sales', creditFromDb), L('account_balances', balanceFromDb), L('capitals', capitalFromDb),
      L('stock_requests', (r: any) => r), L('stock_additions', additionFromDb), L('sale_items', (i: any) => i),
      L('stock_request_items', (i: any) => i), L('transfer_items', (i: any) => i), L('quick_sale_buttons', quickButtonFromDb),
      L('cash_credits', (r: any) => r), L('cash_credit_repayments', (r: any) => r),
    ]);

    const group = (rows: any[], key: string): Record<string, any[]> => {
      const m: Record<string, any[]> = {}; rows.forEach((i) => { (m[i[key]] = m[i[key]] || []).push(i); }); return m;
    };
    if (want.has('users')) out.users = users;
    if (want.has('branches')) out.branches = branches;
    if (want.has('categories')) out.categories = categories;
    if (want.has('suppliers')) out.suppliers = suppliers;
    if (want.has('customers')) out.customers = customers;
    if (want.has('products')) out.products = products;
    if (want.has('branch_stock')) out.branchStocks = branchStocks;
    if (want.has('stock_movements')) out.stockMovements = stockMovements;
    if (want.has('sales')) { const by = group(saleItems, 'sale_id'); out.sales = sales.map((raw: any) => saleFromDb(raw, by[raw.id] || [])); }
    if (want.has('stock_transfers')) { const by = group(transferItemRows, 'transfer_id'); out.stockTransfers = stockTransfers.map((raw: any) => transferFromDb(raw, by[raw.id] || [])); }
    if (want.has('notifications')) out.notifications = notifications;
    if (want.has('audit_logs')) out.auditLogs = auditLogs;
    if (want.has('system_settings')) out.settings = await api.loadSettings();
    if (want.has('expenses')) out.expenses = expenses;
    if (want.has('credit_sales')) out.creditSales = creditSales;
    if (want.has('account_balances')) out.accountBalances = accountBalances;
    if (want.has('capitals')) out.capitals = capitals;
    if (want.has('stock_requests')) { const by = group(requestItemRows, 'request_id'); out.stockRequests = stockRequests.map((raw: any) => requestFromDb(raw, by[raw.id] || [])); }
    if (want.has('stock_additions')) out.stockAdditions = stockAdditions;
    if (want.has('quick_sale_buttons')) out.quickSaleButtons = quickSaleButtons;
    if (want.has('cash_credits')) { const by = group(repaymentRows, 'cash_credit_id'); out.cashCredits = cashCreditRows.map((raw: any) => cashCreditFromDb(raw, (by[raw.id] || []).map(repaymentFromDb))); }

    // Cost prices and profit live in permission-controlled tables: merged in ONLY for people allowed to see them.
    if (want.has('products') || want.has('branch_stock') || want.has('sales')) {
      const cd = await api.getCostData();
      costAccess = cd.allowed;
      if (cd.allowed) {
        const global: Record<string, number> = {}; const branch: Record<string, number> = {};
        cd.costs.forEach((c) => { if (c.branchId) branch[`${c.productId}|${c.branchId}`] = c.buyingPrice; else global[c.productId] = c.buyingPrice; });
        if (out.products) out.products = (out.products as Product[]).map((p) => ({ ...p, buyingPrice: global[p.id] ?? 0 }));
        if (out.branchStocks) out.branchStocks = (out.branchStocks as BranchStock[]).map((b) => ({ ...b, buyingPrice: branch[`${b.productId}|${b.branchId}`] }));
        if (out.sales) { const pf: Record<string, number> = {}; cd.profits.forEach((x) => { pf[x.saleId] = x.profit; }); out.sales = (out.sales as Sale[]).map((x) => ({ ...x, profit: pf[x.id] ?? 0 })); }
      }
    }
    return out;
  },

  async getCostData(): Promise<{ allowed: boolean; costs: { productId: string; branchId: string; buyingPrice: number }[]; profits: { saleId: string; profit: number }[] }> {
    const tid = getActiveTenantId();
    if (!tid) return { allowed: false, costs: [], profits: [] };
    const { data, error } = await runWithAuthRetry(() => supabase.rpc('get_cost_data', { p_business: tid }));
    if (error || !data) return { allowed: error ? costAccess : false, costs: [], profits: [] };
    return {
      allowed: !!data.allowed,
      costs: (data.costs || []).map((c: any) => ({ productId: String(c.productId), branchId: String(c.branchId || ''), buyingPrice: Number(c.buyingPrice) })),
      profits: (data.profits || []).map((x: any) => ({ saleId: String(x.saleId), profit: Number(x.profit) })),
    };
  },

  async loadSettings(): Promise<SystemSettings> {
    try {
      const tid = getActiveTenantId();
      let q = supabase.from('system_settings').select('*');
      if (tid) q = q.eq('tenant_id', tid);
      const { data, error } = await q.limit(1).maybeSingle();
      if (!error && data) { settingsRowId = String(data.id); return settingsFromDb(data); }
    } catch (e) {
      reportError(e, 'Load settings');
    }
    return { businessName: 'Metro Care POS', businessAddress: '', businessPhone: '', businessEmail: '', logoUrl: '', taxRate: 0, currency: 'UGX', lowStockThreshold: 10, receiptFooter: '', invoicePrefix: '', allowNegativeStock: false, receiptFormat: '80mm', taxId: '', timezone: 'Africa/Kampala', country: 'UG' };
  },

  // ---------- Writes ----------

  /**
   * Creates an employee: a Supabase Auth login (mobile number + simple password) plus the
   * profile row and membership, in one server-side call. Enforces permission and plan limits.
   */
  async saveUser(user: User): Promise<string> {
    guardConfigured();
    const tenantId = getActiveTenantId();
    if (!tenantId) throw new Error('No active business selected.');
    if (!user.password) throw new Error('A password is required for a new user.');
    const empArgs = {
      p_business: tenantId,
      p_login: user.username,
      p_password: user.password,
      p_first: user.firstName,
      p_last: user.lastName,
      p_role: user.role === 'admin' ? 'admin' : 'cashier',
      p_branch_ids: user.branchId ? [user.branchId] : [],
      p_permissions: user.permissions || [],
    };
    const { data, error } = await runWithAuthRetry(() => supabase.rpc('create_employee', empArgs));
    if (error) throw new Error(friendlyDbError(error.message));
    return String(data);
  },

  /** Profile update on an EXISTING user. Passwords and logins go through server-side RPCs. */
  async updateUserProfile(id: string, changes: Partial<User>) {
    const row: Record<string, unknown> = {};
    if (changes.email !== undefined) row.email = changes.email || '';
    if (changes.firstName !== undefined) row.first_name = changes.firstName;
    if (changes.lastName !== undefined) row.last_name = changes.lastName;
    if (changes.role !== undefined) row.role = changes.role;
    if (changes.branchId !== undefined) row.branch_id = changes.branchId || null;
    if (changes.isActive !== undefined) row.is_active = changes.isActive;
    if (changes.permissions !== undefined) row.permissions = changes.permissions && changes.permissions.length ? changes.permissions : null;
    if (Object.keys(row).length) {
      const { error } = await runWithAuthRetry(() => supabase.from('users').update(row).eq('id', id));
      if (error) throw new Error(friendlyDbError(error.message));
    }
    if (changes.username !== undefined) {
      const { error } = await runWithAuthRetry(() => supabase.rpc('set_user_login', { p_user_id: id, p_new_login: changes.username }));
      if (error) throw new Error(friendlyDbError(error.message));
    }
    if (changes.password) {
      const { error } = await runWithAuthRetry(() => supabase.rpc('set_user_password', { p_user_id: id, p_new_password: changes.password }));
      if (error) throw new Error(friendlyDbError(error.message));
    }
  },
  async saveBranch(branch: Branch) { await runOps([{ id: opId(), mode: 'upsert', table: 'branches', row: branchToDb(branch) }]); },
  async deleteBranch(id: string) {
    await runOps([
      { id: opId(), mode: 'delete', table: 'account_balances', column: 'branch_id', value: id },
      { id: opId(), mode: 'delete', table: 'capitals', column: 'branch_id', value: id },
      { id: opId(), mode: 'delete', table: 'branches', column: 'id', value: id },
    ]);
  },
  async saveCategory(category: Category) { await runOps([{ id: opId(), mode: 'upsert', table: 'categories', row: categoryToDb(category) }]); },
  async saveSupplier(supplier: Supplier) { await runOps([{ id: opId(), mode: 'upsert', table: 'suppliers', row: supplierToDb(supplier) }]); },
  async saveCustomer(customer: Customer) { await runOps([{ id: opId(), mode: 'upsert', table: 'customers', row: customerToDb(customer) }]); },

  async deleteCategory(id: string) {
    const { error } = await runWithAuthRetry(() => supabase.from('categories').delete().eq('id', id));
    if (error) throw new Error(friendlyDbError(error.message));
  },
  async deleteSupplier(id: string) {
    const { error } = await runWithAuthRetry(() => supabase.from('suppliers').delete().eq('id', id));
    if (error) throw new Error(friendlyDbError(error.message));
  },
  async deleteCustomer(id: string) {
    const { error } = await runWithAuthRetry(() => supabase.from('customers').delete().eq('id', id));
    if (error) throw new Error(friendlyDbError(error.message));
  },
  /**
   * Saves the product row on the server. Throws only if the product row itself was not saved.
   * If the product row is saved but the buying price cannot be saved, returns a warning string
   * (never throws) so the saved product is never mistaken for an unsaved one.
   */
  async saveProduct(product: Product): Promise<string | null> {
    await runOps([{ id: opId(), mode: 'upsert', table: 'products', row: productToDb(product) }]);
    if (costAccess) {
      try {
        await api.saveProductCost(product.id, Number(product.buyingPrice || 0));
      } catch (costErr) {
        const msg = costErr instanceof Error ? costErr.message : String(costErr);
        return `Product was saved, but buying price could not be saved: ${msg} Tap Save again to retry (updates the same product, no duplicate).`;
      }
    }
    return null;
  },

  /**
   * Removes a product only if it has no history. Products that were ever sold, received, moved or
   * requested are DEACTIVATED instead, so past sales, stock ledger and reports stay intact.
   * Returns 'deleted' or 'deactivated'.
   */
  async deleteProduct(id: string): Promise<'deleted' | 'deactivated'> {
    guardConfigured();
    const used = async (table: string) => {
      const { count, error } = await runWithAuthRetry(() => supabase.from(table).select('id', { count: 'exact', head: true }).eq('product_id', id));
      if (error) throw new Error(friendlyDbError(error.message));
      return (count || 0) > 0;
    };
    await Promise.all(['sale_items', 'stock_movements', 'transfer_items', 'stock_request_items', 'return_items'].map(used));
    // branch_stock is a protected ledger: the server clears it through its own RPCs.
    // Deactivating keeps sales/history intact and never fails with a permission error.
    const { error } = await runWithAuthRetry(() => supabase.from('products').update({ is_active: false }).eq('id', id));
    if (error) throw new Error(friendlyDbError(error.message));
    return 'deactivated';
  },

  async saveTransfer(transfer: StockTransfer) {
    await runOps([
      { id: opId(), mode: 'upsert', table: 'stock_transfers', row: transferToDb(transfer) },
      { id: opId(), mode: 'delete', table: 'transfer_items', column: 'transfer_id', value: transfer.id },
      ...transfer.items.map((i) => ({
        id: opId(),
        mode: 'upsert' as const,
        table: 'transfer_items',
        row: { id: `${transfer.id}-${i.productId}`, transfer_id: transfer.id, product_id: i.productId, quantity: i.quantity, received_quantity: i.receivedQuantity ?? null },
      })),
    ]);
  },

  // ---------- Secure operations (single database transaction each; the server re-checks everything) ----------
  async rpc<T = any>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await runWithAuthRetry(() => supabase.rpc(fn, args));
    if (error) throw new Error(friendlyDbError(error.message));
    return data as T;
  },

  /** Creates a sale. The server prices it, deducts stock, records payments and invoice number; safe to retry with the same clientRef. */
  async createSale(input: {
    branchId: string; customerId?: string; dueDate?: string; notes?: string; clientRef: string; payInFull?: boolean;
    items: { productId: string; unitId?: string; qty: number; discount?: number; unitPrice?: number }[];
    payments: { method: string; amount: number; reference?: string }[];
  }): Promise<Sale & { change: number; duplicate: boolean }> {
    const r = await api.rpc<any>('create_sale', { p: {
      tenant_id: getActiveTenantId(), branch_id: input.branchId, client_ref: input.clientRef, customer_id: input.customerId || null,
      due_date: input.dueDate || null, notes: input.notes || null, pay_in_full: !!input.payInFull,
      items: input.items.map((i) => ({
        product_id: i.productId,
        unit_id: i.unitId || null,
        qty: i.qty,
        discount: i.discount || 0,
        ...(i.unitPrice != null ? { unit_price: i.unitPrice } : {}),
      })),
      payments: input.payments.filter((x) => x.amount > 0).map((x) => ({ method: x.method, amount: x.amount, reference: x.reference || null })),
    } });
    return { ...r, items: (r.items || []).map((i: any) => ({ ...i })), profit: 0, change: Number(r.change || 0), duplicate: !!r.duplicate } as Sale & { change: number; duplicate: boolean };
  },

  async returnSale(saleId: string, reason: string, items?: { saleItemId: string; qty: number }[]) {
    return api.rpc<{ returnId: string; totalRefund: number; fullyReturned: boolean }>('return_sale', { p: {
      tenant_id: getActiveTenantId(), sale_id: saleId, reason, client_ref: `ret-${saleId}-${Date.now()}`,
      items: items ? items.map((i) => ({ sale_item_id: i.saleItemId, qty: i.qty })) : null,
    } });
  },

  async receiveStock(input: { branchId: string; supplierId?: string; reference?: string; items: { productId: string; unitId?: string; qty: number; unitCost?: number }[] }) {
    return api.rpc('receive_stock', { p: {
      tenant_id: getActiveTenantId(), branch_id: input.branchId, supplier_id: input.supplierId || null, reference: input.reference || null,
      client_ref: `rcv-${crypto.randomUUID()}`,
      items: input.items.map((i) => ({ product_id: i.productId, unit_id: i.unitId || null, qty: i.qty, unit_cost: i.unitCost ?? null })),
    } });
  },

  async adjustStock(input: { branchId: string; productId: string; mode: 'set' | 'add' | 'reduce' | 'wastage' | 'opening'; qty: number; reason: string }) {
    return api.rpc('adjust_stock', { p: {
      tenant_id: getActiveTenantId(), branch_id: input.branchId, product_id: input.productId, mode: input.mode, qty: input.qty,
      reason: input.reason, client_ref: `adj-${crypto.randomUUID()}`,
    } });
  },

  async completeTransfer(transferId: string, received: Record<string, number>) {
    return api.rpc('complete_transfer', { p: { tenant_id: getActiveTenantId(), transfer_id: transferId, received, client_ref: `tr-${transferId}-${Date.now()}` } });
  },

  async setBranchPrices(productId: string, prices: Record<string, { sellingPrice?: number; buyingPrice?: number }>) {
    return api.rpc('set_branch_prices', { p: { tenant_id: getActiveTenantId(), product_id: productId, prices } });
  },

  // ---------- Onboarding, subscription portal, platform administration ----------
  async registrationOpen(): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    const { data } = await supabase.rpc('registration_open');
    return data === true;
  },
  async registerBusiness(input: { businessName: string; businessType?: string; ownerFirst: string; ownerLast?: string; ownerPhone: string; password: string; address?: string; branchName?: string }) {
    return api.rpc<{ business_id: string }>('register_business', { p: {
      business_name: input.businessName, business_type: input.businessType || null, owner_first: input.ownerFirst, owner_last: input.ownerLast || '',
      owner_phone: input.ownerPhone, password: input.password, address: input.address || null, branch_name: input.branchName || 'Main Branch' } });
  },
  async createMyBusiness(input: { businessName: string; businessType?: string; address?: string }) {
    return api.rpc<{ business_id: string }>('create_my_business', { p: { business_name: input.businessName, business_type: input.businessType || null, address: input.address || null } });
  },
  async amIPlatformAdmin(): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    const { data } = await supabase.rpc('am_i_platform_admin');
    return data === true;
  },
  async mySubscription() { return api.rpc<any>('my_subscription', { p_business: getActiveTenantId() }); },
  async submitSubscriptionPayment(input: { planId: string; months: number; method: string; reference: string; amount?: number }) {
    return api.rpc<any>('submit_subscription_payment', { p: { business_id: getActiveTenantId(), plan_id: input.planId, months: input.months, method: input.method, reference: input.reference, amount: input.amount ?? null, client_ref: `sp-${crypto.randomUUID()}` } });
  },
  async requestPlanChange(planId: string | null, note: string, kind: 'plan_change' | 'cancel' | 'support' = 'plan_change') {
    return api.rpc<string>('request_plan_change', { p_business: getActiveTenantId(), p_plan: planId, p_note: note, p_kind: kind });
  },
  platform: {
    overview: () => api.rpc<any>('platform_overview', {}),
    businesses: () => api.rpc<any[]>('platform_list_businesses', {}),
    payments: (status?: string) => api.rpc<any[]>('platform_list_payments', { p_status: status || null }),
    requests: () => api.rpc<any[]>('platform_list_requests', {}),
    verifyPayment: (id: string, approve: boolean, note?: string) => api.rpc<any>('platform_verify_payment', { p_payment: id, p_approve: approve, p_note: note || null }),
    setSubscription: (businessId: string, f: { status?: string; planId?: string; periodEnd?: string; graceDays?: number; note?: string }) =>
      api.rpc<any>('platform_set_subscription', { p_business: businessId, p_status: f.status || null, p_plan: f.planId || null, p_period_end: f.periodEnd || null, p_grace_days: f.graceDays ?? null, p_note: f.note || null }),
    handleRequest: (id: string, done: boolean) => api.rpc<void>('platform_handle_request', { p_request: id, p_done: done }),
    createBusiness: (input: Record<string, unknown>) => api.rpc<any>('platform_create_business', { p: input }),
    setSetting: (key: string, value: unknown) => api.rpc<void>('platform_set_setting', { p_key: key, p_value: value }),
    async plans() { const { data, error } = await supabase.from('subscription_plans').select('*').order('sort_order'); if (error) throw new Error(friendlyDbError(error.message)); return data || []; },
    async savePlan(plan: Record<string, unknown>) { return api.rpc<void>('platform_save_plan', { p: plan }); },
    async settings() { const { data } = await supabase.from('platform_settings').select('*'); return Object.fromEntries((data || []).map((r: any) => [r.key, r.value])); },
  },

  async saveProductCost(productId: string, cost: number) {
    if (!costAccess) return;
    const tid = getActiveTenantId();
    const row = { tenant_id: tid, product_id: productId, branch_id: '', buying_price: cost, updated_at: new Date().toISOString() };
    const { error } = await runWithAuthRetry(() => supabase.from('product_costs').upsert(row));
    if (error) throw new Error(friendlyDbError(error.message));
  },

  async saveNotification(notification: Notification) { await runOps([{ id: opId(), mode: 'upsert', table: 'notifications', row: notificationToDb(notification) }]); },
  async saveAuditLog(log: AuditLog) { await runOps([{ id: opId(), mode: 'upsert', table: 'audit_logs', row: auditToDb(log) }]); },
  async saveSettings(settings: SystemSettings) {
    try {
      await runOps([{ id: opId(), mode: 'upsert', table: 'system_settings', row: settingsToDb(settings) }]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Self-heal duplicate/legacy settings row: keep the existing row id and retry once.
      if (/duplicate key|unique constraint|23505|already saved/i.test(msg)) {
        settingsRowId = null;
        await api.loadSettings();
        await runOps([{ id: opId(), mode: 'upsert', table: 'system_settings', row: settingsToDb(settings) }]);
        return;
      }
      throw e;
    }
  },
  async saveExpense(expense: Expense) { await runOps([{ id: opId(), mode: 'upsert', table: 'expenses', row: expenseToDb(expense) }]); },

  async deleteExpense(id: string) {
    await runOps([{ id: opId(), mode: 'delete', table: 'expenses', column: 'id', value: id }]);
  },

  async saveCreditSale(creditSale: CreditSale) { await runOps([{ id: opId(), mode: 'upsert', table: 'credit_sales', row: creditToDb(creditSale) }]); },
  async saveAccountBalance(balance: AccountBalance) { await runOps([{ id: opId(), mode: 'upsert', table: 'account_balances', row: balanceToDb(balance) }]); },
  async saveCapital(capital: Capital) { await runOps([{ id: opId(), mode: 'upsert', table: 'capitals', row: capitalToDb(capital) }]); },

  async saveStockRequest(request: StockRequest) {
    await runOps([
      { id: opId(), mode: 'upsert', table: 'stock_requests', row: requestToDb(request) },
      { id: opId(), mode: 'delete', table: 'stock_request_items', column: 'request_id', value: request.id },
      ...request.items.map((item) => ({ id: opId(), mode: 'upsert' as const, table: 'stock_request_items', row: requestItemToDb(request.id, item) })),
    ]);
  },
  async deleteStockRequest(id: string) {
    await runOps([
      { id: opId(), mode: 'delete', table: 'stock_request_items', column: 'request_id', value: id },
      { id: opId(), mode: 'delete', table: 'stock_requests', column: 'id', value: id },
    ]);
  },
  async saveStockAddition(addition: StockAddition) { await runOps([{ id: opId(), mode: 'upsert', table: 'stock_additions', row: additionToDb(addition) }]); },

  async saveCashCredit(credit: CashCredit) {
    await runOps([
      { id: opId(), mode: 'upsert', table: 'cash_credits', row: cashCreditToDb(credit) },
      { id: opId(), mode: 'delete', table: 'cash_credit_repayments', column: 'cash_credit_id', value: credit.id },
      ...credit.repayments.map((r) => ({
        id: opId(),
        mode: 'upsert' as const,
        table: 'cash_credit_repayments',
        row: repaymentToDb(credit.id, r),
      })),
    ]);
  },

  async deleteCashCredit(id: string) {
    await runOps([
      { id: opId(), mode: 'delete', table: 'cash_credit_repayments', column: 'cash_credit_id', value: id },
      { id: opId(), mode: 'delete', table: 'cash_credits', column: 'id', value: id },
    ]);
  },

  /**
   * Changes the signed-in user's own password (current password required, checked on the server).
   * Returns false when the current password is wrong.
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<boolean> {
    guardConfigured();
    const { error } = await runWithAuthRetry(() => supabase.rpc('set_user_password', {
      p_user_id: userId, p_new_password: newPassword, p_old_password: currentPassword,
    }));
    if (!error) return true;
    if (/current password is incorrect/i.test(error.message)) return false;
    throw new Error(friendlyDbError(error.message));
  },

  async saveQuickSaleButton(button: QuickSaleButton) { await runOps([{ id: opId(), mode: 'upsert', table: 'quick_sale_buttons', row: quickButtonToDb(button) }]); },

  async deleteQuickSaleButton(id: string) {
    await runOps([{ id: opId(), mode: 'delete', table: 'quick_sale_buttons', column: 'id', value: id }]);
  },

  // --- Package / multi-barcode support (product_barcodes, migration 0020) ---
  async listProductBarcodes(): Promise<ProductBarcode[]> {
    const tid = getActiveTenantId();
    if (!tid) return [];
    const { data, error } = await runWithAuthRetry(() => supabase.from('product_barcodes').select('*').eq('tenant_id', tid));
    if (error) throw new Error(friendlyDbError(error.message));
    return (data || []).map((r: any) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      productId: String(r.product_id),
      barcode: String(r.barcode),
      symbology: String(r.symbology || 'code128'),
      unitId: r.unit_id ? String(r.unit_id) : undefined,
      unitLabel: r.unit_label ? String(r.unit_label) : undefined,
      isPrimary: !!r.is_primary,
      createdAt: String(r.created_at || ''),
    }));
  },

  async addProductBarcode(input: {
    productId: string; barcode: string; unitId?: string; unitLabel?: string; isPrimary?: boolean;
  }): Promise<void> {
    const tid = getActiveTenantId();
    if (!tid) throw new Error('No active business selected.');
    const row = {
      tenant_id: tid,
      product_id: input.productId,
      barcode: input.barcode.trim(),
      unit_id: input.unitId || null,
      unit_label: input.unitLabel || null,
      is_primary: !!input.isPrimary,
      symbology: 'code128',
    };
    const { error } = await runWithAuthRetry(() => supabase.from('product_barcodes').insert(row));
    if (error) throw new Error(friendlyDbError(error.message));
  },

  async deleteProductBarcode(id: string): Promise<void> {
    const { error } = await runWithAuthRetry(() => supabase.from('product_barcodes').delete().eq('id', id));
    if (error) throw new Error(friendlyDbError(error.message));
  },
};
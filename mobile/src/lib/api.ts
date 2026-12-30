// Cloud data layer for the Metro Care POS mobile app. Mirrors the web app's
// api.ts — same tables, same mappers, same SHA-256 auth against Supabase.

import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';
import { getActiveTenantId, loginEmail, normalizeLogin, resolveActiveBusiness, setActiveTenantId } from './tenant';
import { uploadCloudinaryImage, deleteCloudinaryImage } from './cloudinary';
import { normalizeMessage } from './errorBus';
import { normalizeBarcode } from './barcodeProtocol';

export { deleteCloudinaryImage };

export { SUPABASE_URL, SUPABASE_ANON_KEY };

// ---------------- Types ----------------
export interface User {
  id: string; username: string; email: string; firstName: string; lastName: string;
  role: 'admin' | 'cashier'; branchId: string | null; isActive: boolean;
  createdAt: string; lastLogin?: string; avatar?: string; password?: string;
  permissions?: string[];
}
export interface Branch { id: string; name: string; address: string; phone: string; email: string; manager: string; isActive: boolean; createdAt: string; }
export interface Category { id: string; name: string; description: string; isActive: boolean; }
export interface Supplier { id: string; name: string; contactPerson: string; phone: string; email: string; address: string; isActive: boolean; createdAt: string; }
export interface Customer { id: string; name: string; phone: string; email?: string; address?: string; creditBalance: number; totalPurchases: number; createdAt: string; isActive: boolean; }
export interface ProductUnit { id: string; label: string; factorToBase: number; price?: number; isDefault?: boolean; }
export interface Product { id: string; name: string; sku: string; barcode: string; categoryId: string; supplierId: string; description: string; buyingPrice: number; sellingPrice: number; vatPercent: number; minimumStock: number; expiryDate?: string; imageUrl?: string; isActive: boolean; createdAt: string; baseUnit?: string; sellingUnits?: ProductUnit[]; purchaseUnits?: ProductUnit[]; }
export interface QuickSaleButton { id: string; label: string; items: { productId: string; quantity: number }[]; color: string; branchScope: string; isActive: boolean; createdBy: string; createdAt: string; }
export interface ProductBarcode { id: string; productId: string; barcode: string; unitId?: string; unitLabel?: string; isPrimary: boolean; }
export interface BranchStock { id: string; productId: string; branchId: string; quantity: number; lastUpdated: string; sellingPrice?: number; }
export interface StockMovement { id: string; productId: string; branchId: string; movementType: string; quantity: number; previousStock: number; newStock: number; reason: string; userId: string; referenceId?: string; createdAt: string; }
export interface SaleItem { id: string; productId: string; quantity: number; unitPrice: number; discount: number; vatAmount: number; total: number; unitLabel?: string; baseQuantity?: number; conversionFactor?: number; }
export interface Sale { id: string; invoiceNumber: string; branchId: string; customerId?: string; userId: string; items: SaleItem[]; subtotal: number; totalDiscount: number; totalVat: number; totalAmount: number; amountPaid: number; balance: number; paymentMethod: string; profit: number; createdAt: string; isReturned: boolean; returnId?: string; }
export interface TransferItem { productId: string; quantity: number; receivedQuantity?: number; }
export interface StockTransfer { id: string; fromBranchId: string; toBranchId: string; status: string; notes: string; createdBy: string; createdAt: string; completedAt?: string; items: TransferItem[]; }
export interface Notification { id: string; type: string; title: string; message: string; branchId?: string; isRead: boolean; createdAt: string; }
export interface AuditLog { id: string; action: string; module: string; description: string; userId: string; branchId?: string; ipAddress?: string; metadata?: unknown; createdAt: string; }
export interface Expense { id: string; branchId: string; category: string; description: string; amount: number; date: string; recordedBy?: string; createdAt: string; }
export interface CreditSale { id: string; saleId: string; customerId: string; branchId: string; totalAmount: number; amountPaid: number; balance: number; dueDate?: string; status: string; createdAt: string; updatedAt: string; }
export interface AccountBalance { id: string; branchId: string; openingBalance: number; totalSales: number; totalExpenses: number; totalReceived: number; currentBalance: number; lastUpdated: string; }
export interface Capital { id: string; branchId: string; initialCapital: number; additionalCapital: number; totalCapital: number; stockValue: number; cashInHand: number; lastUpdated: string; }
export interface StockRequestItem { productId: string; requestedQuantity: number; approvedQuantity?: number; unitCost: number; totalCost: number; }
export interface StockRequest { id: string; requestNumber: string; branchId: string; requestedBy: string; items: StockRequestItem[]; totalCost: number; status: string; notes?: string; approvedBy?: string; approvedAt?: string; rejectionReason?: string; createdAt: string; updatedAt: string; }
export interface StockAddition { id: string; requestId: string; branchId: string; addedBy: string; items: unknown[]; totalCost: number; addedAt: string; }
export interface Settings {
  businessName: string; businessAddress: string; businessPhone: string; businessEmail: string;
  logoUrl: string; taxRate: number; currency: string; lowStockThreshold: number; receiptFooter: string;
}

export interface AppData {
  users: User[]; branches: Branch[]; categories: Category[]; suppliers: Supplier[];
  customers: Customer[]; products: Product[]; productBarcodes: ProductBarcode[]; branchStocks: BranchStock[];
  stockMovements: StockMovement[]; sales: Sale[]; stockTransfers: StockTransfer[];
  notifications: Notification[]; auditLogs: AuditLog[]; expenses: Expense[];
  creditSales: CreditSale[]; accountBalances: AccountBalance[]; capitals: Capital[];
  stockRequests: StockRequest[]; stockAdditions: StockAddition[]; quickSaleButtons: QuickSaleButton[]; settings: Settings;
}

// ---------------- Mappers ----------------
const n = (v: unknown) => Number(v || 0);
const s = (v: unknown) => String(v || '');

export const userToDb = (u: User, passwordHash?: string) => {
  const row: Record<string, unknown> = {
    id: u.id, username: u.username, email: u.email || '', first_name: u.firstName,
    last_name: u.lastName, role: u.role, branch_id: u.branchId || null,
    is_active: u.isActive, created_at: u.createdAt, last_login: u.lastLogin || null, avatar: u.avatar || null,
  };
  if (passwordHash !== undefined) row.password_hash = passwordHash;
  return row;
};
const userFromDb = (x: any): User => {
  const role = String(x.tenant_role || x.role || 'cashier');
  const extra = Array.isArray(x.permissions) ? x.permissions.filter((p: unknown) => typeof p === 'string') as string[] : [];
  const canNegotiate = ['owner', 'admin', 'branch_manager', 'supervisor'].includes(role)
    || extra.some((p) => p === '*' || p === 'sales.custom_price' || p === 'sales.discount');
  return { id: s(x.id), username: x.username, email: x.email || '', firstName: x.first_name || '', lastName: x.last_name || '', role: x.role, branchId: x.branch_id || null, isActive: x.is_active, createdAt: x.created_at, lastLogin: x.last_login || undefined, avatar: x.avatar || undefined, permissions: canNegotiate ? [...extra, 'sales.custom_price'] : extra };
};

const branchToDb = (b: Branch) => ({ id: b.id, name: b.name, address: b.address, phone: b.phone, email: b.email, manager: b.manager, is_active: b.isActive, created_at: b.createdAt });
const branchFromDb = (x: any): Branch => ({ id: s(x.id), name: x.name, address: x.address || '', phone: x.phone || '', email: x.email || '', manager: x.manager || '', isActive: x.is_active, createdAt: x.created_at });

const categoryToDb = (c: Category) => ({ id: c.id, name: c.name, description: c.description, is_active: c.isActive });
const categoryFromDb = (x: any): Category => ({ id: s(x.id), name: x.name, description: x.description || '', isActive: x.is_active });

const supplierToDb = (x: Supplier) => ({ id: x.id, name: x.name, contact_person: x.contactPerson, phone: x.phone, email: x.email, address: x.address, is_active: x.isActive, created_at: x.createdAt });
const supplierFromDb = (x: any): Supplier => ({ id: s(x.id), name: x.name, contactPerson: x.contact_person || '', phone: x.phone || '', email: x.email || '', address: x.address || '', isActive: x.is_active, createdAt: x.created_at });

const customerToDb = (c: Customer) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email || null, address: c.address || null, credit_balance: c.creditBalance, total_purchases: c.totalPurchases, created_at: c.createdAt, is_active: c.isActive });
const customerFromDb = (x: any): Customer => ({ id: s(x.id), name: x.name, phone: x.phone || '', email: x.email || undefined, address: x.address || undefined, creditBalance: n(x.credit_balance), totalPurchases: n(x.total_purchases), createdAt: x.created_at, isActive: x.is_active });

const normUnits = (v: any): ProductUnit[] => {
  if (!Array.isArray(v)) return [];
  return v.map((e: any, idx: number) => {
    const label = String(e?.label || '').trim();
    const factor = Number(e?.factorToBase ?? e?.factor ?? 1);
    const price = Number(e?.price);
    const id = String(e?.id || '').trim() || label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `u${idx}`;
    return { id, label, factorToBase: Number.isFinite(factor) && factor > 0 ? factor : 1, ...(Number.isFinite(price) && price > 0 ? { price } : {}), ...(e?.isDefault ? { isDefault: true } : {}) };
  }).filter((u) => !!u.label);
};
const cleanRef = (v: unknown): string | null => {
  const t = String(v ?? '').trim();
  return t && t !== 'null' && t !== 'undefined' ? t : null;
};
// Costs live in RLS-protected product_costs (merged via get_cost_data for costs.view roles).
// Never write products.buying_price: cutover keeps it 0 so cashiers cannot read costs from products.
let costAccess = false;
const productToDb = (p: Product) => ({
  id: p.id, name: String(p.name || '').trim(), sku: String(p.sku || '').trim(),
  barcode: cleanRef(p.barcode), category_id: cleanRef(p.categoryId), supplier_id: cleanRef(p.supplierId),
  description: p.description || '', selling_price: Number(p.sellingPrice || 0),
  vat_percent: Number(p.vatPercent || 0), minimum_stock: Number(p.minimumStock || 0),
  expiry_date: p.expiryDate || null, image_url: p.imageUrl || null, is_active: p.isActive !== false,
  created_at: p.createdAt || new Date().toISOString(),
  base_unit: p.baseUnit || 'piece', selling_units: normUnits(p.sellingUnits), purchase_units: normUnits(p.purchaseUnits),
});
const productFromDb = (x: any): Product => ({ id: s(x.id), name: x.name, sku: x.sku, barcode: x.barcode ? s(x.barcode) : '', categoryId: cleanRef(x.category_id) || '', supplierId: cleanRef(x.supplier_id) || '', description: x.description || '', buyingPrice: 0, sellingPrice: n(x.selling_price), vatPercent: n(x.vat_percent), minimumStock: n(x.minimum_stock), expiryDate: x.expiry_date || undefined, imageUrl: x.image_url || undefined, isActive: x.is_active, createdAt: x.created_at, baseUnit: x.base_unit || 'piece', sellingUnits: normUnits(x.selling_units), purchaseUnits: normUnits(x.purchase_units) });
const quickButtonFromDb = (b: any): QuickSaleButton => ({ id: s(b.id), label: b.label, items: b.items || [], color: b.color || 'blue', branchScope: b.branch_scope || 'all', isActive: b.is_active, createdBy: s(b.created_by || ''), createdAt: b.created_at || '' });

const stockToDb = (x: BranchStock) => ({ id: x.id, product_id: x.productId, branch_id: x.branchId, quantity: x.quantity, last_updated: x.lastUpdated, ...(x.sellingPrice != null ? { selling_price: x.sellingPrice } : {}) });
const stockFromDb = (x: any): BranchStock => ({ id: s(x.id), productId: s(x.product_id), branchId: s(x.branch_id), quantity: n(x.quantity), lastUpdated: x.last_updated, ...(x.selling_price != null ? { sellingPrice: n(x.selling_price) } : {}) });

const movementToDb = (x: StockMovement) => ({ id: x.id, product_id: x.productId, branch_id: x.branchId, movement_type: x.movementType, quantity: x.quantity, previous_stock: x.previousStock, new_stock: x.newStock, reason: x.reason, user_id: x.userId, reference_id: x.referenceId || null, created_at: x.createdAt });
const movementFromDb = (x: any): StockMovement => ({ id: s(x.id), productId: s(x.product_id), branchId: s(x.branch_id), movementType: x.movement_type, quantity: n(x.quantity), previousStock: n(x.previous_stock), newStock: n(x.new_stock), reason: x.reason || '', userId: s(x.user_id || ''), referenceId: x.reference_id || undefined, createdAt: x.created_at });

const saleToDb = (x: Sale) => ({ id: x.id, invoice_number: x.invoiceNumber, branch_id: x.branchId, customer_id: x.customerId || null, user_id: x.userId, subtotal: x.subtotal, total_discount: x.totalDiscount, total_vat: x.totalVat, total_amount: x.totalAmount, amount_paid: x.amountPaid, balance: x.balance, payment_method: x.paymentMethod, profit: x.profit, created_at: x.createdAt, is_returned: x.isReturned, return_id: x.returnId || null });
const saleItemToDb = (saleId: string, i: SaleItem) => ({ id: i.id, sale_id: saleId, product_id: i.productId, quantity: i.quantity, unit_price: i.unitPrice, discount: i.discount, vat_amount: i.vatAmount, total: i.total, unit_label: i.unitLabel || null, base_quantity: i.baseQuantity ?? null, conversion_factor: i.conversionFactor ?? null });
const saleFromDb = (x: any, items: any[] = []): Sale => ({ id: s(x.id), invoiceNumber: x.invoice_number, branchId: s(x.branch_id), customerId: x.customer_id ? s(x.customer_id) : undefined, userId: s(x.user_id || ''), items: items.map((i) => ({ id: s(i.id), productId: s(i.product_id), quantity: n(i.quantity), unitPrice: n(i.unit_price), discount: n(i.discount), vatAmount: n(i.vat_amount), total: n(i.total), unitLabel: i.unit_label || undefined, baseQuantity: i.base_quantity != null ? n(i.base_quantity) : undefined, conversionFactor: i.conversion_factor != null ? n(i.conversion_factor) : undefined })), subtotal: n(x.subtotal), totalDiscount: n(x.total_discount), totalVat: n(x.total_vat), totalAmount: n(x.total_amount), amountPaid: n(x.amount_paid), balance: n(x.balance), paymentMethod: x.payment_method, profit: n(x.profit), createdAt: x.created_at, isReturned: x.is_returned, returnId: x.return_id || undefined });

const transferToDb = (x: StockTransfer) => ({ id: x.id, from_branch_id: x.fromBranchId, to_branch_id: x.toBranchId, status: x.status, notes: x.notes, created_by: x.createdBy, created_at: x.createdAt, completed_at: x.completedAt || null });
const transferItemToDb = (tid: string, i: TransferItem) => ({ id: `${tid}-${i.productId}`, transfer_id: tid, product_id: i.productId, quantity: i.quantity, received_quantity: i.receivedQuantity ?? null });
const transferFromDb = (x: any, items: any[] = []): StockTransfer => ({ id: s(x.id), fromBranchId: s(x.from_branch_id), toBranchId: s(x.to_branch_id), status: x.status, notes: x.notes || '', createdBy: s(x.created_by || ''), createdAt: x.created_at, completedAt: x.completed_at || undefined, items: items.map((i) => ({ productId: s(i.product_id), quantity: n(i.quantity), receivedQuantity: i.received_quantity != null ? n(i.received_quantity) : undefined })) });

const notificationToDb = (x: Notification) => ({ id: x.id, type: x.type, title: x.title, message: x.message, branch_id: x.branchId || null, is_read: x.isRead, created_at: x.createdAt });
const notificationFromDb = (x: any): Notification => ({ id: s(x.id), type: x.type, title: x.title, message: x.message || '', branchId: x.branch_id || undefined, isRead: x.is_read, createdAt: x.created_at });

const auditToDb = (x: AuditLog) => ({ id: x.id, action: x.action, module: x.module, description: x.description, user_id: x.userId, branch_id: x.branchId || null, ip_address: x.ipAddress || null, metadata: x.metadata || null, created_at: x.createdAt });
const auditFromDb = (x: any): AuditLog => ({ id: s(x.id), action: x.action, module: x.module, description: x.description, userId: s(x.user_id || ''), branchId: x.branch_id || undefined, ipAddress: x.ip_address || undefined, metadata: x.metadata || undefined, createdAt: x.created_at });

let settingsRowId: string | null = null;
const settingsToDb = (x: Settings) => {
  const row: Record<string, unknown> = { id: settingsRowId || `settings-${getActiveTenantId() || '1'}`, business_name: x.businessName, business_address: x.businessAddress, business_phone: x.businessPhone, business_email: x.businessEmail, tax_rate: x.taxRate, currency: x.currency, low_stock_threshold: x.lowStockThreshold, receipt_footer: x.receiptFooter };
  if (x.logoUrl) row.logo_url = x.logoUrl;
  return row;
};
const settingsFromDb = (x: any): Settings => ({ businessName: x.business_name, businessAddress: x.business_address || '', businessPhone: x.business_phone || '', businessEmail: x.business_email || '', logoUrl: x.logo_url || '', taxRate: n(x.tax_rate), currency: x.currency || 'UGX', lowStockThreshold: n(x.low_stock_threshold), receiptFooter: x.receipt_footer || '' });

const expenseToDb = (x: Expense) => ({ id: x.id, branch_id: x.branchId, category: x.category, description: x.description, amount: x.amount, date: x.date, recorded_by: x.recordedBy || null, created_at: x.createdAt });
const expenseFromDb = (x: any): Expense => ({ id: s(x.id), branchId: s(x.branch_id), category: x.category, description: x.description || '', amount: n(x.amount), date: x.date, recordedBy: x.recorded_by ? s(x.recorded_by) : '', createdAt: x.created_at });

const creditToDb = (x: CreditSale) => ({ id: x.id, sale_id: x.saleId, customer_id: x.customerId, branch_id: x.branchId, total_amount: x.totalAmount, amount_paid: x.amountPaid, balance: x.balance, due_date: x.dueDate || null, status: x.status, created_at: x.createdAt, updated_at: x.updatedAt });
const creditFromDb = (x: any): CreditSale => ({ id: s(x.id), saleId: s(x.sale_id), customerId: s(x.customer_id), branchId: s(x.branch_id), totalAmount: n(x.total_amount), amountPaid: n(x.amount_paid), balance: n(x.balance), dueDate: x.due_date || undefined, status: x.status, createdAt: x.created_at, updatedAt: x.updated_at });

const additionToDb = (x: StockAddition) => ({ id: x.id, request_id: x.requestId, branch_id: x.branchId, added_by: x.addedBy, items: x.items, total_cost: x.totalCost, added_at: x.addedAt });

const balanceToDb = (x: AccountBalance) => ({ id: x.id, branch_id: x.branchId, opening_balance: x.openingBalance, total_sales: x.totalSales, total_expenses: x.totalExpenses, total_received: x.totalReceived, current_balance: x.currentBalance, last_updated: x.lastUpdated });
const balanceFromDb = (x: any): AccountBalance => ({ id: s(x.id), branchId: s(x.branch_id), openingBalance: n(x.opening_balance), totalSales: n(x.total_sales), totalExpenses: n(x.total_expenses), totalReceived: n(x.total_received), currentBalance: n(x.current_balance), lastUpdated: x.last_updated });

const capitalToDb = (x: Capital) => ({ id: x.id, branch_id: x.branchId, initial_capital: x.initialCapital, additional_capital: x.additionalCapital, total_capital: x.totalCapital, stock_value: x.stockValue, cash_in_hand: x.cashInHand, last_updated: x.lastUpdated });
const capitalFromDb = (x: any): Capital => ({ id: s(x.id), branchId: s(x.branch_id), initialCapital: n(x.initial_capital), additionalCapital: n(x.additional_capital), totalCapital: n(x.total_capital), stockValue: n(x.stock_value), cashInHand: n(x.cash_in_hand), lastUpdated: x.last_updated });

const requestToDb = (x: StockRequest) => ({ id: x.id, request_number: x.requestNumber, branch_id: x.branchId, requested_by: x.requestedBy, total_cost: x.totalCost, status: x.status, notes: x.notes || '', approved_by: x.approvedBy || null, approved_at: x.approvedAt || null, rejection_reason: x.rejectionReason || null, created_at: x.createdAt, updated_at: x.updatedAt });
const requestItemToDb = (rid: string, i: StockRequestItem) => ({ id: `${rid}-${i.productId}`, request_id: rid, product_id: i.productId, requested_quantity: i.requestedQuantity, approved_quantity: i.approvedQuantity ?? null, unit_cost: i.unitCost, total_cost: i.totalCost });
const requestFromDb = (x: any, items: any[] = []): StockRequest => ({ id: s(x.id), requestNumber: x.request_number, branchId: s(x.branch_id), requestedBy: s(x.requested_by || ''), items: items.map((i) => ({ productId: s(i.product_id), requestedQuantity: n(i.requested_quantity), approvedQuantity: i.approved_quantity != null ? n(i.approved_quantity) : undefined, unitCost: n(i.unit_cost), totalCost: n(i.total_cost) })), totalCost: n(x.total_cost), status: x.status, notes: x.notes || '', approvedBy: x.approved_by ? s(x.approved_by) : undefined, approvedAt: x.approved_at || undefined, rejectionReason: x.rejection_reason || undefined, createdAt: x.created_at, updatedAt: x.updated_at });

// ---------------- Helpers ----------------
// tenant_id is stamped here for convenience only; the database verifies membership (RLS) on every write.
const withTenant = <T extends object>(row: T): T => {
  const t = getActiveTenantId();
  return t && (row as any).tenant_id === undefined ? { ...row, tenant_id: t } : row;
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

const assertSession = async () => {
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
 * retry can never create a duplicate or change the payload. Always resolves to { data, error }.
 */
const runWithAuthRetry = async <T extends { data: any; error: any }>(
  make: () => PromiseLike<T>,
): Promise<T> => {
  await assertSession();
  let res = await make();
  if (res?.error && isAuthTokenError(res.error)) {
    const refreshed = await refreshSessionShared();
    if (refreshed) res = await make();
  }
  return res;
};

/** All RPCs run as an authenticated user; an expired session would otherwise fail as anonymous. */
const rpcCall = async (fn: string, args: Record<string, unknown>) => {
  return runWithAuthRetry(() => supabase.rpc(fn as never, args as never));
};
const insert = async <T extends object>(table: string, rows: T[]) => {
  const payload = rows.map(withTenant) as any;
  const { error } = await runWithAuthRetry(() => supabase.from(table).insert(payload));
  if (error) throw dbError(error, `Could not save ${table}`);
};
const dbError = (e: any, context: string) => new Error(normalizeMessage(e, `Could not save ${context}. Please try again.`));
const upsert = async <T extends object>(table: string, row: T) => {
  const payload = withTenant(row) as any;
  const { error } = await runWithAuthRetry(() => supabase.from(table).upsert(payload));
  if (error) throw dbError(error, `Could not save ${table}`);
};
const del = async (table: string, column: string, value: string) => {
  const { error } = await runWithAuthRetry(() => supabase.from(table).delete().eq(column as never, value));
  if (error) throw dbError(error, `Could not delete from ${table}`);
};

export const api = {
  async login(username: string, password: string): Promise<User> {
    if (!normalizeLogin(username)) throw new Error('Enter your mobile number');
    const { data: auth, error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password });
    if (error || !auth.user) throw new Error('Incorrect mobile number or password');
    return api.loadMyProfile();
  },

  /** Resolves the active business and this user's profile row from the existing Supabase session. */
  async loadMyProfile(): Promise<User> {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session) throw new Error('Not signed in');
    const business = await resolveActiveBusiness();
    if (!business) { await supabase.auth.signOut(); throw new Error('This account is not linked to an active business'); }
    const { data, error } = await supabase.from('users').select('*')
      .eq('auth_user_id', sess.session.user.id).eq('tenant_id', business.business_id).maybeSingle();
    if (error) throw error;
    if (!data || !data.is_active) { await supabase.auth.signOut(); throw new Error('This account is deactivated or missing'); }
    return userFromDb(data);
  },

  async signOut() {
    setActiveTenantId(null);
    settingsRowId = null;
    await supabase.auth.signOut();
  },

  /** Changes the signed-in user's own password; the current password is verified on the server. */
  async changePassword(userId: string, current: string, next: string) {
    const { error } = await rpcCall('set_user_password', { p_user_id: userId, p_new_password: next, p_old_password: current });
    if (error) throw new Error(/current password is incorrect/i.test(error.message) ? 'Current password is incorrect' : error.message);
  },

  async loadAll(): Promise<AppData> {
    if (!getActiveTenantId()) await resolveActiveBusiness();
    const tenantId = getActiveTenantId();
    const selector = (t: string) => runWithAuthRetry(() => {
      const q = supabase.from(t).select('*');
      return tenantId ? q.eq('tenant_id', tenantId) : q;
    });
    const [
      users, branches, categories, suppliers, customers, products, productBarcodes, branchStocks,
      stockMovements, sales, stockTransfers, notifications, auditLogs, expenses,
      creditSales, accountBalances, capitals, stockRequests, stockAdditions,
      saleItems, requestItems, transferItems, quickSaleButtons, settings,
    ] = await Promise.all([
      selector('users'), selector('branches'), selector('categories'), selector('suppliers'),
      selector('customers'), selector('products'), selector('product_barcodes'), selector('branch_stock'), selector('stock_movements'),
      selector('sales'), selector('stock_transfers'), selector('notifications'), selector('audit_logs'),
      selector('expenses'), selector('credit_sales'), selector('account_balances'), selector('capitals'),
      selector('stock_requests'), selector('stock_additions'), selector('sale_items'),
      selector('stock_request_items'), selector('transfer_items'), selector('quick_sale_buttons'), selector('system_settings'),
    ]);
    const all = (r: { data: unknown[] | null; error: unknown }) => r.data || [];
    const ok = (r: { error: unknown }) => r.error;
    const fail = [...[users, branches, categories, suppliers, customers, products, productBarcodes, branchStocks, stockMovements, sales, stockTransfers, notifications, auditLogs, expenses, creditSales, accountBalances, capitals, stockRequests, stockAdditions, saleItems, requestItems, transferItems, quickSaleButtons, settings].filter(ok)];
    if (fail.length) throw new Error('Failed to load some data from the cloud');

    const by = <T extends { [k: string]: any }>(list: T[], key: string) => {
      const map: Record<string, any[]> = {};
      list.forEach((i) => { const k = String(i[key]); (map[k] = map[k] || []).push(i); });
      return map;
    };
    const saleMap = by(saleItems.data as any[], 'sale_id');
    const requestMap = by(requestItems.data as any[], 'request_id');
    const transferMap = by(transferItems.data as any[], 'transfer_id');

    const settingsRow = (settings.data || [])[0];

    let mappedProducts = all(products).map(productFromDb);
    // If this role may view costs, merge product_costs (kept in sync by both web and mobile saves).
    costAccess = false;
    try {
      const { data: cd, error: costErr } = await rpcCall('get_cost_data', tenantId ? { p_business: tenantId } : {});
      const costData = costErr ? null : (cd as any);
      costAccess = !!costData?.allowed;
      if (costAccess && Array.isArray(costData.costs) && costData.costs.length) {
        const globalCost: Record<string, number> = {};
        costData.costs.forEach((c: any) => { if (!c.branchId && !c.branch_id) globalCost[String(c.productId ?? c.product_id)] = Number(c.buyingPrice ?? c.buying_price ?? 0); });
        mappedProducts = mappedProducts.map((p) => (globalCost[p.id] !== undefined ? { ...p, buyingPrice: globalCost[p.id] } : p));
      }
    } catch { /* costs not visible to this role */ }

    return {
      users: all(users).map(userFromDb),
      branches: all(branches).map(branchFromDb),
      categories: all(categories).map(categoryFromDb),
      suppliers: all(suppliers).map(supplierFromDb),
      customers: all(customers).map(customerFromDb),
      products: mappedProducts,
      productBarcodes: all(productBarcodes).map((x: any) => ({
        id: s(x.id), productId: s(x.product_id), barcode: s(x.barcode),
        unitId: x.unit_id ? s(x.unit_id) : undefined,
        unitLabel: x.unit_label ? s(x.unit_label) : undefined,
        isPrimary: !!x.is_primary,
      })),
      branchStocks: all(branchStocks).map(stockFromDb),
      stockMovements: all(stockMovements).map(movementFromDb),
      sales: (all(sales) as any[]).map((r) => saleFromDb(r, saleMap[r.id] || [])),
      stockTransfers: (all(stockTransfers) as any[]).map((r) => transferFromDb(r, transferMap[r.id] || [])),
      notifications: all(notifications).map(notificationFromDb),
      auditLogs: all(auditLogs).map(auditFromDb),
      expenses: all(expenses).map(expenseFromDb),
      creditSales: all(creditSales).map(creditFromDb),
      accountBalances: all(accountBalances).map(balanceFromDb),
      capitals: all(capitals).map(capitalFromDb),
      stockRequests: (all(stockRequests) as any[]).map((r) => requestFromDb(r, requestMap[r.id] || [])),
      stockAdditions: all(stockAdditions).map((a: any) => ({
        id: s(a.id), requestId: s(a.request_id), branchId: s(a.branch_id), addedBy: s(a.added_by || ''), items: a.items || [], totalCost: n(a.total_cost), addedAt: a.added_at,
      })),
      quickSaleButtons: all(quickSaleButtons).map(quickButtonFromDb),
      settings: settingsRow ? settingsFromDb(settingsRow) : emptySettings(),
    };
  },

  async saveUser(u: User, password?: string) {
    const { data: existing } = await runWithAuthRetry(() => supabase.from('users').select('id').eq('id', u.id).maybeSingle());
    if (!existing) {
      // New employee: login + profile + membership are created together on the server.
      const tenantId = getActiveTenantId();
      if (!tenantId) throw new Error('No active business');
      if (!password) throw new Error('A password is required for a new user');
      const { error } = await rpcCall('create_employee', {
        p_business: tenantId, p_login: u.username, p_password: password, p_first: u.firstName, p_last: u.lastName,
        p_role: u.role === 'admin' ? 'admin' : 'cashier', p_branch_ids: u.branchId ? [u.branchId] : [], p_permissions: [],
      });
      if (error) throw dbError(error, 'Could not save user');
      return;
    }
    const userRow = {
      email: u.email || '', first_name: u.firstName, last_name: u.lastName, role: u.role,
      branch_id: u.branchId || null, is_active: u.isActive, last_login: u.lastLogin || null, avatar: u.avatar || null,
    };
    const { error } = await runWithAuthRetry(() => supabase.from('users').update(userRow as any).eq('id', u.id));
    if (error) throw dbError(error, 'Could not save user');
    if (password) {
      const { error: pwErr } = await rpcCall('set_user_password', { p_user_id: u.id, p_new_password: password });
      if (pwErr) throw pwErr;
    }
  },
  saveBranch: (b: Branch) => upsert('branches', branchToDb(b)),
  saveCategory: (c: Category) => upsert('categories', categoryToDb(c)),
  saveSupplier: (x: Supplier) => upsert('suppliers', supplierToDb(x)),
  saveCustomer: (x: Customer) => upsert('customers', customerToDb(x)),
  /**
   * Saves the product row on the server. Throws only if the product row itself was not saved.
   * Returns a warning string (never throws) if the product row was saved but the buying cost failed.
   */
  saveProduct: async (x: Product): Promise<string | null> => {
    await upsert('products', productToDb(x));
    // Save cost into permission-controlled product_costs (same as web saveProductCost).
    // Only roles with costs.view can read/write product_costs; others never touch it.
    if (costAccess) {
      const tid = getActiveTenantId();
      if (tid) {
        const costRow = {
          tenant_id: tid, product_id: x.id, branch_id: '', buying_price: Number(x.buyingPrice || 0), updated_at: new Date().toISOString(),
        } as never;
        const { error } = await runWithAuthRetry(() => supabase.from('product_costs').upsert(costRow));
        if (error) {
          return `Product was saved, but buying price could not be saved: ${normalizeMessage(error)} Tap Save again to retry (updates the same product without creating a duplicate).`;
        }
      }
    }
    return null;
  },
  saveStock: (x: BranchStock) => upsert('branch_stock', stockToDb(x)),
  saveMovement: (x: StockMovement) => upsert('stock_movements', movementToDb(x)),
  saveNotification: (x: Notification) => upsert('notifications', notificationToDb(x)),
  saveAudit: (x: AuditLog) => upsert('audit_logs', auditToDb(x)),
  saveSettings: async (x: Settings) => {
    try { await upsert('system_settings', settingsToDb(x)); }
    catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/duplicate key|unique constraint|23505|already saved|already exists/i.test(msg)) {
        // Existing tenant settings row uses a different id; load it and retry once.
        const tid = getActiveTenantId();
        let q = supabase.from('system_settings').select('id').limit(1);
        if (tid) q = q.eq('tenant_id', tid);
        const { data } = await q.maybeSingle();
        if (data?.id) settingsRowId = String(data.id);
        await upsert('system_settings', settingsToDb(x));
        return;
      }
      throw e;
    }
  },
  saveExpense: (x: Expense) => upsert('expenses', expenseToDb(x)),
  deleteExpense: (id: string) => del('expenses', 'id', id),
  deleteNotification: (id: string) => del('notifications', 'id', id),
  saveCredit: (x: CreditSale) => upsert('credit_sales', creditToDb(x)),
  saveCapital: (x: Capital) => upsert('capitals', capitalToDb(x)),
  saveAddition: (x: StockAddition) => upsert('stock_additions', additionToDb(x)),
  saveAccountBalance: (x: AccountBalance) => upsert('account_balances', balanceToDb(x)),

  /** Creates a sale atomically on the server (same RPC as the web POS). */
  async createSale(input: {
    branchId: string; customerId?: string; clientRef: string;
    items: { productId: string; unitId?: string; qty: number; discount?: number; unitPrice?: number }[];
    payments: { method: string; amount: number; reference?: string }[];
  }): Promise<any> {
    const tenantId = getActiveTenantId();
    if (!tenantId) throw new Error('No active business');
    const { data, error } = await rpcCall('create_sale', { p: {
      tenant_id: tenantId, branch_id: input.branchId, client_ref: input.clientRef,
      customer_id: input.customerId || null,
      items: input.items.map((i) => ({
        product_id: i.productId,
        unit_id: i.unitId || null,
        qty: i.qty,
        discount: i.discount || 0,
        ...(i.unitPrice != null ? { unit_price: i.unitPrice } : {}),
      })),
      payments: input.payments.filter((x) => x.amount > 0).map((x) => ({ method: x.method, amount: x.amount, reference: x.reference || null })),
    } });
    if (error) throw dbError(error, 'Could not complete sale');
    return data;
  },
  async returnSale(saleId: string, reason: string, items?: { saleItemId: string; qty: number }[]) {
    const tenantId = getActiveTenantId();
    if (!tenantId) throw new Error('No active business');
    const { error } = await rpcCall('return_sale', { p: {
      tenant_id: tenantId, sale_id: saleId, reason,
      client_ref: `ret-${saleId}-${Date.now()}`,
      items: items ? items.map((i) => ({ sale_item_id: i.saleItemId, qty: i.qty })) : null,
    } });
    if (error) throw dbError(error, 'Could not process return');
  },

  /** Server-side atomic stock receipt (same RPC as web Add Stock). */
  async receiveStock(input: { branchId: string; items: { productId: string; qty: number; unitCost?: number }[]; reference?: string }) {
    const tenantId = getActiveTenantId();
    if (!tenantId) throw new Error('No active business');
    const { error } = await rpcCall('receive_stock', { p: {
      tenant_id: tenantId, branch_id: input.branchId, reference: input.reference || 'Mobile stock addition',
      client_ref: `rcv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      items: input.items.map((i) => ({ product_id: i.productId, qty: i.qty, ...(i.unitCost != null ? { unit_cost: i.unitCost } : {}) })),
    } });
    if (error) throw dbError(error, 'Could not add stock');
  },

  /** Server-side atomic stock adjustment (same RPC as web Stock Management). */
  async adjustStockRPC(input: { branchId: string; productId: string; mode: 'set' | 'add' | 'reduce' | 'wastage' | 'opening'; qty: number; reason: string }) {
    const tenantId = getActiveTenantId();
    if (!tenantId) throw new Error('No active business');
    const { error } = await rpcCall('adjust_stock', { p: {
      tenant_id: tenantId, branch_id: input.branchId, product_id: input.productId,
      mode: input.mode, qty: input.qty, reason: input.reason,
      client_ref: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    } });
    if (error) throw dbError(error, 'Could not adjust stock');
  },

  /** Server-side atomic transfer completion (updates both branches + ledger). */
  async completeTransferRPC(input: { transferId: string; received: Record<string, number> }) {
    const tenantId = getActiveTenantId();
    if (!tenantId) throw new Error('No active business');
    const { error } = await rpcCall('complete_transfer', { p: {
      tenant_id: tenantId, transfer_id: input.transferId, received: input.received,
      client_ref: `tr-${input.transferId}-${Date.now()}`,
    } });
    if (error) throw dbError(error, 'Could not complete transfer');
  },

  async mySubscription(): Promise<any> {
    const tenantId = getActiveTenantId();
    if (!tenantId) return null;
    const { data, error } = await rpcCall('my_subscription', { p_business: tenantId });
    if (error) throw dbError(error, 'Could not load subscription');
    return data;
  },
  async submitSubscriptionPayment(input: { planId: string; months: number; method: string; reference: string; amount?: number }) {
    const tenantId = getActiveTenantId();
    if (!tenantId) throw new Error('No active business');
    const { data, error } = await rpcCall('submit_subscription_payment', {
      p: {
        business_id: tenantId, plan_id: input.planId, months: input.months,
        method: input.method, reference: input.reference, amount: input.amount ?? null,
        client_ref: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    });
    if (error) throw dbError(error, 'Could not submit payment');
    return data;
  },
  async saveQuickSaleButton(b: QuickSaleButton) {
    await upsert('quick_sale_buttons', {
      id: b.id, label: b.label, items: b.items, color: b.color,
      branch_scope: b.branchScope, is_active: b.isActive, created_by: b.createdBy, created_at: b.createdAt,
    });
  },
  async deleteQuickSaleButton(id: string) {
    await del('quick_sale_buttons', 'id', id);
  },
  async saveProductBarcode(input: { id?: string; productId: string; barcode: string; unitId?: string; unitLabel?: string; isPrimary?: boolean }) {
    const tid = getActiveTenantId();
    if (!tid) throw new Error('No active business');
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const row: Record<string, unknown> = {
      tenant_id: tid,
      product_id: input.productId,
      barcode: normalizeBarcode(input.barcode) || input.barcode.trim(),
      unit_id: input.unitId || null,
      unit_label: input.unitLabel || null,
      is_primary: !!input.isPrimary,
      symbology: 'code128',
    };
    // Only pass id on updates of existing rows; new rows use the database default gen_random_uuid()
    // (previously uid('pb') produced non-UUID strings like "pb123..." causing 22P02 failures).
    if (input.id && uuidRe.test(input.id)) row.id = input.id;
    const { error } = await runWithAuthRetry(() => supabase.from('product_barcodes').upsert(row as never));
    if (error) throw dbError(error, 'Could not save barcode');
  },
  async deleteProductBarcode(id: string) {
    await del('product_barcodes', 'id', id);
  },

  async saveSale(x: Sale) {
    await del('sale_items', 'sale_id', x.id);
    await Promise.all([
      upsert('sales', saleToDb(x)),
      ...x.items.map((i) => upsert('sale_items', saleItemToDb(x.id, i))),
    ]);
  },

  async saveTransfer(x: StockTransfer) {
    await Promise.all([
      upsert('stock_transfers', transferToDb(x)),
      del('transfer_items', 'transfer_id', x.id),
      ...x.items.map((i) => upsert('transfer_items', transferItemToDb(x.id, i))),
    ]);
  },

  async saveRequest(x: StockRequest) {
    await Promise.all([
      upsert('stock_requests', requestToDb(x)),
      del('stock_request_items', 'request_id', x.id),
      ...x.items.map((i) => upsert('stock_request_items', requestItemToDb(x.id, i))),
    ]);
  },

  async uploadImage(uri: string, name: string, key: string, mimeType?: string, previousUrl?: string | null): Promise<string> {
    const category = key === 'logo' ? 'logos' : 'products';
    return uploadCloudinaryImage(uri, name, key, category, previousUrl);
  },
};

export function emptySettings(): Settings {
  return {
    businessName: 'Metro Care POS', businessAddress: '', businessPhone: '', businessEmail: '',
    logoUrl: '', taxRate: 18, currency: 'UGX', lowStockThreshold: 20,
    receiptFooter: 'Thank you for shopping with us! Visit again.',
  };
}

export const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
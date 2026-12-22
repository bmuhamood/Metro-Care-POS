// ============================================
// Multi-Branch POS & Inventory System Types
// ============================================

// User and Authentication Types
export type UserRole = 'admin' | 'cashier';

export interface User {
  id: string;
  username: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  branchId: string | null; // null for admin
  isActive: boolean;
  /** Fine-grained CRUD rights (admin implicitly has all). */
  permissions?: string[];
  createdAt: string;
  lastLogin?: string;
  avatar?: string;
  /** Used for password recovery. Only mirrored on new/edited forms (never loaded from DB). */
  securityQuestion?: string;
  securityAnswer?: string;
}

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  login: (username: string, password: string) => boolean;
  logout: () => void;
}

// Branch Types
export interface Branch {
  id: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  manager: string;
  isActive: boolean;
  createdAt: string;
}

// Product Category Types
export interface Category {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
}

// Supplier Types
export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  isActive: boolean;
  createdAt: string;
}

// Customer Types
export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  creditBalance: number;
  totalPurchases: number;
  createdAt: string;
  isActive: boolean;
}

// Product Types
export interface ProductPurchaseUnit {
  id: string;
  label: string;          // e.g. 100 KG bag
  factorToBase: number;   // e.g. 100
}

export interface ProductSellingUnit {
  id: string;
  label: string;          // e.g. Quarter KG
  factorToBase: number;   // e.g. 0.25 (base units)
  price?: number;         // optional explicit price for this unit
  isDefault?: boolean;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  categoryId: string;
  supplierId: string;
  description: string;
  buyingPrice: number;
  sellingPrice: number;
  vatPercent: number;
  minimumStock: number;
  expiryDate?: string;
  imageUrl?: string;
  isActive: boolean;
  createdAt: string;
  baseUnit?: string; // kg, g, l, ml, piece, etc.
  sellingUnits?: ProductSellingUnit[];
  purchaseUnits?: ProductPurchaseUnit[];
}

/** Extra/package barcode mapped to one selling unit of a product (e.g. bottle vs carton). */
export interface ProductBarcode {
  id: string;
  tenantId: string;
  productId: string;
  barcode: string;
  symbology: string;
  unitId?: string;
  unitLabel?: string;
  isPrimary: boolean;
  createdAt: string;
}

// Branch Stock Types
export interface BranchStock {
  id: string;
  productId: string;
  branchId: string;
  quantity: number;
  lastUpdated: string;
  sellingPrice?: number;
  buyingPrice?: number;
}

// Stock Movement Types
export type StockMovementType = 
  | 'sale' 
  | 'return' 
  | 'adjustment' 
  | 'transfer_in' 
  | 'transfer_out' 
  | 'manual_add' 
  | 'manual_reduce' 
  | 'initial';

export interface StockMovement {
  id: string;
  productId: string;
  branchId: string;
  movementType: StockMovementType;
  quantity: number;
  previousStock: number;
  newStock: number;
  reason: string;
  userId: string;
  referenceId?: string; // Sale ID, Transfer ID, etc.
  createdAt: string;
}

// Stock Transfer Types
export type TransferStatus = 'pending' | 'completed' | 'cancelled';

export interface StockTransfer {
  id: string;
  fromBranchId: string;
  toBranchId: string;
  items: TransferItem[];
  status: TransferStatus;
  notes: string;
  createdBy: string;
  createdAt: string;
  completedAt?: string;
}

export interface TransferItem {
  productId: string;
  quantity: number;
  receivedQuantity?: number;
}

// Sale Types
export type PaymentMethod = 'cash' | 'mtn_momo' | 'airtel_money' | 'mobile_money' | 'bank' | 'card' | 'credit' | 'split';

export interface SaleItem {
  id: string;
  productId: string;
  quantity: number;        // quantity in the selected selling unit
  unitPrice: number;       // price per selected selling unit
  discount: number;
  vatAmount: number;
  total: number;
  unitLabel?: string;      // e.g. Quarter KG, Piece
  baseQuantity?: number;   // quantity converted to the product's base unit (what stock is deducted in)
  baseUnit?: string;       // e.g. kg, piece
  conversionFactor?: number; // selected unit -> base unit
  returnedQty?: number;    // how much of `quantity` has already been returned
}

export interface Sale {
  id: string;
  invoiceNumber: string;
  branchId: string;
  customerId?: string;
  userId: string;
  items: SaleItem[];
  subtotal: number;
  totalDiscount: number;
  totalVat: number;
  totalAmount: number;
  amountPaid: number;
  balance: number;
  paymentMethod: PaymentMethod;
  profit: number;
  createdAt: string;
  isReturned: boolean;
  returnId?: string;
}

// Return Types
export interface SaleReturn {
  id: string;
  saleId: string;
  branchId: string;
  items: ReturnItem[];
  reason: string;
  totalRefund: number;
  processedBy: string;
  createdAt: string;
}

export interface ReturnItem {
  saleItemId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  refundAmount: number;
}

// Notification Types
export type NotificationType = 
  | 'low_stock' 
  | 'out_of_stock' 
  | 'large_sale' 
  | 'transfer_completed' 
  | 'daily_report' 
  | 'system';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  branchId?: string;
  isRead: boolean;
  createdAt: string;
}

// Audit Log Types
export type AuditAction = 
  | 'login' 
  | 'logout' 
  | 'failed_login' 
  | 'sale_created' 
  | 'sale_returned' 
  | 'sale_deleted' 
  | 'stock_added' 
  | 'stock_reduced' 
  | 'stock_adjusted' 
  | 'cash_adjusted'
  | 'stock_transferred' 
  | 'product_created' 
  | 'product_updated' 
  | 'product_deactivated' 
  | 'user_created' 
  | 'user_updated' 
  | 'user_deactivated' 
  | 'report_generated' 
  | 'backup_triggered' 
  | 'settings_updated';

export interface AuditLog {
  id: string;
  action: AuditAction;
  module: string;
  description: string;
  userId: string;
  branchId?: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

// Dashboard Types
export interface DashboardStats {
  todaySales: number;
  todayProfit: number;
  totalProducts: number;
  totalCustomers: number;
  totalStockValue: number;
  lowStockCount: number;
  outOfStockCount: number;
  pendingTransfers: number;
  todayTransactions: number;
}

export interface SalesChartData {
  date: string;
  sales: number;
  profit: number;
}

export interface BranchComparison {
  branch: string;
  sales: number;
  profit: number;
  transactions: number;
}

// Report Types
export type ReportType = 
  | 'daily_sales' 
  | 'weekly_sales' 
  | 'monthly_sales' 
  | 'stock_report' 
  | 'profit_report' 
  | 'product_report' 
  | 'customer_report';

export interface ReportFilter {
  startDate: string;
  endDate: string;
  branchId?: string;
  categoryId?: string;
}

// Settings Types
export interface SystemSettings {
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  businessEmail: string;
  logoUrl: string;
  taxRate: number;
  currency: string;
  lowStockThreshold: number;
  receiptFooter: string;
  invoicePrefix?: string;
  allowNegativeStock?: boolean;
  receiptFormat?: '58mm' | '80mm' | 'a4';
  taxId?: string;
  timezone?: string;
  country?: string;
}

// Expense Types
export interface Expense {
  id: string;
  branchId: string;
  category: string;
  description: string;
  amount: number;
  date: string;
  recordedBy: string;
  createdAt: string;
}

// Credit Sale Types
export interface CreditSale {
  id: string;
  saleId: string;
  customerId: string;
  branchId: string;
  totalAmount: number;
  amountPaid: number;
  balance: number;
  dueDate?: string;
  status: 'pending' | 'partial' | 'paid';
  createdAt: string;
  updatedAt: string;
}

// Account Balance Types
export interface AccountBalance {
  id: string;
  branchId: string;
  openingBalance: number;
  totalSales: number;
  totalExpenses: number;
  totalReceived: number;
  currentBalance: number;
  lastUpdated: string;
}

// Capital Types
export interface Capital {
  id: string;
  branchId: string;
  initialCapital: number;
  additionalCapital: number;
  totalCapital: number;
  stockValue: number;
  cashInHand: number;
  lastUpdated: string;
}

// Stock Request Types (for HQ approval)
export type StockRequestStatus = 'pending' | 'approved' | 'rejected' | 'completed';

export interface StockRequestItem {
  productId: string;
  requestedQuantity: number;
  approvedQuantity?: number;
  unitCost: number;
  totalCost: number;
}

export interface StockRequest {
  id: string;
  requestNumber: string;
  branchId: string;
  requestedBy: string;
  items: StockRequestItem[];
  totalCost: number;
  status: StockRequestStatus;
  notes: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

// Stock Addition Log (when stock is actually added)
export interface StockAddition {
  id: string;
  requestId: string;
  branchId: string;
  addedBy: string;
  items: {
    productId: string;
    quantity: number;
    unitCost: number;
  }[];
  totalCost: number;
  addedAt: string;
}

// ============================================
// CASH CREDITS
// Money taken OUT of the till (staff advance, owner drawing,
// loan, petty cash). Different from Credit Sales — no goods
// leave the shop, only cash. Directly reduces Cash at Hand
// until it is repaid.
// ============================================
export type CashCreditType =
  | 'staff_advance'
  | 'owner_drawing'
  | 'loan'
  | 'petty_cash'
  | 'other';

export type CashCreditStatus = 'outstanding' | 'partial' | 'settled';

export interface CashCreditRepayment {
  id: string;
  amount: number;
  date: string;
  note: string;
  recordedBy: string;
}

export interface CashCredit {
  id: string;
  reference: string;
  branchId: string;
  recipientName: string;
  /** Set when the recipient is a system user (staff) */
  recipientUserId?: string;
  type: CashCreditType;
  reason: string;
  amount: number;
  amountRepaid: number;
  balance: number;
  status: CashCreditStatus;
  date: string;
  dueDate?: string;
  repayments: CashCreditRepayment[];
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================
// QUICK SALE BUTTONS
// Preset one-tap sale buttons created by HQ.
// Tapping one instantly creates a cash sale,
// deducts branch stock, and writes to sales history.
// ============================================
export interface QuickSaleItem {
  productId: string;
  quantity: number;
}

export type QuickButtonColor = 'emerald' | 'blue' | 'orange' | 'purple' | 'red' | 'cyan';

export interface QuickSaleButton {
  id: string;
  label: string;
  items: QuickSaleItem[];
  color: QuickButtonColor;
  branchScope: string; // 'all' or a branch id
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

import { create } from 'zustand';
import {
  User,
  Branch,
  Category,
  Supplier,
  Customer,
  Product,
  BranchStock,
  StockMovement,
  Sale,
  StockTransfer,
  Notification,
  AuditLog,
  SystemSettings,
  Expense,
  CreditSale,
  AccountBalance,
  Capital,
  StockRequest,
  StockAddition,
  QuickSaleButton,
  CashCredit,
  CashCreditRepayment,
} from '../types';
import { api, clearApiTokens } from '../services/api';
import { reportError, notifySuccess } from '../utils/errorBus';

const DEFAULT_SETTINGS: SystemSettings = {
  businessName: 'Metro Care POS',
  businessAddress: '',
  businessPhone: '',
  businessEmail: '',
  logoUrl: '',
  taxRate: 0,
  currency: 'UGX',
  lowStockThreshold: 10,
  receiptFooter: '',
};


const AUTH_STORAGE_KEY = 'mcpos-auth';

// A session marker is the ONLY thing kept in browser storage. No user data,
// branch or otherwise, is stored here - the authoritative record is always
// re-read from the database on every boot/login/sync.
function loadStoredAuth(): { userId: string | null; isAuthenticated: boolean } {
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(AUTH_STORAGE_KEY) : null;
    if (!raw) return { userId: null, isAuthenticated: false };
    const parsed = JSON.parse(raw);
    return {
      userId: parsed && (parsed.userId || parsed.currentUser?.id) || null,
      isAuthenticated: !!(parsed && parsed.isAuthenticated),
    };
  } catch {
    return { userId: null, isAuthenticated: false };
  }
}

function persistSession(userId: string | null, isAuthenticated: boolean) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (!isAuthenticated || !userId) {
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ userId, isAuthenticated: true }));
    }
  } catch {
    // Non-fatal; session simply won't survive a refresh.
  }
}

const storedAuth = loadStoredAuth();

interface POSState {
  // Auth
  currentUser: User | null;
  isAuthenticated: boolean;
  /** True while Supabase data is being fetched after a restored session/reload. */
  isBootSyncing: boolean;
  login: (username: string, password: string) => Promise<boolean>;
  logout: () => void;
  /** Reloads every entity from Supabase into the store. */
  refreshData: () => Promise<void>;
  /** Full strict reload used by live auto-sync; throws (keeps last good data) on any failure. */
  syncNow: () => Promise<void>;

  // Data
  users: User[];
  branches: Branch[];
  categories: Category[];
  suppliers: Supplier[];
  customers: Customer[];
  products: Product[];
  branchStocks: BranchStock[];
  stockMovements: StockMovement[];
  sales: Sale[];
  stockTransfers: StockTransfer[];
  notifications: Notification[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
  expenses: Expense[];
  creditSales: CreditSale[];
  accountBalances: AccountBalance[];
  capitals: Capital[];
  stockRequests: StockRequest[];
  stockAdditions: StockAddition[];
  quickSaleButtons: QuickSaleButton[];
  cashCredits: CashCredit[];

  // User Management
  addUser: (user: User) => void;
  updateUser: (id: string, updates: Partial<User>) => void;
  deactivateUser: (id: string) => void;

  // Branch Management
  addBranch: (branch: Branch) => void;
  updateBranch: (id: string, updates: Partial<Branch>) => void;
  deactivateBranch: (id: string) => void;
  activateBranch: (id: string) => void;
  deleteBranch: (id: string) => void;

  // Category Management
  addCategory: (category: Category) => void;
  updateCategory: (id: string, updates: Partial<Category>) => void;
  activateCategory: (id: string) => void;
  deactivateCategory: (id: string) => void;
  deleteCategory: (id: string) => void;

  // Supplier Management
  addSupplier: (supplier: Supplier) => void;
  updateSupplier: (id: string, updates: Partial<Supplier>) => void;
  activateSupplier: (id: string) => void;
  deactivateSupplier: (id: string) => void;
  deleteSupplier: (id: string) => void;

  // Customer Management
  addCustomer: (customer: Customer) => void;
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  activateCustomer: (id: string) => void;
  deactivateCustomer: (id: string) => void;
  deleteCustomer: (id: string) => void;

  // Product Management
  addProduct: (product: Product, initialStock?: { branchId: string; quantity: number }) => Promise<void>;
  updateProduct: (id: string, updates: Partial<Product>) => Promise<void>;
  deactivateProduct: (id: string) => Promise<void>;
  activateProduct: (id: string) => Promise<void>;
  deleteProduct: (id: string) => void;

  // Stock Management
  updateBranchStock: (productId: string, branchId: string, quantity: number, type: StockMovement['movementType'], reason: string) => Promise<void>;
  /** Reloads only the given tables (live sync / after an operation). */
  refresh: (tables: string[]) => Promise<void>;
  saveBranchPrices: (productId: string, prices: Record<string, { sellingPrice?: number; buyingPrice?: number }>) => Promise<void>;

  // Transfer Management
  createTransfer: (transfer: StockTransfer) => void;
  completeTransfer: (id: string, receivedQuantities: Record<string, number>) => Promise<void>;
  cancelTransfer: (id: string) => void;

  // Sale Management
  /** Server-priced, atomic and idempotent. Resolves with the saved sale (invoice number, totals, change). Rejects with a readable message. */
  createSale: (input: Parameters<typeof api.createSale>[0]) => Promise<Sale & { change: number }>;
  /** Voids a sale: every unreturned line is returned to stock and the sale stays in history as returned. */
  deleteSale: (saleId: string) => Promise<void>;
  returnSale: (saleId: string, reason: string, items: { saleItemId: string; quantity: number }[]) => Promise<void>;

  // Notification Management
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  addNotification: (notification: Notification) => void;

  // Audit Log
  addAuditLog: (log: AuditLog) => void;

  // Settings
  updateSettings: (settings: Partial<SystemSettings>) => Promise<boolean>;

  // Expense Management
  addExpense: (expense: Expense) => void;
  updateExpense: (id: string, updates: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;

  // Credit Sale Management
  addCreditSale: (creditSale: CreditSale) => void;
  updateCreditSalePayment: (id: string, amountPaid: number) => void;

  // Account Balance Management
  updateAccountBalance: (branchId: string, updates: Partial<AccountBalance>) => void;

  // Capital Management
  updateCapital: (branchId: string, updates: Partial<Capital>) => void;

  // Stock Request Management
  createStockRequest: (request: StockRequest) => void;
  approveStockRequest: (id: string, approvedBy: string) => void;
  rejectStockRequest: (id: string, rejectedBy: string, reason: string) => void;
  completeStockRequest: (id: string, additions: StockAddition) => void;
  addStockAddition: (addition: StockAddition) => void;
  deleteStockRequest: (id: string) => void;

  // Cash Credits (cash out of the till)
  addCashCredit: (credit: CashCredit) => void;
  updateCashCredit: (id: string, updates: Partial<CashCredit>) => void;
  deleteCashCredit: (id: string) => void;
  repayCashCredit: (id: string, repayment: CashCreditRepayment) => void;
  /** Net cash removed from the till for a branch (outstanding balances) */
  getCashCreditOutstanding: (branchId?: string) => number;

  // Quick Sale Buttons
  addQuickSaleButton: (button: QuickSaleButton) => void;
  updateQuickSaleButton: (id: string, updates: Partial<QuickSaleButton>) => void;
  deleteQuickSaleButton: (id: string) => void;
  /**
   * Executes a quick sale button in the background:
   * validates stock, creates the sale (which deducts stock and writes to
   * sales history), logs the audit trail, and returns the result.
   */
  executeQuickSale: (button: QuickSaleButton, branchId: string, userId: string) => Promise<{ ok: boolean; message: string; sale?: Sale }>;

  // Helpers
  getBranchStock: (productId: string, branchId: string) => BranchStock | undefined;
  getBranchStocks: (branchId: string) => BranchStock[];
  getProductById: (id: string) => Product | undefined;
  getBranchById: (id: string) => Branch | undefined;
  getUserById: (id: string) => User | undefined;
  getCategoryById: (id: string) => Category | undefined;
  getSupplierById: (id: string) => Supplier | undefined;
  getCustomerById: (id: string) => Customer | undefined;
  getUnreadNotificationCount: () => number;
}

export const useStore = create<POSState>()((set, get) => ({
  // Initial Auth State (currentUser is intentionally null: identity is only
  // ever established from DB rows once the boot sync resolves).
  currentUser: null,
  isAuthenticated: storedAuth.isAuthenticated,
  isBootSyncing: storedAuth.isAuthenticated,

  // Initial Data
  users: [],
  branches: [],
  categories: [],
  suppliers: [],
  customers: [],
  products: [],
  branchStocks: [],
  stockMovements: [],
  sales: [],
  stockTransfers: [],
  notifications: [],
  auditLogs: [],
  settings: DEFAULT_SETTINGS,
  expenses: [],
  creditSales: [],
  accountBalances: [],
  capitals: [],
  stockRequests: [],
  stockAdditions: [],
  quickSaleButtons: [],
  cashCredits: [],

  // Auth Actions
  login: async (username: string, password: string) => {
    const user = await api.login(username, password);
    persistSession(user.id, true);
    set({ currentUser: user, isAuthenticated: true, isBootSyncing: true });
    void get().refreshData().catch(() => {
      // Sync failures are reported by refreshData itself; login still succeeds.
    });

    get().addAuditLog({
      id: `log-${Date.now()}`,
      action: 'login',
      module: 'auth',
      description: `${user.firstName} ${user.lastName} logged in via backend`,
      userId: user.id,
      branchId: user.branchId || undefined,
      createdAt: new Date().toISOString(),
    });
    return true;
  },

  refreshData: async () => {
    try {
      const loaded = await api.loadAll();
      set({ ...(loaded as Record<string, unknown>), isBootSyncing: false });
      // If this is a restored session, resolve identity from the fresh DB rows
      // (a session marker is all storage carries - never a user snapshot).
      const session = loadStoredAuth();
      if (session.isAuthenticated && session.userId && !get().currentUser) {
        const fresh = (loaded as { users?: User[] }).users?.find((u) => u.id === session.userId);
        if (fresh && fresh.isActive) {
          set({ currentUser: fresh, isAuthenticated: true });
          persistSession(fresh.id, true);
        } else {
          // Account disappeared or is deactivated in the DB - drop the session.
          clearApiTokens();
          persistSession(null, false);
          set({ currentUser: null, isAuthenticated: false });
        }
      }
      const loadedProducts = (loaded as { products?: Product[] }).products;
      if (loadedProducts && loadedProducts.length > 0) {
        const repaired = await api.backfillProductImages(loadedProducts).catch(() => []);
        if (repaired.length > 0) set({ products: repaired });
      }
    } catch (e) {
      set({ isBootSyncing: false });
      // A restored session whose sync failed has no DB identity to render the
      // app safely, so fall back to the login screen (nothing cached to show).
      const session = loadStoredAuth();
      if (session.isAuthenticated && session.userId && !get().currentUser) {
        persistSession(null, false);
        set({ currentUser: null, isAuthenticated: false });
      }
      reportError(e, 'Refresh data');
    }
  },

  syncNow: async () => {
    const loaded = await api.loadAll(true);
    set({ ...(loaded as Record<string, unknown>), isBootSyncing: false });
  },

  logout: () => {
    const { currentUser, addAuditLog } = get();
    if (currentUser) {
      addAuditLog({
        id: `log-${Date.now()}`,
        action: 'logout',
        module: 'auth',
        description: `${currentUser.firstName} ${currentUser.lastName} logged out`,
        userId: currentUser.id,
        branchId: currentUser.branchId || undefined,
        createdAt: new Date().toISOString(),
      });
    }
    clearApiTokens();
    persistSession(null, false);
    set({ currentUser: null, isAuthenticated: false });
    // Sign out of Supabase and reload so no business data stays in memory for the next user.
    void api.signOut().finally(() => {
      if (typeof window !== 'undefined') window.location.reload();
    });
  },

  // User Management
  addUser: (user) => {
    set((state) => ({
      users: [...state.users, user],
    }));
    notifySuccess(`${user.firstName} ${user.lastName} added as ${user.role === 'admin' ? 'admin' : 'sales rep'}.`, 'Users');
    void api.saveUser(user).then(() => get().syncNow()).catch((err) => {
      reportError(err, 'Save user');
      if (get().users.some((u) => u.id === user.id)) {
        set((state) => ({ users: state.users.filter((u) => u.id !== user.id) }));
      }
    });
  },

  updateUser: (id, updates) => {
    const user = get().users.find((u) => u.id === id);
    if (!user) return;
    const updated = { ...user, ...updates };
    const revertPatch: Partial<User> = {};
    (Object.keys(updates) as (keyof User)[]).forEach((k) => {
      (revertPatch as Record<string, unknown>)[k] = (user as unknown as Record<string, unknown>)[k];
    });
    set((state) => ({
      users: state.users.map((u) => (u.id === id ? updated : u)),
      currentUser: id === state.currentUser?.id
        ? { ...state.currentUser, ...updates }
        : state.currentUser,
    }));
    notifySuccess(`${updated.firstName} ${updated.lastName}'s account updated.`, 'Users');
    void api.updateUserProfile(id, updates).catch((err) => {
      reportError(err, 'Save user');
      set((state) => ({
        users: state.users.map((u) => (u.id === id && u === updated ? user : u)),
        currentUser: id === state.currentUser?.id
          ? { ...state.currentUser, ...revertPatch }
          : state.currentUser,
      }));
    });
  },

  deactivateUser: (id) => {
    const user = get().users.find((u) => u.id === id);
    if (!user) return;
    const updated = { ...user, isActive: false };
    set((state) => ({
      users: state.users.map((u) => (u.id === id ? updated : u)),
      currentUser: id === state.currentUser?.id
        ? { ...state.currentUser, isActive: false }
        : state.currentUser,
    }));
    notifySuccess(`${user.firstName} ${user.lastName} deactivated.`, 'Users');
    void api.updateUserProfile(id, { isActive: false }).catch((err) => {
      reportError(err, 'Save user');
      set((state) => ({
        users: state.users.map((u) => (u.id === id && u === updated ? user : u)),
        currentUser: id === state.currentUser?.id
          ? { ...state.currentUser, isActive: true }
          : state.currentUser,
      }));
    });
  },

  // Branch Management
  addBranch: (branch) => {
    const now = new Date().toISOString();
    set((state) => ({
      branches: [...state.branches, branch],
    }));
    // Seed empty balance and capital rows so the new branch works everywhere.
    const balanceId = `bal-${Date.now()}`;
    const newBalance: AccountBalance = { id: balanceId, branchId: branch.id, openingBalance: 0, totalSales: 0, totalExpenses: 0, totalReceived: 0, currentBalance: 0, lastUpdated: now };
    const capitalId = `cap-${Date.now()}`;
    const newCapital: Capital = { id: capitalId, branchId: branch.id, initialCapital: 0, additionalCapital: 0, totalCapital: 0, stockValue: 0, cashInHand: 0, lastUpdated: now };
    set((state) => ({
      accountBalances: [...state.accountBalances, newBalance],
      capitals: [...state.capitals, newCapital],
    }));
    notifySuccess(`Branch "${branch.name}" created.`, 'Branches');
    void api.saveBranch(branch).catch((err) => {
      reportError(err, 'Save branch');
      if (get().branches.some((b) => b.id === branch.id)) {
        set((state) => ({ branches: state.branches.filter((b) => b.id !== branch.id) }));
      }
    });
    void api.saveAccountBalance(newBalance).catch((err) => reportError(err, 'Save balance'));
    void api.saveCapital(newCapital).catch((err) => reportError(err, 'Save capital'));
  },

  updateBranch: (id, updates) => {
    const branch = get().branches.find((b) => b.id === id);
    if (!branch) return;
    const updated = { ...branch, ...updates };
    set((state) => ({
      branches: state.branches.map((b) => (b.id === id ? updated : b)),
    }));
    notifySuccess(`Branch "${updated.name}" updated.`, 'Branches');
    void api.saveBranch(updated).catch((err) => {
      reportError(err, 'Save branch');
      set((state) => ({
        branches: state.branches.map((b) => (b.id === id && b === updated ? branch : b)),
      }));
    });
  },

  deactivateBranch: (id) => {
    const branch = get().branches.find((b) => b.id === id);
    if (!branch) return;
    const updated = { ...branch, isActive: false };
    set((state) => ({
      branches: state.branches.map((b) => (b.id === id ? updated : b)),
    }));
    notifySuccess(`Branch "${branch.name}" deactivated.`, 'Branches');
    void api.saveBranch(updated).catch((err) => {
      reportError(err, 'Save branch');
      set((state) => ({
        branches: state.branches.map((b) => (b.id === id && b === updated ? branch : b)),
      }));
    });
  },

  activateBranch: (id) => {
    const branch = get().branches.find((b) => b.id === id);
    if (!branch) return;
    const updated = { ...branch, isActive: true };
    set((state) => ({
      branches: state.branches.map((b) => (b.id === id ? updated : b)),
    }));
    notifySuccess(`Branch "${branch.name}" activated.`, 'Branches');
    void api.saveBranch(updated).catch((err) => {
      reportError(err, 'Save branch');
      set((state) => ({
        branches: state.branches.map((b) => (b.id === id && b === updated ? branch : b)),
      }));
    });
  },

  deleteBranch: (id) => {
    const branch = get().branches.find((b) => b.id === id);
    set((state) => ({
      branches: state.branches.filter((b) => b.id !== id),
    }));
    notifySuccess(`Branch "${branch?.name || ''}" deleted.`, 'Branches');
    void api.deleteBranch(id).catch((err) => {
      reportError(err, 'Delete branch');
      if (branch && !get().branches.some((b) => b.id === id)) {
        set((state) => ({ branches: [...state.branches, branch] }));
      }
    });
  },

  // Category Management
  addCategory: (category) => {
    set((state) => ({
      categories: [...state.categories, category],
    }));
    notifySuccess(`Category "${category.name}" added.`, 'Categories');
    void api.saveCategory(category).catch((err) => {
      reportError(err, 'Save category');
      if (get().categories.some((c) => c.id === category.id)) {
        set((state) => ({ categories: state.categories.filter((c) => c.id !== category.id) }));
      }
    });
  },

  updateCategory: (id, updates) => {
    const category = get().categories.find((c) => c.id === id);
    if (!category) return;
    const updated = { ...category, ...updates };
    set((state) => ({
      categories: state.categories.map((c) => (c.id === id ? updated : c)),
    }));
    notifySuccess(`Category "${updated.name}" updated.`, 'Categories');
    void api.saveCategory(updated).catch((err) => {
      reportError(err, 'Save category');
      set((state) => ({
        categories: state.categories.map((c) => (c.id === id && c === updated ? category : c)),
      }));
    });
  },

  activateCategory: (id) => {
    const category = get().categories.find((c) => c.id === id);
    if (!category) return;
    const updated = { ...category, isActive: true };
    set((state) => ({
      categories: state.categories.map((c) => (c.id === id ? updated : c)),
    }));
    notifySuccess(`Category "${updated.name}" activated.`, 'Categories');
    void api.saveCategory(updated).catch((err) => {
      reportError(err, 'Save category');
      set((state) => ({
        categories: state.categories.map((c) => (c.id === id && c === updated ? category : c)),
      }));
    });
  },

  deactivateCategory: (id) => {
    const category = get().categories.find((c) => c.id === id);
    if (!category) return;
    const updated = { ...category, isActive: false };
    set((state) => ({
      categories: state.categories.map((c) => (c.id === id ? updated : c)),
    }));
    notifySuccess(`Category "${updated.name}" deactivated. Its products are kept, but the category is hidden.`, 'Categories');
    void api.saveCategory(updated).catch((err) => {
      reportError(err, 'Save category');
      set((state) => ({
        categories: state.categories.map((c) => (c.id === id && c === updated ? category : c)),
      }));
    });
  },

  deleteCategory: (id) => {
    const category = get().categories.find((c) => c.id === id);
    if (!category) return;
    set((state) => ({ categories: state.categories.filter((c) => c.id !== id) }));
    notifySuccess(`Category "${category.name}" deleted.`, 'Categories');
    void api.deleteCategory(id).catch((err) => {
      reportError(err, 'Delete category');
      set((state) => ({
        categories: state.categories.some((c) => c.id === id)
          ? state.categories
          : [...state.categories, category],
      }));
    });
  },

  // Supplier Management
  addSupplier: (supplier) => {
    set((state) => ({
      suppliers: [...state.suppliers, supplier],
    }));
    notifySuccess(`Supplier "${supplier.name}" added.`, 'Suppliers');
    void api.saveSupplier(supplier).catch((err) => {
      reportError(err, 'Save supplier');
      if (get().suppliers.some((s) => s.id === supplier.id)) {
        set((state) => ({ suppliers: state.suppliers.filter((s) => s.id !== supplier.id) }));
      }
    });
  },

  updateSupplier: (id, updates) => {
    const supplier = get().suppliers.find((s) => s.id === id);
    if (!supplier) return;
    const updated = { ...supplier, ...updates };
    set((state) => ({
      suppliers: state.suppliers.map((s) => (s.id === id ? updated : s)),
    }));
    notifySuccess(`Supplier "${updated.name}" updated.`, 'Suppliers');
    void api.saveSupplier(updated).catch((err) => {
      reportError(err, 'Save supplier');
      set((state) => ({
        suppliers: state.suppliers.map((s) => (s.id === id && s === updated ? supplier : s)),
      }));
    });
  },

  activateSupplier: (id) => {
    const supplier = get().suppliers.find((s) => s.id === id);
    if (!supplier) return;
    const updated = { ...supplier, isActive: true };
    set((state) => ({
      suppliers: state.suppliers.map((s) => (s.id === id ? updated : s)),
    }));
    notifySuccess(`Supplier "${updated.name}" activated.`, 'Suppliers');
    void api.saveSupplier(updated).catch((err) => {
      reportError(err, 'Save supplier');
      set((state) => ({
        suppliers: state.suppliers.map((s) => (s.id === id && s === updated ? supplier : s)),
      }));
    });
  },

  deactivateSupplier: (id) => {
    const supplier = get().suppliers.find((s) => s.id === id);
    if (!supplier) return;
    const updated = { ...supplier, isActive: false };
    set((state) => ({
      suppliers: state.suppliers.map((s) => (s.id === id ? updated : s)),
    }));
    notifySuccess(`Supplier "${updated.name}" deactivated. Existing products stay linked to it.`, 'Suppliers');
    void api.saveSupplier(updated).catch((err) => {
      reportError(err, 'Save supplier');
      set((state) => ({
        suppliers: state.suppliers.map((s) => (s.id === id && s === updated ? supplier : s)),
      }));
    });
  },

  deleteSupplier: (id) => {
    const supplier = get().suppliers.find((s) => s.id === id);
    if (!supplier) return;
    set((state) => ({ suppliers: state.suppliers.filter((s) => s.id !== id) }));
    notifySuccess(`Supplier "${supplier.name}" deleted.`, 'Suppliers');
    void api.deleteSupplier(id).catch((err) => {
      reportError(err, 'Delete supplier');
      set((state) => ({
        suppliers: state.suppliers.some((s) => s.id === id)
          ? state.suppliers
          : [...state.suppliers, supplier],
      }));
    });
  },

  // Customer Management
  addCustomer: (customer) => {
    set((state) => ({
      customers: [...state.customers, customer],
    }));
    notifySuccess(`Customer "${customer.name}" added.`, 'Customers');
    void api.saveCustomer(customer).catch((err) => {
      reportError(err, 'Save customer');
      if (get().customers.some((c) => c.id === customer.id)) {
        set((state) => ({ customers: state.customers.filter((c) => c.id !== customer.id) }));
      }
    });
  },

  updateCustomer: (id, updates) => {
    const customer = get().customers.find((c) => c.id === id);
    if (!customer) return;
    const updated = { ...customer, ...updates };
    set((state) => ({
      customers: state.customers.map((c) => (c.id === id ? updated : c)),
    }));
    notifySuccess(`Customer "${updated.name}" updated.`, 'Customers');
    void api.saveCustomer(updated).catch((err) => {
      reportError(err, 'Save customer');
      set((state) => ({
        customers: state.customers.map((c) => (c.id === id && c === updated ? customer : c)),
      }));
    });
  },

  activateCustomer: (id) => {
    const customer = get().customers.find((c) => c.id === id);
    if (!customer) return;
    const updated = { ...customer, isActive: true };
    set((state) => ({
      customers: state.customers.map((c) => (c.id === id ? updated : c)),
    }));
    notifySuccess(`Customer "${updated.name}" activated.`, 'Customers');
    void api.saveCustomer(updated).catch((err) => {
      reportError(err, 'Save customer');
      set((state) => ({
        customers: state.customers.map((c) => (c.id === id && c === updated ? customer : c)),
      }));
    });
  },

  deactivateCustomer: (id) => {
    const customer = get().customers.find((c) => c.id === id);
    if (!customer) return;
    const updated = { ...customer, isActive: false };
    set((state) => ({
      customers: state.customers.map((c) => (c.id === id ? updated : c)),
    }));
    notifySuccess(`Customer "${updated.name}" deactivated. Purchase history is kept.`, 'Customers');
    void api.saveCustomer(updated).catch((err) => {
      reportError(err, 'Save customer');
      set((state) => ({
        customers: state.customers.map((c) => (c.id === id && c === updated ? customer : c)),
      }));
    });
  },

  deleteCustomer: (id) => {
    const customer = get().customers.find((c) => c.id === id);
    if (!customer) return;
    set((state) => ({ customers: state.customers.filter((c) => c.id !== id) }));
    notifySuccess(`Customer "${customer.name}" deleted.`, 'Customers');
    void api.deleteCustomer(id).catch((err) => {
      reportError(err, 'Delete customer');
      set((state) => ({
        customers: state.customers.some((c) => c.id === id)
          ? state.customers
          : [...state.customers, customer],
      }));
    });
  },

  // Product Management
  // Server-confirmed saves: local state is committed only after the server accepts the write.
  // Errors roll back and are rethrown so callers (modals) can stay open and show the reason.
  addProduct: async (product, initialStock) => {
    let costWarning: string | null = null;
    try {
      costWarning = await api.saveProduct(product);
    } catch (err) {
      // Product row itself was not saved on the server: do not show it as saved locally.
      await get().refresh(['products']).catch(() => undefined);
      reportError(err, 'Save product');
      throw err;
    }
    // Product row IS on the server from here on: always commit it to local state.
    set((state) => ({ products: [...state.products.filter((p) => p.id !== product.id), product] }));
    if (initialStock && initialStock.quantity > 0) {
      try {
        await api.adjustStock({ branchId: initialStock.branchId, productId: product.id, mode: 'opening', qty: initialStock.quantity, reason: 'Initial stock on product creation' });
        await get().refresh(['branch_stock', 'stock_movements']);
      } catch (stockErr) {
        await get().refresh(['branch_stock', 'stock_movements']).catch(() => undefined);
        const m = stockErr instanceof Error ? stockErr.message : String(stockErr);
        throw new Error(`Product was saved, but initial stock could not be added: ${m}`);
      }
    }
    if (costWarning) throw new Error(costWarning);
    notifySuccess(`Product "${product.name}" added.`, 'Products');
  },

  updateProduct: async (id, updates) => {
    const product = get().products.find((p) => p.id === id);
    if (!product) return;
    const updated = { ...product, ...updates };
    try {
      const costWarning = await api.saveProduct(updated);
      set((state) => ({
        products: state.products.map((p) => (p.id === id ? updated : p)),
      }));
      if (costWarning) throw new Error(costWarning);
      notifySuccess(`Product "${updated.name}" updated.`, 'Products');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.startsWith('Product was saved')) {
        await get().refresh(['products']).catch(() => undefined);
        reportError(err, 'Save product');
      }
      throw err;
    }
  },

  deactivateProduct: async (id) => {
    const product = get().products.find((p) => p.id === id);
    if (!product) return;
    const updated = { ...product, isActive: false };
    try {
      await api.saveProduct(updated);
      set((state) => ({
        products: state.products.map((p) => (p.id === id ? updated : p)),
      }));
      notifySuccess(`Product "${product.name}" deactivated.`, 'Products');
    } catch (err) {
      reportError(err, 'Save product');
      throw err;
    }
  },

  activateProduct: async (id) => {
    const product = get().products.find((p) => p.id === id);
    if (!product) return;
    const updated = { ...product, isActive: true };
    try {
      await api.saveProduct(updated);
      set((state) => ({
        products: state.products.map((p) => (p.id === id ? updated : p)),
      }));
      notifySuccess(`Product "${product.name}" activated.`, 'Products');
    } catch (err) {
      reportError(err, 'Save product');
      throw err;
    }
  },

  deleteProduct: (id) => {
    const product = get().products.find((p) => p.id === id);
    // Optimistic UI: hide it now. The server removes it only if it has no history,
    // otherwise it is deactivated so past sales and the stock ledger stay intact.
    set((state) => ({
      products: state.products.filter((p) => p.id !== id),
      branchStocks: state.branchStocks.filter((bs) => bs.productId !== id),
    }));
    void api.deleteProduct(id).then((outcome) => {
      if (outcome === 'deactivated') {
        notifySuccess(`"${product?.name || ''}" has sales/stock history, so it was deactivated instead of deleted. History is kept.`, 'Products');
        void get().syncNow().catch(() => undefined);
      } else {
        notifySuccess(`Product "${product?.name || ''}" deleted.`, 'Products');
      }
    }).catch((err) => {
      reportError(err, 'Delete product');
      if (product && !get().products.some((p) => p.id === id)) {
        set((state) => ({ products: [...state.products, product] }));
      }
    });
  },

  // Stock Management
  // Stock is changed ONLY by server functions (one transaction each, with a ledger row). The browser never edits balances.
  updateBranchStock: async (productId, branchId, quantity, type, reason) => {
    const mode = type === 'manual_add' ? 'add' : type === 'manual_reduce' ? 'reduce' : type === 'adjustment' ? 'set' : null;
    if (!mode) throw new Error(`Stock movement type "${type}" is created by the server only.`);
    try {
      await api.adjustStock({ branchId, productId, mode, qty: quantity, reason });
      await get().refresh(['branch_stock', 'stock_movements', 'audit_logs']);
    } catch (err) {
      reportError(err, 'Update stock');
      throw err;
    }
  },

  refresh: async (tables) => {
    const loaded = await api.loadAll(true, tables);
    set({ ...(loaded as Record<string, unknown>) });
  },

  saveBranchPrices: async (productId, prices) => {
    try {
      await api.setBranchPrices(productId, prices);
      await get().refresh(['branch_stock']);
    } catch (err) { reportError(err, 'Save branch price'); throw err; }
  },

  // Transfer Management
  createTransfer: (transfer) => {
    set((state) => ({
      stockTransfers: [...state.stockTransfers, transfer],
    }));
    notifySuccess('Stock transfer created.', 'Transfers');
    void api.saveTransfer(transfer).catch((err) => reportError(err, 'Save transfer'));
  },

  completeTransfer: async (id, receivedQuantities) => {
    try {
      await api.completeTransfer(id, receivedQuantities);
      await get().refresh(['stock_transfers', 'branch_stock', 'stock_movements', 'audit_logs']);
      notifySuccess('Transfer completed and stock updated.', 'Transfers');
    } catch (err) { reportError(err, 'Complete transfer'); }
  },

  cancelTransfer: (id) => {
    const transfer = get().stockTransfers.find((t) => t.id === id);
    set((state) => ({
      stockTransfers: state.stockTransfers.map((t) =>
        t.id === id ? { ...t, status: 'cancelled' } : t
      ),
    }));
    notifySuccess('Transfer cancelled.', 'Transfers');
    if (transfer) {
      void api.saveTransfer({ ...transfer, status: 'cancelled' }).catch((err) => reportError(err, 'Save transfer'));
    }
  },

  // Sale Management
  createSale: async (input) => {
    const sale = await api.createSale(input);
    if (!sale.duplicate) {
      set((state) => ({
        sales: state.sales.some((x) => x.id === sale.id) ? state.sales : [...state.sales, sale],
        customers: sale.customerId
          ? state.customers.map((c) => (c.id === sale.customerId ? { ...c, totalPurchases: c.totalPurchases + sale.totalAmount } : c))
          : state.customers,
      }));
    }
    // Pull the new balances/ledger from the server, then raise low-stock alerts from the REAL numbers.
    void get().refresh(['branch_stock', 'stock_movements', 'credit_sales']).then(() => {
      const { products, branchStocks, branches, addNotification } = get();
      const branchName = branches.find((b) => b.id === sale.branchId)?.name || 'this branch';
      sale.items.forEach((item) => {
        const product = products.find((p) => p.id === item.productId);
        const stock = branchStocks.find((bs) => bs.productId === item.productId && bs.branchId === sale.branchId);
        if (!stock || !product) return;
        if (stock.quantity <= 0) {
          addNotification({ id: `notif-${Date.now()}-${product.id}`, type: 'out_of_stock', title: 'Out of Stock', message: `${product.name} is out of stock at ${branchName}`, branchId: sale.branchId, isRead: false, createdAt: new Date().toISOString() });
        } else if (stock.quantity <= product.minimumStock) {
          addNotification({ id: `notif-${Date.now()}-${product.id}`, type: 'low_stock', title: 'Low Stock Alert', message: `${product.name} is running low at ${branchName} (${stock.quantity} ${product.baseUnit || 'units'} remaining)`, branchId: sale.branchId, isRead: false, createdAt: new Date().toISOString() });
        }
      });
    }).catch(() => undefined);
    return sale as Sale & { change: number };
  },

  returnSale: async (saleId, reason, returnItems) => {
    const sale = get().sales.find((s) => s.id === saleId);
    if (!sale) return;
    try {
      const lines = returnItems.map((r) => {
        const line = sale.items.find((si) => si.id === r.saleItemId);
        if (!line) throw new Error('That item is not on this sale.');
        return { saleItemId: line.id, qty: r.quantity };
      });
      await api.returnSale(saleId, reason, lines);
      await get().refresh(['sales', 'branch_stock', 'stock_movements', 'credit_sales']);
      notifySuccess(`Return for ${sale.invoiceNumber} recorded and stock restored.`, 'Sales');
    } catch (err) { reportError(err, 'Return sale'); throw err; }
  },

  deleteSale: async (saleId) => {
    const sale = get().sales.find((s) => s.id === saleId);
    if (!sale) return;
    try {
      if (!sale.isReturned) await api.returnSale(saleId, 'Sale voided');
      await get().refresh(['sales', 'branch_stock', 'stock_movements', 'credit_sales', 'audit_logs']);
      notifySuccess(`Sale ${sale.invoiceNumber} voided and stock restored.`, 'Sales');
    } catch (err) { reportError(err, 'Void sale'); throw err; }
  },

  // Notification Management
  markNotificationRead: (id) => {
    const notification = get().notifications.find((n) => n.id === id);
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.id === id ? { ...n, isRead: true } : n
      ),
    }));
    if (notification) {
      void api.saveNotification({ ...notification, isRead: true }).catch((err) => reportError(err, 'Save notification'));
    }
  },

  markAllNotificationsRead: () => {
    const notifications = get().notifications;
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
    }));
    notifications.forEach((n) => {
      if (!n.isRead) {
        void api.saveNotification({ ...n, isRead: true }).catch((err) => reportError(err, 'Save notification'));
      }
    });
  },

  addNotification: (notification) => {
    set((state) => ({
      notifications: [notification, ...state.notifications],
    }));
    void api.saveNotification(notification).catch((err) => reportError(err, 'Save notification'));
  },

  // Audit Log
  addAuditLog: (log) => {
    set((state) => ({
      auditLogs: [log, ...state.auditLogs],
    }));
    void api.saveAuditLog(log).catch((err) => reportError(err, 'Save audit log'));
  },

  // Settings
  updateSettings: async (newSettings) => {
    const previous = get().settings;
    const merged: SystemSettings = { ...previous, ...newSettings };
    set({ settings: merged });
    try {
      await api.saveSettings(merged);
      notifySuccess('Settings saved.', 'Settings');
      return true;
    } catch (err) {
      set({ settings: previous });
      reportError(err, 'Save settings');
      return false;
    }
  },

  // Expense Management
  addExpense: (expense) => {
    set((state) => ({
      expenses: [...state.expenses, expense],
    }));
    notifySuccess(`Expense of ${expense.amount.toLocaleString()} recorded.`, 'Expenses');
    void api.saveExpense(expense).catch((err) => {
      reportError(err, 'Save expense');
      if (get().expenses.some((e) => e.id === expense.id)) {
        set((state) => ({ expenses: state.expenses.filter((e) => e.id !== expense.id) }));
      }
    });
  },

  updateExpense: (id, updates) => {
    const expense = get().expenses.find((e) => e.id === id);
    if (!expense) return;
    const updated = { ...expense, ...updates };
    set((state) => ({
      expenses: state.expenses.map((e) => (e.id === id ? updated : e)),
    }));
    notifySuccess('Expense updated.', 'Expenses');
    void api.saveExpense(updated).catch((err) => {
      reportError(err, 'Save expense');
      set((state) => ({
        expenses: state.expenses.map((e) => (e.id === id && e === updated ? expense : e)),
      }));
    });
  },

  deleteExpense: (id) => {
    set((state) => ({
      expenses: state.expenses.filter((e) => e.id !== id),
    }));
    notifySuccess('Expense deleted.', 'Expenses');
    void api.deleteExpense(id).catch((err) => reportError(err, 'Delete expense'));
  },

  // Credit Sale Management
  addCreditSale: (creditSale) => {
    set((state) => {
      const newCreditSales = [...state.creditSales, creditSale];
      const newCustomers = state.customers.map((c) => {
        if (c.id === creditSale.customerId) {
          return {
            ...c,
            creditBalance: c.creditBalance + creditSale.balance,
            totalPurchases: c.totalPurchases + creditSale.totalAmount,
          };
        }
        return c;
      });
      return {
        creditSales: newCreditSales,
        customers: newCustomers,
      };
    });
    notifySuccess(`Credit sale recorded (balance ${creditSale.balance.toLocaleString()}).`, 'Credit Sales');
    void api.saveCreditSale(creditSale).catch((err) => reportError(err, 'Save credit sale'));
  },

  updateCreditSalePayment: (id, amountPaid) => {
    const creditSale = get().creditSales.find((cs) => cs.id === id);
    set((state) => {
      const cs = state.creditSales.find((c) => c.id === id);
      if (!cs) return state;

      const newAmountPaid = cs.amountPaid + amountPaid;
      const newBalance = cs.totalAmount - newAmountPaid;

      return {
        creditSales: state.creditSales.map((c) => {
          if (c.id === id) {
            return {
              ...c,
              amountPaid: newAmountPaid,
              balance: newBalance,
              status: newBalance <= 0 ? 'paid' : 'partial',
              updatedAt: new Date().toISOString(),
            };
          }
          return c;
        }),
        customers: state.customers.map((c) => {
          if (c.id === creditSale?.customerId) {
            return {
              ...c,
              creditBalance: Math.max(0, c.creditBalance - amountPaid),
            };
          }
          return c;
        }),
      };
    });
    if (creditSale) {
      const newAmountPaid = creditSale.amountPaid + amountPaid;
      const newBalance = creditSale.totalAmount - newAmountPaid;
      notifySuccess(`Payment of ${amountPaid.toLocaleString()} recorded.`, 'Credit Sales');
      void api.saveCreditSale({
        ...creditSale,
        amountPaid: newAmountPaid,
        balance: newBalance,
        status: newBalance <= 0 ? 'paid' : 'partial',
        updatedAt: new Date().toISOString(),
      }).catch((err) => reportError(err, 'Save credit sale'));
    }
  },

  // Account Balance Management
  updateAccountBalance: (branchId, updates) => {
    const balance = get().accountBalances.find((ab) => ab.branchId === branchId);
    const merged: AccountBalance = balance
      ? { ...balance, ...updates, lastUpdated: new Date().toISOString() }
      : { id: `bal-${Date.now()}`, branchId, ...updates, lastUpdated: new Date().toISOString() } as AccountBalance;
    set((state) => ({
      accountBalances: state.accountBalances.map((ab) =>
        ab.branchId === branchId ? { ...ab, ...updates, lastUpdated: new Date().toISOString() } : ab
      ),
    }));
    notifySuccess('Branch balance updated.', 'Capital & Account');
    void api.saveAccountBalance(merged).catch((err) => reportError(err, 'Save balance'));
  },

  // Capital Management
  updateCapital: (branchId, updates) => {
    const capital = get().capitals.find((c) => c.branchId === branchId);
    const merged: Capital = capital
      ? { ...capital, ...updates, lastUpdated: new Date().toISOString() }
      : { id: `cap-${Date.now()}`, branchId, ...updates, lastUpdated: new Date().toISOString() } as Capital;
    set((state) => ({
      capitals: state.capitals.map((c) =>
        c.branchId === branchId ? { ...c, ...updates, lastUpdated: new Date().toISOString() } : c
      ),
    }));
    notifySuccess('Capital & account updated.', 'Capital & Account');
    void api.saveCapital(merged).catch((err) => reportError(err, 'Save capital'));
  },

  // Stock Request Management
  createStockRequest: (request) => {
    set((state) => ({
      stockRequests: [...state.stockRequests, request],
    }));
    notifySuccess(`Stock request ${request.requestNumber} submitted.`, 'Stock Requests');
    void api.saveStockRequest(request).catch((err) => reportError(err, 'Save stock request'));
  },

  approveStockRequest: (id, approvedBy) => {
    const request = get().stockRequests.find((sr) => sr.id === id);
    set((state) => ({
      stockRequests: state.stockRequests.map((sr) =>
        sr.id === id
          ? { ...sr, status: 'approved', approvedBy, approvedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
          : sr
      ),
    }));
    notifySuccess('Stock request approved.', 'Stock Requests');
    if (request) {
      void api.saveStockRequest({
        ...request,
        status: 'approved',
        approvedBy,
        approvedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }).catch((err) => reportError(err, 'Save stock request'));
    }
  },

  rejectStockRequest: (id, rejectedBy, reason) => {
    const request = get().stockRequests.find((sr) => sr.id === id);
    set((state) => ({
      stockRequests: state.stockRequests.map((sr) =>
        sr.id === id
          ? { ...sr, status: 'rejected', approvedBy: rejectedBy, rejectionReason: reason, updatedAt: new Date().toISOString() }
          : sr
      ),
    }));
    notifySuccess('Stock request rejected.', 'Stock Requests');
    if (request) {
      void api.saveStockRequest({
        ...request,
        status: 'rejected',
        approvedBy: rejectedBy,
        rejectionReason: reason,
        updatedAt: new Date().toISOString(),
      }).catch((err) => reportError(err, 'Save stock request'));
    }
  },

  completeStockRequest: (id, addition) => {
    const request = get().stockRequests.find((sr) => sr.id === id);
    set((state) => ({
      stockRequests: state.stockRequests.map((sr) =>
        sr.id === id
          ? { ...sr, status: 'completed', updatedAt: new Date().toISOString() }
          : sr
      ),
      stockAdditions: [...state.stockAdditions, addition],
    }));
    notifySuccess('Stock request marked as completed.', 'Stock Requests');
    if (request) {
      void api.saveStockRequest({ ...request, status: 'completed', updatedAt: new Date().toISOString() })
        .catch((err) => reportError(err, 'Save stock request'));
    }
    void api.saveStockAddition(addition).catch((err) => reportError(err, 'Save stock addition'));
  },

  addStockAddition: (addition) => {
    set((state) => ({
      stockAdditions: [addition, ...state.stockAdditions.filter((a) => a.id !== addition.id)],
    }));
    void api.saveStockAddition(addition).catch((err) => reportError(err, 'Save stock addition'));
  },

  deleteStockRequest: (id) => {
    const request = get().stockRequests.find((sr) => sr.id === id);
    if (!request) return;
    set((state) => ({
      stockRequests: state.stockRequests.filter((sr) => sr.id !== id),
    }));
    notifySuccess(`Stock request ${request.requestNumber} deleted.`, 'Stock Requests');
    void api.deleteStockRequest(id).catch((err) => reportError(err, 'Delete stock request'));
  },

  // ===== Cash Credits (cash taken out of the till) =====
  addCashCredit: (credit) => {
    set((state) => ({
      cashCredits: [credit, ...state.cashCredits],
    }));
    notifySuccess(`Cash credit of ${credit.amount.toLocaleString()} recorded.`, 'Cash Credits');
    void api.saveCashCredit(credit).catch((err) => {
      reportError(err, 'Save cash credit');
      if (get().cashCredits.some((cc) => cc.id === credit.id)) {
        set((state) => ({ cashCredits: state.cashCredits.filter((cc) => cc.id !== credit.id) }));
      }
    });
  },

  updateCashCredit: (id, updates) => {
    const credit = get().cashCredits.find((cc) => cc.id === id);
    if (!credit) return;
    const updated = { ...credit, ...updates, updatedAt: new Date().toISOString() };
    set((state) => ({
      cashCredits: state.cashCredits.map((cc) => (cc.id === id ? updated : cc)),
    }));
    notifySuccess('Cash credit updated.', 'Cash Credits');
    void api.saveCashCredit(updated).catch((err) => {
      reportError(err, 'Save cash credit');
      set((state) => ({
        cashCredits: state.cashCredits.map((cc) => (cc.id === id && cc === updated ? credit : cc)),
      }));
    });
  },

  deleteCashCredit: (id) => {
    set((state) => ({
      cashCredits: state.cashCredits.filter((cc) => cc.id !== id),
    }));
    notifySuccess('Cash credit deleted.', 'Cash Credits');
    void api.deleteCashCredit(id).catch((err) => reportError(err, 'Delete cash credit'));
  },

  repayCashCredit: (id, repayment) => {
    const credit = get().cashCredits.find((cc) => cc.id === id);
    set((state) => ({
      cashCredits: state.cashCredits.map((cc) => {
        if (cc.id !== id) return cc;
        const amountRepaid = Math.min(cc.amount, cc.amountRepaid + repayment.amount);
        const balance = Math.max(0, cc.amount - amountRepaid);
        return {
          ...cc,
          amountRepaid,
          balance,
          status: balance <= 0 ? 'settled' : 'partial',
          repayments: [...cc.repayments, repayment],
          updatedAt: new Date().toISOString(),
        } as CashCredit;
      }),
    }));
    notifySuccess(`Repayment of ${repayment.amount.toLocaleString()} recorded.`, 'Cash Credits');
    if (credit) {
      const amountRepaid = Math.min(credit.amount, credit.amountRepaid + repayment.amount);
      const balance = Math.max(0, credit.amount - amountRepaid);
      void api.saveCashCredit({
        ...credit,
        amountRepaid,
        balance,
        status: balance <= 0 ? 'settled' : 'partial',
        repayments: [...credit.repayments, repayment],
        updatedAt: new Date().toISOString(),
      }).catch((err) => reportError(err, 'Save cash credit'));
    }
  },

  getCashCreditOutstanding: (branchId) => {
    const list = get().cashCredits;
    return list
      .filter((cc) => !branchId || cc.branchId === branchId)
      .reduce((sum, cc) => sum + cc.balance, 0);
  },

  // Quick Sale Buttons
  addQuickSaleButton: (button) => {
    set((state) => ({
      quickSaleButtons: [...state.quickSaleButtons, button],
    }));
    notifySuccess(`Quick sale button "${button.label}" created.`, 'Quick Sales');
    void api.saveQuickSaleButton(button).catch((err) => {
      reportError(err, 'Save quick sale button');
      if (get().quickSaleButtons.some((qb) => qb.id === button.id)) {
        set((state) => ({ quickSaleButtons: state.quickSaleButtons.filter((qb) => qb.id !== button.id) }));
      }
    });
  },

  updateQuickSaleButton: (id, updates) => {
    const button = get().quickSaleButtons.find((qb) => qb.id === id);
    if (!button) return;
    const updated = { ...button, ...updates };
    set((state) => ({
      quickSaleButtons: state.quickSaleButtons.map((qb) => (qb.id === id ? updated : qb)),
    }));
    notifySuccess(`Quick sale button "${updated.label}" updated.`, 'Quick Sales');
    void api.saveQuickSaleButton(updated).catch((err) => {
      reportError(err, 'Save quick sale button');
      set((state) => ({
        quickSaleButtons: state.quickSaleButtons.map((qb) => (qb.id === id && qb === updated ? button : qb)),
      }));
    });
  },

  deleteQuickSaleButton: (id) => {
    const button = get().quickSaleButtons.find((qb) => qb.id === id);
    set((state) => ({
      quickSaleButtons: state.quickSaleButtons.filter((qb) => qb.id !== id),
    }));
    notifySuccess(`Quick sale button "${button?.label || ''}" deleted.`, 'Quick Sales');
    void api.deleteQuickSaleButton(id).catch((err) => reportError(err, 'Delete quick sale button'));
  },

  executeQuickSale: async (button, branchId, _userId) => {
    const { products, createSale } = get();
    for (const item of button.items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product || !product.isActive) return { ok: false, message: `Product is unavailable for "${button.label}".` };
    }
    try {
      // Cash, paid in full; the server prices it, checks stock and records everything in one step.
      const sale = await createSale({
        branchId, clientRef: `qs-${crypto.randomUUID()}`,
        items: button.items.map((i) => ({ productId: i.productId, qty: i.quantity })),
        payInFull: true, payments: [],
      });
      return { ok: true, message: `${button.label} sold - ${sale.invoiceNumber}`, sale };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Quick sale failed.' };
    }
  },

  // Helper Functions
  getBranchStock: (productId, branchId) => {
    return get().branchStocks.find(
      (bs) => bs.productId === productId && bs.branchId === branchId
    );
  },

  getBranchStocks: (branchId) => {
    return get().branchStocks.filter((bs) => bs.branchId === branchId);
  },

  getProductById: (id) => {
    return get().products.find((p) => p.id === id);
  },

  getBranchById: (id) => {
    return get().branches.find((b) => b.id === id);
  },

  getUserById: (id) => {
    return get().users.find((u) => u.id === id);
  },

  getCategoryById: (id) => {
    return get().categories.find((c) => c.id === id);
  },

  getSupplierById: (id) => {
    return get().suppliers.find((s) => s.id === id);
  },

  getCustomerById: (id) => {
    return get().customers.find((c) => c.id === id);
  },

  getUnreadNotificationCount: () => {
    return get().notifications.filter((n) => !n.isRead).length;
  },
}));

// When a session is restored from sessionStorage (e.g. after a page reload),
// pull the real data from Supabase instead of showing the in-memory seed.
if (storedAuth.isAuthenticated) {
  void useStore.getState().refreshData().catch(() => {
    // Non-fatal: the app still works, retried on next login/reload.
  });
}

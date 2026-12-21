import type { User } from '../types';

export type Permission =
  | 'products.manage'
  | 'products.delete'
  | 'categories.manage'
  | 'suppliers.manage'
  | 'suppliers.delete'
  | 'customers.manage'
  | 'customers.delete'
  | 'expenses.manage'
  | 'stock.manage'
  | 'stock.transfer'
  | 'stock.approve'
  | 'sales.delete'
  | 'sales.discount'
  | 'sales.custom_price'
  | 'sales.credit'
  | 'costs.view'
  | 'credit.manage'
  | 'capital.manage'
  | 'users.manage'
  | 'branches.manage'
  | 'settings.manage'
  | 'reports.view'
  | 'audit.view'
  | 'notifications.delete';

export const PERMISSIONS: { value: Permission; label: string; group: string }[] = [
  { value: 'products.manage', label: 'Create / edit products & branch prices', group: 'Products' },
  { value: 'products.delete', label: 'Delete products', group: 'Products' },
  { value: 'categories.manage', label: 'Create / edit / delete categories', group: 'Products' },
  { value: 'suppliers.manage', label: 'Create / edit suppliers & resupply requests', group: 'Suppliers' },
  { value: 'suppliers.delete', label: 'Delete suppliers', group: 'Suppliers' },
  { value: 'customers.manage', label: 'Create / edit customers', group: 'Customers' },
  { value: 'customers.delete', label: 'Delete customers', group: 'Customers' },
  { value: 'expenses.manage', label: 'Create / edit / delete expenses', group: 'Expenses' },
  { value: 'stock.manage', label: 'Add / reduce / adjust stock (all branches)', group: 'Stock' },
  { value: 'stock.transfer', label: 'Create / complete stock transfers', group: 'Stock' },
  { value: 'stock.approve', label: 'Approve / reject stock requests (HQ)', group: 'Stock' },
  { value: 'sales.delete', label: 'Delete / return sales (restores stock)', group: 'Sales' },
  { value: 'sales.discount', label: 'Give discounts at the till', group: 'Sales' },
  { value: 'sales.custom_price', label: 'Negotiate / change price at the till', group: 'Sales' },
  { value: 'sales.credit', label: 'Sell on credit', group: 'Sales' },
  { value: 'costs.view', label: 'See buying prices, margins & profit', group: 'Finance' },
  { value: 'credit.manage', label: 'Credit sales, repayments & cash credits', group: 'Finance' },
  { value: 'capital.manage', label: 'Capital & account balances', group: 'Finance' },
  { value: 'users.manage', label: 'Manage users & their permissions', group: 'Admin' },
  { value: 'branches.manage', label: 'Manage branches', group: 'Admin' },
  { value: 'settings.manage', label: 'Settings & quick-sale buttons', group: 'Admin' },
  { value: 'reports.view', label: 'View reports', group: 'Admin' },
  { value: 'audit.view', label: 'View audit trail', group: 'Admin' },
  { value: 'notifications.delete', label: 'Delete notifications', group: 'Notifications' },
];

export const PAGE_PERMISSIONS: Record<string, Permission> = {
  stock: 'stock.manage',
  'stock-approval': 'stock.approve',
  'quick-sales': 'settings.manage',
  capital: 'capital.manage',
  transfers: 'stock.transfer',
  credits: 'credit.manage',
  'cash-credits': 'credit.manage',
  reports: 'reports.view',
  users: 'users.manage',
  branches: 'branches.manage',
  audit: 'audit.view',
  settings: 'settings.manage',
  subscription: 'settings.manage',
};

export function can(user: Pick<User, 'role' | 'permissions'> | undefined | null, perm: Permission): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return !!user.permissions?.includes(perm);
}
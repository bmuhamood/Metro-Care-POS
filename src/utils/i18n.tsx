import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type Lang = 'en' | 'lg';
const KEY = 'mcpos-lang';

type Dict = Record<string, string>;
const en: Dict = {
  home: 'Home', sell: 'Sell', sales: 'Sales', more: 'More', dashboard: 'Dashboard',
  settings: 'Settings', login: 'Sign In', logout: 'Logout', sign_out: 'Sign out',
  mobile_number: 'Mobile number', password: 'Password', enter_password: 'Enter your password',
  enter_phone_password: 'Please enter your mobile number and password.',
  welcome_back: 'Welcome Back', point_of_sale_inventory: 'Point of Sale & Inventory',
  loading_business: 'Loading your business...',
  save: 'Save', cancel: 'Cancel', close: 'Close', delete: 'Delete', edit: 'Edit',
  add: 'Add', search: 'Search', confirm: 'Confirm', done: 'Done', yes: 'Yes', no: 'No',
  next: 'Next', back: 'Back', open: 'Open', view: 'View', print: 'Print',
  language: 'Language', english: 'English', luganda: 'Luganda',
  choose_language: 'Choose English or Luganda',
  search_here: 'Search...', no_results: 'Nothing matches your search', no_data: 'Nothing here yet',
  branch: 'Branch', my_branch: 'My branch', no_branch: 'No Branch Assigned',
  all: 'All', today: 'Today', week: '7 days',
  total: 'Total', subtotal: 'Subtotal', discount: 'Discount', amount: 'Amount',
  quantity: 'Quantity', price: 'Price', product: 'Product', products: 'Products',
  customer: 'Customer', customers: 'Customers', category: 'Category', categories: 'Categories',
  supplier: 'Supplier', suppliers: 'Suppliers', stock: 'Stock', expenses: 'Expenses',
  reports: 'Reports', receipt: 'Receipt', receipts: 'Receipts', pay: 'Pay',
  save_changes: 'Save changes', saving: 'Saving...', loading: 'Loading...',
  success: 'Success', error: 'Error', warning: 'Warning',
  sign_in: 'Sign In', signing_in: 'Signing in...',
  forgot_password: 'Forgot your password?',
  contact_admin_reset: 'Ask your business owner or administrator to set a new password for you (Users page -> edit your account). Then sign in with your mobile number and the new password.',
  new_business_trial: 'New business? Start a free trial',
  access_denied: 'Access Denied',
  access_denied_msg: "You don't have permission to access this section. Please contact your administrator if you need access.",
  back_to_dashboard: 'Back to Dashboard',
  notifications: 'Notifications', no_notifications: 'No notifications', mark_all_read: 'Mark all read', view_all_notifications: 'View all notifications',
  change_password: 'Change Password', users: 'Users', audit_log: 'Audit Trail', subscription: 'Subscription', platform_admin: 'Platform Admin',
  stock_management: 'Stock Management', add_stock: 'Add Stock', stock_requests: 'Request Stock', stock_approval: 'Stock Approval (HQ)',
  quick_sales: 'Quick Sale Buttons', capital_account: 'Capital & Account', transfers: 'Stock Transfers', sales_history: 'Sales History', todays_sales: "Today's Sales",
  credit_sales: 'Credit Sales', cash_credits: 'Cash Credits', branches: 'Branches',
  point_of_sale: 'Point of Sale', business_information: 'Business Information', system_settings: 'System Settings', receipt_settings: 'Receipt Settings',
  business_name: 'Business Name', address: 'Address', phone: 'Phone', email: 'Email', business_logo: 'Business Logo',
  save_settings: 'Save Settings', saved: 'Saved!', dark_mode: 'Switch to dark mode', light_mode: 'Switch to light mode',
  appearance: 'Appearance', app_language: 'App language',
  sync_data: 'Syncing data from server...',
  no_branch_assigned: 'No Branch Assigned',
  hello: 'Hello', quick_view: 'Quick view', stock_alerts: 'Stock alerts', top_products: 'Top products',
  recent_notifications: 'Recent notifications', view_all: 'View all',
};

const lg: Dict = {
  home: 'Awaka', sell: 'Tunda', sales: 'Entunda', more: 'Ebisingawo', dashboard: 'Olupapula lw’awaka',
  settings: 'Enteekateeka', login: 'Yingira', logout: 'Fuluma', sign_out: 'Fuluma',
  mobile_number: 'Namba y’essimu', password: 'Paasiwaddi', enter_password: 'Wandiika paasiwaddi yo',
  enter_phone_password: 'Wandiika namba y’essimu ne paasiwaddi.',
  welcome_back: 'Tukwaniriza Nate', point_of_sale_inventory: 'Okutunda n’Okubalirira Ebitundibwa',
  loading_business: 'Bizineesi yo etegeka...',
  save: 'Tereka', cancel: 'Sazaamu', close: 'Ggalawo', delete: 'Sangula', edit: 'Kyusa',
  add: 'Gattako', search: 'Noonya', confirm: 'Kakasa', done: 'Kiwedde', yes: 'Ye', no: 'Nedda',
  next: 'Ekiddako', back: 'Emabega', open: 'Ggulawo', view: 'Laba', print: 'Kuba',
  language: 'Olulimi', english: 'Olungereza', luganda: 'Oluganda',
  choose_language: 'Londa Olungereza oba Oluganda',
  search_here: 'Noonya...', no_results: 'Tewali kisanze', no_data: 'Tewali kiriiwo kati',
  branch: 'Ettabi', my_branch: 'Ettabi lyange', no_branch: 'Tewali ttabi liteereddwawo',
  all: 'Byonna', today: 'Leero', week: 'Ennaku 7',
  total: 'Omugatte', subtotal: 'Omuwendo gwonna', discount: 'Okukendeezebwa', amount: 'Omuwendo',
  quantity: 'Obungi', price: 'Omuwendo', product: 'Ekitundibwa', products: 'Ebitundibwa',
  customer: 'Omuguzi', customers: 'Abaguzi', category: 'Ekika', categories: 'Ebika',
  supplier: 'Omugabi', suppliers: 'Abagabi', stock: 'Sitoko', expenses: 'Ebisale',
  reports: 'Lipoota', receipt: 'Lisiiti', receipts: 'Lisiiti', pay: 'Sasula',
  save_changes: 'Tereka enkyukakyuka', saving: 'Kitereka...', loading: 'Kirimu...',
  success: 'Kiwedde bulungi', error: 'Kiremye', warning: 'Kulabula',
  sign_in: 'Yingira', signing_in: 'Tuyingiza...',
  forgot_password: 'Werabidde paasiwaddi?',
  contact_admin_reset: 'Saba nannyini bizineesi oba admin akuteerewo paasiwaddi empya (ku lupapula lwa Abakozi). Oluvannyuma yingira ne namba y’essimu yo ne paasiwaddi empya.',
  new_business_trial: 'Bizineesi mpya? Tandika okugezesa kwa bwerere',
  access_denied: 'Tokkirizibwa',
  access_denied_msg: 'Tolina lukusa kulaba kitundu kino. Kubira admin bw’oba oyagala olukusa.',
  back_to_dashboard: 'Ddayo Awaka',
  notifications: 'Obubaka', no_notifications: 'Tewali bubaka', mark_all_read: 'Lamba byonna nga bisomeddwa', view_all_notifications: 'Laba obubaka bwonna',
  change_password: 'Kyusa Paasiwaddi', users: 'Abakozi', audit_log: 'Ebyakoleddwa', subscription: 'Okusasula App', platform_admin: 'Admin wa Pulatifoomu',
  stock_management: 'Okuddukanya Sitoko', add_stock: 'Gattako Sitoko', stock_requests: 'Saba Sitoko', stock_approval: 'Kakasa Sitoko (Ofiisi Enkulu)',
  quick_sales: 'Butto ez’Amangu', capital_account: 'Ssente n’Akawunti', transfers: 'Okutambuza Sitoko', sales_history: 'Ebyafaayo by’Entunda', todays_sales: 'Entunda ya Leero',
  credit_sales: 'Entunda z’Ebanja', cash_credits: 'Amabanja ga Ssente', branches: 'Amatabi',
  point_of_sale: 'Awatundirwa', business_information: 'Ebikwata ku Bizineesi', system_settings: 'Enteekateeka za Sisitemu', receipt_settings: 'Enteekateeka za Lisiiti',
  business_name: 'Erinnya lya Bizineesi', address: 'Endagiriro', phone: 'Essimu', email: 'Email', business_logo: 'Akabonero ka Bizineesi',
  save_settings: 'Tereka Enteekateeka', saved: 'Biterekeddwa!', dark_mode: 'Genda mu kizikiza', light_mode: 'Genda mu kitangaala',
  appearance: 'Endabika', app_language: 'Olulimi lw’app',
  sync_data: 'Tuggya data okuva ku seva...',
  no_branch_assigned: 'Tewali ttabi liteereddwawo',
  hello: 'Nkulamusizza', quick_view: 'Okulaba amangu', stock_alerts: 'Okulabula kwa sitoko', top_products: 'Ebitundibwa ebisinga',
  recent_notifications: 'Obubaka obupya', view_all: 'Laba byonna',
};

const dicts: Record<Lang, Dict> = { en, lg };
type I18nCtx = { lang: Lang; setLang: (l: Lang) => void; t: (key: string, fallback?: string) => string };
const I18nContext = createContext<I18nCtx>({ lang: 'en', setLang: () => {}, t: (k, f) => f || en[k] || k });

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try { const v = localStorage.getItem(KEY); if (v === 'lg' || v === 'en') return v; } catch {}
    return 'en';
  });
  useEffect(() => { try { localStorage.setItem(KEY, lang); } catch {} }, [lang]);
  const t = useMemo(() => (key: string, fallback?: string) => dicts[lang][key] ?? en[key] ?? fallback ?? key, [lang]);
  return <I18nContext.Provider value={{ lang, setLang: setLangState, t }}>{children}</I18nContext.Provider>;
}

export function useI18n() { return useContext(I18nContext); }
export function useT() { return useI18n().t; }

import React, { useState } from 'react';
import { Home, ShoppingCart, Package, BarChart3, ClipboardList } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { BusinessBar } from './BusinessBar';
import { useStore } from '../../store/useStore';
import { can } from '../../utils/permissions';
import { InstallPrompt } from '../PWA/InstallPrompt';
import { initTheme, toggleTheme, ThemeMode } from '../../utils/theme';
import { useT } from '../../utils/i18n';

interface LayoutProps {
  children: React.ReactNode;
  activePage: string;
  onPageChange: (page: string) => void;
}

export const Layout: React.FC<LayoutProps> = ({
  children,
  activePage,
  onPageChange,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const t = useT();
  const currentUser = useStore((st) => st.currentUser);
  const [isDarkMode, setIsDarkMode] = useState<ThemeMode>(() => initTheme());
  const dark = isDarkMode === 'dark';

  const pageTitles: Record<string, string> = {
    dashboard: 'Dashboard',
    pos: 'Point of Sale',
    products: 'Products',
    categories: 'Categories',
    branches: 'Branches',
    suppliers: 'Suppliers',
    customers: 'Customers',
    stock: 'Stock Management',
    'add-stock': 'Add Stock',
    'stock-request': 'Request Stock',
    'stock-approval': 'Stock Approval (HQ)',
    'quick-sales': 'Quick Sale Buttons',
    capital: 'Capital & Account',
    transfers: 'Stock Transfers',
    sales: 'Sales History',
    'today-sales': t('todays_sales'),
    expenses: 'Expenses',
    credits: 'Credit Sales',
    'cash-credits': 'Cash Credits',
    reports: 'Reports',
    notifications: 'Notifications',
    users: 'User Management',
    audit: 'Audit Trail',
    settings: 'Settings',
    subscription: 'Subscription',
    platform: 'Platform Admin',
  };

  return (
    <div className={`flex h-screen bg-slate-100 dark:bg-slate-900 ${dark ? 'dark' : ''}`}>
      <Sidebar
        activePage={activePage}
        onPageChange={onPageChange}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          onMenuClick={() => setSidebarOpen(true)}
          isDarkMode={dark}
          onToggleDarkMode={() => setIsDarkMode((m) => toggleTheme(m))}
          pageTitle={pageTitles[activePage] || 'Dashboard'}
          onNavigate={(page) => { onPageChange(page); setSidebarOpen(false); }}
        />

        <BusinessBar onNavigate={onPageChange} canManage={can(currentUser, 'settings.manage')} />

        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-6 pb-20 sm:pb-6">
          {children}
        </main>

        {/* Mobile Bottom Navigation for Android */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 z-40">
          <div className="flex justify-around items-center py-2">
            {[
              { id: 'dashboard', label: 'Home', icon: Home },
              { id: 'pos', label: 'POS', icon: ShoppingCart },
              { id: 'products', label: 'Products', icon: Package },
              { id: 'sales', label: 'Sales', icon: BarChart3 },
              { id: 'expenses', label: 'Expenses', icon: ClipboardList },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => onPageChange(item.id)}
                className={`flex flex-col items-center gap-1 px-3 py-1 min-w-[60px] ${
                  activePage === item.id
                    ? 'text-emerald-500'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <item.icon size={22} />
                <span className="text-xs font-medium">{item.label}</span>
              </button>
            ))}
          </div>
        </nav>
        <InstallPrompt />
      </div>
    </div>
  );
};

import React from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  FolderTree,
  Truck,
  Users,
  UserCircle,
  BarChart3,
  Bell,
  Settings,
  History,
  LogOut,
  X,
  Warehouse,
  ArrowLeftRight,
  Receipt,
  CreditCard,
  Wallet,
  CheckCircle,
  Zap,
  HandCoins,
  Store,
  Plus,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { api } from '../../services/api';
import { PAGE_PERMISSIONS, can } from '../../utils/permissions';
import { useT } from '../../utils/i18n';

interface SidebarProps {
  activePage: string;
  onPageChange: (page: string) => void;
  isOpen: boolean;
  onClose: () => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

const buildNavItems = (t: (key: string) => string): NavItem[] => [
  { id: 'dashboard', label: t('dashboard'), icon: <LayoutDashboard size={20} /> },
  { id: 'pos', label: t('point_of_sale'), icon: <ShoppingCart size={20} /> },
  { id: 'quick-sales', label: t('quick_sales'), icon: <Zap size={20} /> },
  { id: 'products', label: t('products'), icon: <Package size={20} /> },
  { id: 'branches', label: t('branches'), icon: <Store size={20} /> },
  { id: 'categories', label: t('categories'), icon: <FolderTree size={20} /> },
  { id: 'suppliers', label: t('suppliers'), icon: <Truck size={20} /> },
  { id: 'customers', label: t('customers'), icon: <Users size={20} /> },
  { id: 'stock', label: t('stock_management'), icon: <Warehouse size={20} /> },
  { id: 'add-stock', label: t('add_stock'), icon: <Plus size={20} /> },
  { id: 'stock-request', label: t('stock_requests'), icon: <Package size={20} /> },
  { id: 'stock-approval', label: t('stock_approval'), icon: <CheckCircle size={20} /> },
  { id: 'capital', label: t('capital_account'), icon: <Wallet size={20} /> },
  { id: 'transfers', label: t('transfers'), icon: <ArrowLeftRight size={20} /> },
  { id: 'sales', label: t('sales_history'), icon: <BarChart3 size={20} /> },
  { id: 'expenses', label: t('expenses'), icon: <Receipt size={20} /> },
  { id: 'credits', label: t('credit_sales'), icon: <CreditCard size={20} /> },
  { id: 'cash-credits', label: t('cash_credits'), icon: <HandCoins size={20} /> },
  { id: 'reports', label: t('reports'), icon: <BarChart3 size={20} /> },
  { id: 'notifications', label: t('notifications'), icon: <Bell size={20} /> },
  { id: 'users', label: t('users'), icon: <UserCircle size={20} /> },
  { id: 'audit', label: t('audit_log'), icon: <History size={20} /> },
  { id: 'settings', label: t('settings'), icon: <Settings size={20} /> },
  { id: 'subscription', label: t('subscription'), icon: <CreditCard size={20} /> },
  { id: 'platform', label: t('platform_admin'), icon: <Wallet size={20} /> },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onPageChange,
  isOpen,
  onClose,
}) => {
  const { currentUser, logout, getUnreadNotificationCount, settings } = useStore();
  const t = useT();
  const navItems = React.useMemo(() => buildNavItems(t), [t]);
  const unreadCount = getUnreadNotificationCount();
  const [isPlatformAdmin, setIsPlatformAdmin] = React.useState(false);
  React.useEffect(() => { void api.amIPlatformAdmin().then(setIsPlatformAdmin).catch(() => setIsPlatformAdmin(false)); }, []);

  const adminOnlyPages = new Set(['add-stock']);
  const filteredItems = navItems.filter((item) => {
    if (item.id === 'platform') return isPlatformAdmin;
    if (item.id === 'sales' && currentUser?.role !== 'admin') return false;
    if (adminOnlyPages.has(item.id)) return currentUser?.role === 'admin';
    return !PAGE_PERMISSIONS[item.id] || can(currentUser, PAGE_PERMISSIONS[item.id]);
  });

  const handleLogout = () => {
    logout();
  };

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed left-0 top-0 h-full w-64 bg-gradient-to-b from-slate-900 to-slate-800 text-white z-50 transform transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0 lg:static lg:z-auto`}
      >
        {/* Logo */}
        <div className="p-4 border-b border-slate-700">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-emerald-500 rounded-lg flex items-center justify-center overflow-hidden shrink-0">
                {settings.logoUrl ? (
                  <img src={settings.logoUrl} alt="logo" className="w-full h-full object-cover" />
                ) : (
                  <ShoppingCart size={24} />
                )}
              </div>
              <div>
                <h1 className="font-bold text-lg">{settings.businessName?.split(' ').slice(0, 2).join(' ') || 'Metro Care'}</h1>
                <p className="text-xs text-slate-400">Point of Sale</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="lg:hidden p-1 hover:bg-slate-700 rounded"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav className="p-4 overflow-y-auto h-[calc(100%-180px)]">
          <ul className="space-y-1">
            {filteredItems.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => {
                    onPageChange(item.id);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${
                    activePage === item.id
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'hover:bg-slate-700/50 text-slate-300'
                  }`}
                >
                  {item.icon}
                  <span className="flex-1 text-left">{item.label}</span>
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded-full">
                      {unreadCount}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* User Profile & Logout */}
        <div className="absolute bottom-0 left-0 right-0 p-4 border-t border-slate-700 bg-slate-900/50">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 bg-slate-600 rounded-full flex items-center justify-center">
              <UserCircle size={24} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">
                {currentUser?.firstName} {currentUser?.lastName}
              </p>
              <p className="text-xs text-slate-400 capitalize">
                {currentUser?.role}
              </p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-slate-400 hover:bg-slate-700/50 hover:text-white rounded-lg transition-colors"
          >
            <LogOut size={18} />
            <span>{t('logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
};

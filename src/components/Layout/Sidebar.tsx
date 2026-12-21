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

const navItems: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={20} /> },
  { id: 'pos', label: 'Point of Sale', icon: <ShoppingCart size={20} /> },
  { id: 'quick-sales', label: 'Quick Sale Buttons', icon: <Zap size={20} /> },
  { id: 'products', label: 'Products', icon: <Package size={20} /> },
  { id: 'branches', label: 'Branches', icon: <Store size={20} /> },
  { id: 'categories', label: 'Categories', icon: <FolderTree size={20} /> },
  { id: 'suppliers', label: 'Suppliers', icon: <Truck size={20} /> },
  { id: 'customers', label: 'Customers', icon: <Users size={20} /> },
  { id: 'stock', label: 'Stock Management', icon: <Warehouse size={20} /> },
  { id: 'add-stock', label: 'Add Stock', icon: <Plus size={20} /> },
  { id: 'stock-request', label: 'Request Stock', icon: <Package size={20} /> },
  { id: 'stock-approval', label: 'Stock Approval (HQ)', icon: <CheckCircle size={20} /> },
  { id: 'capital', label: 'Capital & Account', icon: <Wallet size={20} /> },
  { id: 'transfers', label: 'Stock Transfers', icon: <ArrowLeftRight size={20} /> },
  { id: 'sales', label: 'Sales History', icon: <BarChart3 size={20} /> },
  { id: 'expenses', label: 'Expenses', icon: <Receipt size={20} /> },
  { id: 'credits', label: 'Credit Sales', icon: <CreditCard size={20} /> },
  { id: 'cash-credits', label: 'Cash Credits', icon: <HandCoins size={20} /> },
  { id: 'reports', label: 'Reports', icon: <BarChart3 size={20} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={20} /> },
  { id: 'users', label: 'Users', icon: <UserCircle size={20} /> },
  { id: 'audit', label: 'Audit Trail', icon: <History size={20} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={20} /> },
  { id: 'subscription', label: 'Subscription', icon: <CreditCard size={20} /> },
  { id: 'platform', label: 'Platform Admin', icon: <Wallet size={20} /> },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onPageChange,
  isOpen,
  onClose,
}) => {
  const { currentUser, logout, getUnreadNotificationCount, settings } = useStore();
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
                <p className="text-xs text-slate-400">Chemicals POS</p>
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
            <span>Logout</span>
          </button>
        </div>
      </aside>
    </>
  );
};

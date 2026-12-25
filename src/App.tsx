import { useState, useEffect, lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useStore } from './store/useStore';
import { isSupabaseConfigured } from './services/supabase';
import { startAutoSync, stopAutoSync } from './services/autoSync';
import { ErrorBoundary } from './components/ErrorBoundary/ErrorBoundary';
import { Login } from './components/Login/Login';
import { Layout } from './components/Layout/Layout';
import { Dashboard } from './components/Dashboard/Dashboard';
const Products = lazy(() => import('./components/Products/Products').then((m) => ({ default: m.Products })));
const Categories = lazy(() => import('./components/Categories/Categories').then((m) => ({ default: m.Categories })));
const Suppliers = lazy(() => import('./components/Suppliers/Suppliers').then((m) => ({ default: m.Suppliers })));
const Customers = lazy(() => import('./components/Customers/Customers').then((m) => ({ default: m.Customers })));
const PointOfSale = lazy(() => import('./components/POS/PointOfSale').then((m) => ({ default: m.PointOfSale })));
const StockManagement = lazy(() => import('./components/Stock/StockManagement').then((m) => ({ default: m.StockManagement })));
const AddStock = lazy(() => import('./components/Stock/AddStock').then((m) => ({ default: m.AddStock })));
const Transfers = lazy(() => import('./components/Transfers/Transfers').then((m) => ({ default: m.Transfers })));
const SalesHistory = lazy(() => import('./components/Sales/SalesHistory').then((m) => ({ default: m.SalesHistory })));
const TodaySales = lazy(() => import('./components/Sales/TodaySales').then((m) => ({ default: m.TodaySales })));
const Reports = lazy(() => import('./components/Reports/Reports').then((m) => ({ default: m.Reports })));
const Notifications = lazy(() => import('./components/Notifications/Notifications').then((m) => ({ default: m.Notifications })));
const Users = lazy(() => import('./components/Users/Users').then((m) => ({ default: m.Users })));
const AuditTrail = lazy(() => import('./components/Audit/AuditTrail').then((m) => ({ default: m.AuditTrail })));
const Settings = lazy(() => import('./components/Settings/Settings').then((m) => ({ default: m.Settings })));
const Expenses = lazy(() => import('./components/Expenses/Expenses').then((m) => ({ default: m.Expenses })));
const CreditSales = lazy(() => import('./components/CreditSales/CreditSales').then((m) => ({ default: m.CreditSales })));
const CapitalAccount = lazy(() => import('./components/Capital/CapitalAccount').then((m) => ({ default: m.CapitalAccount })));
const StockRequests = lazy(() => import('./components/Stock/StockRequests').then((m) => ({ default: m.StockRequests })));
const StockApproval = lazy(() => import('./components/Stock/StockApproval').then((m) => ({ default: m.StockApproval })));
const QuickSalesManager = lazy(() => import('./components/QuickSales/QuickSalesManager').then((m) => ({ default: m.QuickSalesManager })));
const CashCredits = lazy(() => import('./components/CashCredits/CashCredits').then((m) => ({ default: m.CashCredits })));
const Branches = lazy(() => import('./components/Branches/Branches').then((m) => ({ default: m.Branches })));
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { can, PAGE_PERMISSIONS } from './utils/permissions';
import { useT } from './utils/i18n';

const Subscription = lazy(() => import('./components/Subscription/Subscription').then((m) => ({ default: m.Subscription })));
const PlatformAdmin = lazy(() => import('./components/Platform/PlatformAdmin').then((m) => ({ default: m.PlatformAdmin })));

const AccessDenied: React.FC<{ onHome: () => void }> = ({ onHome }) => {
  const t = useT();
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center gap-3">
      <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center">
        <ShieldAlert size={32} className="text-red-500" />
      </div>
      <h2 className="text-xl font-semibold text-slate-800 dark:text-white">{t('access_denied')}</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm">
        {t('access_denied_msg')}
      </p>
      <button
        onClick={onHome}
        className="mt-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg flex items-center gap-2 transition-colors"
      >
        <ArrowLeft size={18} />
        {t('back_to_dashboard')}
      </button>
    </div>
  );
};

function App() {
  const { isAuthenticated, isBootSyncing, currentUser } = useStore();
  const [activePage, setActivePage] = useState(() => {
    const page = new URLSearchParams(window.location.search).get('page');
    return page || 'dashboard';
  });

  useEffect(() => {
    if (!isAuthenticated) return;
    startAutoSync();
    return () => stopAutoSync();
  }, [isAuthenticated]);

  if (!isSupabaseConfigured) {
    return <div style={{ padding: 40, textAlign: 'center', fontSize: 18 }}>Supabase is not configured. Check environment variables.</div>;
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  if (isBootSyncing) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-slate-900">
        <Loader2 size={28} className="animate-spin text-emerald-500" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Syncing data from server…</p>
      </div>
    );
  }

  const renderPage = () => {
    // Direct stock addition is admin-only, even if stock.manage was granted to another role.
    if (activePage === 'add-stock' && currentUser?.role !== 'admin') {
      return <AccessDenied onHome={() => setActivePage('dashboard')} />;
    }
    // Sales reps should not access full sales history window.
    if (activePage === 'sales' && currentUser?.role !== 'admin') {
      return <AccessDenied onHome={() => setActivePage('dashboard')} />;
    }
    const pagePerm = PAGE_PERMISSIONS[activePage];
    if (pagePerm && !can(currentUser, pagePerm)) {
      return <AccessDenied onHome={() => setActivePage('dashboard')} />;
    }
    switch (activePage) {
      case 'dashboard':
        return <Dashboard onNavigate={setActivePage} />;
      case 'pos':
        return <PointOfSale />;
      case 'products':
        return <Products />;
      case 'categories':
        return <Categories />;
      case 'suppliers':
        return <Suppliers />;
      case 'customers':
        return <Customers />;
      case 'stock':
        return <StockManagement />;
      case 'add-stock':
        return <AddStock />;
      case 'stock-request':
        return <StockRequests />;
      case 'stock-approval':
        return <StockApproval />;
      case 'quick-sales':
        return <QuickSalesManager />;
      case 'capital':
        return <CapitalAccount />;
      case 'branches':
        return <Branches />;
      case 'transfers':
        return <Transfers />;
      case 'sales':
        return <SalesHistory />;
      case 'today-sales':
        return <TodaySales onNavigate={setActivePage} />;
      case 'expenses':
        return <Expenses />;
      case 'credits':
        return <CreditSales />;
      case 'cash-credits':
        return <CashCredits />;
      case 'reports':
        return <Reports />;
      case 'notifications':
        return <Notifications />;
      case 'users':
        return <Users />;
      case 'audit':
        return <AuditTrail />;
      case 'settings':
        return <Settings />;
      case 'subscription':
        return <Subscription />;
      case 'platform':
        return <PlatformAdmin />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <Layout activePage={activePage} onPageChange={setActivePage}>
      <ErrorBoundary key={activePage} label={activePage === 'dashboard' ? 'Dashboard' : activePage}>
        <Suspense fallback={<div className="flex justify-center p-10"><Loader2 className="animate-spin text-emerald-500" /></div>}>
          {renderPage()}
        </Suspense>
      </ErrorBoundary>
    </Layout>
  );
}

export default App;

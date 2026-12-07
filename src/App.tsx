import { useCallback, useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import {
  BarChart3,
  Boxes,
  FileBarChart2,
  Info,
  LogOut,
  Menu,
  ReceiptIndianRupee,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase';
import type {
  AppTab,
  AuthUser,
  CapitalEntry,
  Customer,
  DashboardData,
  Expense,
  Invoice,
  Product,
  Purchase,
  Supplier,
} from './types/store';
import { apiFetch, getAuthToken, setAuthToken } from './utils/api';
import { applyTheme, getSavedTheme, type ThemeId } from './utils/theme';
import { AboutView } from './components/AboutView';
import { AuthGate } from './components/AuthGate';
import { BrandLogoImage } from './components/BrandMark';
import { CustomersView } from './components/CustomersView';
import { DashboardView } from './components/DashboardView';
import { ExpensesView } from './components/ExpensesView';
import { InvoiceReceiptModal } from './components/InvoiceReceiptModal';
import { PosBillingView } from './components/PosBillingView';
import { ProductsView } from './components/ProductsView';
import { PurchasesView } from './components/PurchasesView';
import { ReportsView } from './components/ReportsView';
import { ThemeSwitcher } from './components/ThemeSwitcher';

const NAV_ITEMS: Array<{ key: AppTab; label: string; icon: typeof BarChart3 }> = [
  { key: 'dashboard', label: 'Dashboard', icon: BarChart3 },
  { key: 'pos', label: 'Smart POS', icon: ShoppingBag },
  { key: 'products', label: 'Inventory', icon: Boxes },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'purchases', label: 'Purchases', icon: Truck },
  { key: 'expenses', label: 'Expenses', icon: Wallet },
  { key: 'reports', label: 'Reports', icon: FileBarChart2 },
  { key: 'about', label: 'About', icon: Info },
];

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(() => getSavedTheme());
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [hasClaimedAdmin, setHasClaimedAdmin] = useState(true);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Store state backed by Cloud SQL PostgreSQL
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [capitalEntries, setCapitalEntries] = useState<CapitalEntry[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [inspectedInvoice, setInspectedInvoice] = useState<Invoice | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleThemeChange = useCallback((next: ThemeId) => {
    setTheme(next);
    applyTheme(next);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const status = await apiFetch<{ hasClaimedAdmin: boolean }>(
          '/api/auth/status'
        );
        if (mounted) {
          setHasClaimedAdmin(status.hasClaimedAdmin);
        }
        if (getAuthToken()) {
          try {
            const me = await apiFetch<{ user: AuthUser }>('/api/auth/me');
            if (mounted && me?.user) {
              setCurrentUser(me.user);
            }
          } catch {
            setAuthToken(null);
          }
        }
      } catch {
        // fallback if offline
      } finally {
        if (mounted) setCheckingSetup(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const refreshAllStoreData = useCallback(async () => {
    if (!currentUser) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const [dash, prods, custs, sups, purchs, exps, caps, invs] = await Promise.all([
        apiFetch<DashboardData>('/api/dashboard'),
        apiFetch<Product[]>('/api/products'),
        apiFetch<Customer[]>('/api/customers'),
        apiFetch<Supplier[]>('/api/suppliers'),
        apiFetch<Purchase[]>('/api/purchases'),
        apiFetch<Expense[]>('/api/expenses'),
        apiFetch<CapitalEntry[]>('/api/capital'),
        apiFetch<Invoice[]>('/api/invoices?limit=1000'),
      ]);
      setDashboard(dash);
      setProducts(prods);
      setCustomers(custs);
      setSuppliers(sups);
      setPurchases(purchs);
      setExpenses(exps);
      setCapitalEntries(caps);
      setInvoices(invs);
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : 'Failed to synchronize store data.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) {
      refreshAllStoreData();
    }
  }, [currentUser, refreshAllStoreData]);

  async function handleInspectInvoice(invoiceId: number) {
    try {
      const full = await apiFetch<Invoice>(`/api/invoices/${invoiceId}`);
      setInspectedInvoice(full);
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : 'Could not load invoice details.'
      );
    }
  }

  async function handleLogout() {
    setAuthToken(null);
    setCurrentUser(null);
    setDashboard(null);
    try {
      await signOut(auth);
    } catch {
      // ignore if signed in via local scrypt session
    }
    try {
      const status = await apiFetch<{ hasClaimedAdmin: boolean }>(
        '/api/auth/status'
      );
      setHasClaimedAdmin(status.hasClaimedAdmin);
    } catch {
      // ignore
    }
  }

  if (checkingSetup) {
    return (
      <div className="min-h-screen bg-[var(--pg-bg)] text-[var(--pg-muted)] flex items-center justify-center text-sm">
        Loading PowerGain Supplements Store...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthGate
        hasClaimedAdmin={hasClaimedAdmin}
        theme={theme}
        onThemeChange={handleThemeChange}
        onAuthenticated={(user) => {
          setCurrentUser(user);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--pg-bg)] text-[var(--pg-text)] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[var(--pg-sidebar)] border-r border-[var(--pg-border)]">
        <div className="px-5 py-5 border-b border-[var(--pg-border)] flex items-center gap-3">
          <BrandLogoImage className="w-11 h-11" />
          <div className="min-w-0">
            <div className="font-display text-base font-bold text-[var(--pg-text)] tracking-tight truncate">
              Power<span className="text-[var(--pg-accent-text)]">Gain</span>
            </div>
            <div className="text-[11px] text-[var(--pg-muted)] truncate">
              Narangi, Guwahati - 781026
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-3 whitespace-nowrap ${
                  active
                    ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                    : 'text-[var(--pg-text-2)] hover:text-[var(--pg-text)] hover:bg-[var(--pg-hover)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[var(--pg-border)] space-y-3.5">
          <ThemeSwitcher theme={theme} onChange={handleThemeChange} />

          <div className="pt-3 border-t border-[var(--pg-border)] space-y-2.5 text-xs">
            <div className="min-w-0">
              <div className="font-medium text-[var(--pg-text)] truncate">
                {currentUser.name}
              </div>
              <div className="text-[11px] text-[var(--pg-accent-text)] font-medium capitalize">
                {currentUser.role} Account
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Logout"
              className="w-full py-2 px-3 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-danger)] font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="no-print lg:hidden sticky top-0 z-40 bg-[var(--pg-sidebar)]/95 backdrop-blur border-b border-[var(--pg-border)] px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogoImage className="w-9 h-9" />
          <span className="font-display text-base font-bold text-[var(--pg-text)] whitespace-nowrap truncate">
            Power<span className="text-[var(--pg-accent-text)]">Gain</span>
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('pos')}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
          >
            <ReceiptIndianRupee className="w-3.5 h-3.5" />
            POS
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Logout"
            className="px-2.5 py-1.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-xs font-medium text-[var(--pg-text-2)] hover:text-[var(--pg-danger)] flex items-center gap-1 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="p-2 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] text-[var(--pg-text)]"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="no-print lg:hidden bg-[var(--pg-sidebar)] border-b border-[var(--pg-border)] px-4 py-3 space-y-2">
          <div className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full px-3 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 ${
                    active
                      ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                      : 'text-[var(--pg-text-2)] hover:bg-[var(--pg-hover)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[var(--pg-border)]">
            <ThemeSwitcher theme={theme} onChange={handleThemeChange} />
          </div>

          <div className="pt-2 border-t border-[var(--pg-border)] flex items-center justify-between text-xs">
            <span className="text-[var(--pg-muted)]">
              {currentUser.name} ({currentUser.role})
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] text-[var(--pg-text)] flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="no-print flex-1 lg:pl-64 min-w-0">
        <div className="hidden lg:flex items-center justify-between px-8 py-3 border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)]/60">
          <div className="text-xs text-[var(--pg-muted)]">
            Signed in as{' '}
            <span className="font-semibold text-[var(--pg-text)]">{currentUser.name}</span>
            <span className="ml-2 px-2 py-0.5 rounded bg-[var(--pg-accent-soft)] text-[var(--pg-accent-text)] font-medium capitalize">
              {currentUser.role}
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-xs font-medium text-[var(--pg-text-2)] hover:text-[var(--pg-danger)] flex items-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout / Switch Login
          </button>
        </div>
        <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
          {dataError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs flex items-center justify-between"
            >
              <span>{dataError}</span>
              <button
                type="button"
                onClick={refreshAllStoreData}
                className="underline font-medium ml-3"
              >
                Retry
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              data={dashboard}
              loading={loadingData}
              userRole={currentUser.role}
              onNavigate={setActiveTab}
              onInspectInvoice={handleInspectInvoice}
              onRefresh={refreshAllStoreData}
            />
          )}

          {activeTab === 'pos' && (
            <PosBillingView
              products={products}
              customers={customers}
              invoices={invoices}
              userRole={currentUser.role}
              onInvoiceCreated={(invoice) => {
                setInspectedInvoice(invoice);
                refreshAllStoreData();
              }}
              onCustomerCreated={() => refreshAllStoreData()}
              onInspectInvoice={handleInspectInvoice}
              onRefresh={refreshAllStoreData}
            />
          )}

          {activeTab === 'products' && (
            <ProductsView
              products={products}
              userRole={currentUser.role}
              onRefresh={refreshAllStoreData}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersView
              customers={customers}
              userRole={currentUser.role}
              onRefresh={refreshAllStoreData}
              onInspectInvoice={handleInspectInvoice}
            />
          )}

          {activeTab === 'purchases' && (
            <PurchasesView
              suppliers={suppliers}
              purchases={purchases}
              products={products}
              userRole={currentUser.role}
              onRefresh={refreshAllStoreData}
            />
          )}

          {activeTab === 'expenses' && (
            <ExpensesView
              expenses={expenses}
              capitalEntries={capitalEntries}
              invoices={invoices}
              userRole={currentUser.role}
              onRefresh={refreshAllStoreData}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              userRole={currentUser.role}
              invoices={invoices}
              onInspectInvoice={handleInspectInvoice}
              onRefresh={refreshAllStoreData}
            />
          )}

          {activeTab === 'about' && (
            <AboutView theme={theme} onThemeChange={handleThemeChange} />
          )}
        </div>
      </main>

      {inspectedInvoice && (
        <InvoiceReceiptModal
          invoice={inspectedInvoice}
          userRole={currentUser.role}
          onClose={() => setInspectedInvoice(null)}
          onDeleted={() => {
            setInspectedInvoice(null);
            refreshAllStoreData();
          }}
        />
      )}
    </div>
  );
}

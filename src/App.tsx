import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { signOut } from 'firebase/auth';
import {
  BarChart3,
  Boxes,
  FileBarChart2,
  Handshake,
  Info,
  Lock,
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
  PartnerLedgerSummary,
  Product,
  Purchase,
  StoreActor,
  Supplier,
} from './types/store';
import {
  apiFetch,
  getActiveActor,
  getAuthToken,
  getPinLockConfig,
  setActiveActor,
  setAuthToken,
  STORE_ACTORS,
} from './utils/api';
import { applyTheme, getSavedTheme, type ThemeId } from './utils/theme';
import { AboutView } from './components/AboutView';
import { AuthGate } from './components/AuthGate';
import { BrandLogoImage } from './components/BrandMark';
import { CustomersView } from './components/CustomersView';
import { DashboardView } from './components/DashboardView';
import { ExpensesView } from './components/ExpensesView';
import { InvoiceEditModal } from './components/InvoiceEditModal';
import { InvoiceReceiptModal } from './components/InvoiceReceiptModal';
import { PartnersSetupView } from './components/PartnersSetupView';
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
  { key: 'partners', label: 'Partners & Setup', icon: Handshake },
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
  const [activeActor, setActiveActorState] = useState<StoreActor>(() => getActiveActor());
  const [pinLockEnabled, setPinLockEnabled] = useState<boolean>(() => getPinLockConfig().enabled);
  const [pinLocked, setPinLocked] = useState<boolean>(() => getPinLockConfig().enabled);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  // Store state backed by Cloud SQL PostgreSQL
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [capitalEntries, setCapitalEntries] = useState<CapitalEntry[]>([]);
  const [partnerLedger, setPartnerLedger] = useState<PartnerLedgerSummary | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [inspectedInvoice, setInspectedInvoice] = useState<Invoice | null>(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState<number | null>(null);

  const handleActorChange = useCallback((next: StoreActor) => {
    setActiveActor(next);
    setActiveActorState(next);
  }, []);

  function handleUnlockPin(e: FormEvent) {
    e.preventDefault();
    const cfg = getPinLockConfig();
    if (pinInput.trim() === cfg.pin) {
      setPinLocked(false);
      setPinInput('');
      setPinError(null);
    } else {
      setPinError('Incorrect store PIN.');
    }
  }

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
      const [dash, prods, custs, sups, purchs, exps, caps, pLedger, invs] = await Promise.all([
        apiFetch<DashboardData>('/api/dashboard'),
        apiFetch<Product[]>('/api/products'),
        apiFetch<Customer[]>('/api/customers'),
        apiFetch<Supplier[]>('/api/suppliers'),
        apiFetch<Purchase[]>('/api/purchases'),
        apiFetch<Expense[]>('/api/expenses'),
        apiFetch<CapitalEntry[]>('/api/capital'),
        apiFetch<PartnerLedgerSummary>('/api/partner-ledger'),
        apiFetch<Invoice[]>('/api/invoices?limit=1000'),
      ]);
      setDashboard(dash);
      setProducts(prods);
      setCustomers(custs);
      setSuppliers(sups);
      setPurchases(purchs);
      setExpenses(exps);
      setCapitalEntries(caps);
      setPartnerLedger(pLedger);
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
          setPinLocked(false);
        }}
      />
    );
  }

  if (pinLocked && pinLockEnabled) {
    return (
      <div className="min-h-screen bg-[var(--pg-bg)] text-[var(--pg-text)] flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlockPin}
          className="w-full max-w-sm bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--pg-accent-soft)] flex items-center justify-center text-[var(--pg-accent-text)]">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-base font-bold text-[var(--pg-text)]">
                Store Screen Locked
              </h1>
              <p className="text-xs text-[var(--pg-muted)]">
                Signed in as {currentUser.name}
              </p>
            </div>
          </div>

          {pinError && (
            <div
              role="alert"
              className="px-3 py-2 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs"
            >
              {pinError}
            </div>
          )}

          <div>
            <label htmlFor="unlock-pin" className="block text-xs text-[var(--pg-text-2)] mb-1">
              Enter Store PIN
            </label>
            <input
              id="unlock-pin"
              type="password"
              inputMode="numeric"
              autoFocus
              required
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="••••"
              className="w-full px-3 py-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-center text-lg tracking-widest text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold"
          >
            Unlock Store
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
          >
            Logout Instead
          </button>
        </form>
      </div>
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

          <div className="pt-2 border-t border-[var(--pg-border)] space-y-2">
            <label htmlFor="mob-actor" className="block text-[11px] font-medium text-[var(--pg-muted)]">
              Active Partner / Billing Staff
            </label>
            <select
              id="mob-actor"
              value={activeActor}
              onChange={(e) => handleActorChange(e.target.value as StoreActor)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)]"
            >
              {STORE_ACTORS.map((actor) => (
                <option key={actor} value={actor}>
                  {actor}
                </option>
              ))}
            </select>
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
        <div className="hidden lg:flex items-center justify-between px-8 py-3 border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)]/60 gap-4">
          <div className="text-xs text-[var(--pg-muted)]">
            Signed in as{' '}
            <span className="font-semibold text-[var(--pg-text)]">{currentUser.name}</span>
            <span className="ml-2 px-2 py-0.5 rounded bg-[var(--pg-accent-soft)] text-[var(--pg-accent-text)] font-medium capitalize">
              {currentUser.role}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="desktop-actor" className="text-[var(--pg-muted)] whitespace-nowrap">
                Acting Partner:
              </label>
              <select
                id="desktop-actor"
                value={activeActor}
                onChange={(e) => handleActorChange(e.target.value as StoreActor)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] text-xs font-medium text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
              >
                {STORE_ACTORS.map((actor) => (
                  <option key={actor} value={actor}>
                    {actor}
                  </option>
                ))}
              </select>
            </div>
            {pinLockEnabled && (
              <button
                type="button"
                onClick={() => setPinLocked(true)}
                className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-xs font-medium text-[var(--pg-text-2)] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5 text-[var(--pg-accent-text)]" />
                Lock
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-xs font-medium text-[var(--pg-text-2)] hover:text-[var(--pg-danger)] flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout / Switch Login
            </button>
          </div>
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
              onEditInvoice={(id) => setEditingInvoiceId(id)}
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
              onEditInvoice={(id) => setEditingInvoiceId(id)}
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
              onEditInvoice={(id) => setEditingInvoiceId(id)}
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

          {activeTab === 'partners' && (
            <PartnersSetupView
              partnerLedger={partnerLedger}
              userRole={currentUser.role}
              onRefresh={refreshAllStoreData}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              userRole={currentUser.role}
              invoices={invoices}
              products={products}
              customers={customers}
              purchases={purchases}
              expenses={expenses}
              suppliers={suppliers}
              partnerLedger={partnerLedger}
              onInspectInvoice={handleInspectInvoice}
              onEditInvoice={(id) => setEditingInvoiceId(id)}
              onRefresh={refreshAllStoreData}
              onPinConfigChanged={(enabled) => setPinLockEnabled(enabled)}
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
          onEdit={() => {
            const id = inspectedInvoice.id;
            setInspectedInvoice(null);
            setEditingInvoiceId(id);
          }}
          onDeleted={() => {
            setInspectedInvoice(null);
            refreshAllStoreData();
          }}
        />
      )}

      {editingInvoiceId !== null && (
        <InvoiceEditModal
          invoiceId={editingInvoiceId}
          products={products}
          customers={customers}
          onClose={() => setEditingInvoiceId(null)}
          onSaved={(updated) => {
            setEditingInvoiceId(null);
            setInspectedInvoice(updated);
            refreshAllStoreData();
          }}
        />
      )}
    </div>
  );
}

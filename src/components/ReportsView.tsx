import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Lock,
  Search,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AuthUser,
  Customer,
  Expense,
  Invoice,
  PartnerLedgerSummary,
  Product,
  Purchase,
  Supplier,
  UserRole,
} from '../types/store';
import {
  apiFetch,
  downloadAuthorizedFile,
  getPinLockConfig,
  setPinLockConfig,
} from '../utils/api';
import {
  parseAndValidateBackup,
  type BackupRestoreResult,
} from '../utils/backupValidation';
import { formatINR } from '../utils/billingMath';
import {
  downloadMultiSheetWorkbook,
  downloadReportExcel,
  downloadReportPdf,
  downloadSalesCsv,
} from '../utils/exportUtils';

interface ReportsViewProps {
  userRole: UserRole;
  invoices?: Invoice[];
  products?: Product[];
  customers?: Customer[];
  purchases?: Purchase[];
  expenses?: Expense[];
  suppliers?: Supplier[];
  partnerLedger?: PartnerLedgerSummary | null;
  onInspectInvoice?: (invoiceId: number) => void;
  onEditInvoice?: (invoiceId: number) => void;
  onRefresh?: () => void;
  onPinConfigChanged?: (enabled: boolean) => void;
}

const REPORT_TABS = [
  { key: 'daily', label: 'Daily Sales' },
  { key: 'weekly', label: 'Weekly Sales' },
  { key: 'monthly', label: 'Monthly Sales' },
  { key: 'yearly', label: 'Yearly Sales' },
  { key: 'bills', label: 'All Invoices' },
  { key: 'products', label: 'Product-wise Sales' },
  { key: 'pnl', label: 'Profit & Loss' },
  { key: 'stock', label: 'Stock Report' },
  { key: 'gst', label: 'GST Report' },
  { key: 'expenses', label: 'Expense Report' },
] as const;

type ReportKey = (typeof REPORT_TABS)[number]['key'];

export function ReportsView({
  userRole,
  invoices = [],
  products = [],
  customers = [],
  purchases = [],
  expenses = [],
  suppliers = [],
  partnerLedger = null,
  onInspectInvoice,
  onEditInvoice,
  onRefresh,
  onPinConfigChanged,
}: ReportsViewProps) {
  const [activeReport, setActiveReport] = useState<ReportKey>('daily');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [billSearch, setBillSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingInvoiceId, setDeletingInvoiceId] = useState<number | null>(null);
  const [rows, setRows] = useState<Array<Record<string, string | number>>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  // PIN Lock Settings
  const [pinEnabled, setPinEnabled] = useState(() => getPinLockConfig().enabled);
  const [pinCode, setPinCode] = useState(() => getPinLockConfig().pin);
  const [pinSavedMsg, setPinSavedMsg] = useState(false);

  // Admin: Staff & RBAC management
  const [storeUsers, setStoreUsers] = useState<AuthUser[]>([]);
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'staff' | 'admin'>('staff');
  const [savingStaff, setSavingStaff] = useState(false);

  const loadReport = useCallback(async () => {
    if (activeReport === 'bills') {
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ type: activeReport });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const res = await apiFetch<{
        reportType: string;
        rows: Array<Record<string, string | number>>;
      }>(`/api/reports?${params.toString()}`);
      setRows(res.rows || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report.');
    } finally {
      setLoading(false);
    }
  }, [activeReport, fromDate, toDate]);

  const filteredBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    return invoices.filter((inv) => {
      const dateStr = new Date(inv.createdAt).toISOString().slice(0, 10);
      if (fromDate && dateStr < fromDate) return false;
      if (toDate && dateStr > toDate) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerMobile.toLowerCase().includes(q) ||
        (inv.customerAddress || '').toLowerCase().includes(q)
      );
    });
  }, [invoices, billSearch, fromDate, toDate]);

  async function handleDeleteInvoice(invId: number) {
    setDeletingInvoiceId(invId);
    setError(null);
    try {
      await apiFetch(`/api/invoices/${invId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete invoice.');
      setConfirmDeleteId(null);
    } finally {
      setDeletingInvoiceId(null);
    }
  }

  const loadUsers = useCallback(async () => {
    if (userRole !== 'admin') return;
    try {
      const list = await apiFetch<AuthUser[]>('/api/users');
      setStoreUsers(list);
    } catch {
      // ignore if forbidden
    }
  }, [userRole]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const activeExportCount = activeReport === 'bills' ? filteredBills.length : rows.length;

  function formatCell(col: string, val: string | number): string {
    if (typeof val === 'number') {
      if (
        col.toLowerCase().includes('count') ||
        col.toLowerCase().includes('units') ||
        col === 'quantity' ||
        col === 'id' ||
        col === 'productId'
      ) {
        return String(val);
      }
      return formatINR(val);
    }
    return String(val ?? '');
  }

  function formatHeader(col: string): string {
    return col
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (s) => s.toUpperCase())
      .replace(/\bGst\b/g, 'GST')
      .replace(/\bCogs\b/g, 'COGS')
      .replace(/\bId\b/g, 'ID')
      .trim();
  }

  function handleExportPdf() {
    if (activeReport === 'bills') {
      if (filteredBills.length === 0) return;
      downloadReportPdf(
        'All Invoices',
        ['Invoice #', 'Date', 'Customer', 'Mobile', 'Delivery Address', 'Mode', 'Total', 'Due'],
        filteredBills.map((inv) => [
          inv.invoiceNumber,
          new Date(inv.createdAt).toLocaleDateString('en-IN'),
          inv.customerName,
          inv.customerMobile || '-',
          inv.customerAddress || '-',
          inv.paymentMethod,
          formatINR(inv.totalAmount),
          formatINR(inv.balanceDue),
        ]),
        'powergain-all-invoices.pdf'
      );
      return;
    }
    if (rows.length === 0) return;
    const label =
      REPORT_TABS.find((t) => t.key === activeReport)?.label || 'Report';
    const headers = columns.map(formatHeader);
    const body = rows.map((r) => columns.map((c) => formatCell(c, r[c])));
    downloadReportPdf(
      label,
      headers,
      body,
      `powergain-${activeReport}-report.pdf`
    );
  }

  function handleExportExcel() {
    if (activeReport === 'bills') {
      if (filteredBills.length === 0) return;
      downloadReportExcel(
        'All Invoices',
        'powergain-all-invoices.xlsx',
        filteredBills.map((inv) => ({
          InvoiceNumber: inv.invoiceNumber,
          Date: new Date(inv.createdAt).toLocaleDateString('en-IN'),
          CustomerName: inv.customerName,
          CustomerMobile: inv.customerMobile || '',
          DeliveryAddress: inv.customerAddress || '',
          PaymentMode: inv.paymentMethod,
          TotalAmount: Number(inv.totalAmount) || 0,
          PaidAmount: Number(inv.paidAmount) || 0,
          BalanceDue: Number(inv.balanceDue) || 0,
        }))
      );
      return;
    }
    if (rows.length === 0) return;
    const label =
      REPORT_TABS.find((t) => t.key === activeReport)?.label || 'Report';
    downloadReportExcel(
      label,
      `powergain-${activeReport}-report.xlsx`,
      rows
    );
  }

  function handleFullWorkbookExport() {
    downloadMultiSheetWorkbook(
      `powergain-full-store-${new Date().toISOString().slice(0, 10)}.xlsx`,
      [
        {
          name: 'Inventory',
          rows: products.map((p) => ({
            Name: p.name,
            Brand: p.brand,
            Category: p.category,
            MRP: Number(p.mrp) || 0,
            PurchaseRate: Number(p.purchasePrice) || 0,
            SellingPrice: Number(p.sellingPrice) || 0,
            Purchased: p.totalPurchasedQty ?? p.quantity,
            Sold: p.totalSoldQty ?? 0,
            ClosingStock: p.quantity,
            StockValue:
              p.stockValue ?? p.quantity * (Number(p.purchasePrice) || 0),
          })),
        },
        {
          name: 'Sales Invoices',
          rows: invoices.map((inv) => ({
            InvoiceNumber: inv.invoiceNumber,
            Date: new Date(inv.createdAt).toISOString().slice(0, 10),
            Customer: inv.customerName,
            CustomerType: inv.customerType || 'Retail',
            Mobile: inv.customerMobile,
            Mode: inv.paymentMethod,
            Total: Number(inv.totalAmount) || 0,
            Paid: Number(inv.paidAmount) || 0,
            Due: Number(inv.balanceDue) || 0,
            BilledBy: inv.actorName || inv.createdByUid || '',
          })),
        },
        {
          name: 'Purchases',
          rows: purchases.map((po) => ({
            PONumber: po.purchaseNumber,
            Date: po.purchaseDate,
            Supplier: po.supplierName,
            EntryType: po.entryType || 'paid',
            Total: Number(po.totalAmount) || 0,
            Paid: Number(po.paidAmount) || 0,
            Status: po.paymentStatus,
            LoggedBy: po.actorName || '',
          })),
        },
        {
          name: 'Expenses',
          rows: expenses.map((e) => ({
            Date: e.expenseDate,
            Title: e.title,
            Category: e.category,
            PaidBy: e.paidBy || 'Store',
            Method: e.paymentMethod,
            Amount: Number(e.amount) || 0,
            LoggedBy: e.actorName || e.createdByUid || '',
          })),
        },
        {
          name: 'Customers Udhaar',
          rows: customers.map((c) => ({
            Name: c.name,
            Type: c.customerType || 'Retail',
            Mobile: c.mobile,
            Address: c.address,
            TotalPurchases: Number(c.totalPurchases) || 0,
            OutstandingBalance: Number(c.outstandingBalance) || 0,
          })),
        },
        {
          name: 'Suppliers',
          rows: suppliers.map((s) => ({
            Name: s.name,
            Mobile: s.mobile,
            TotalPurchased: Number(s.totalPurchased) || 0,
            TotalPaid: Number(s.totalPaid) || 0,
            BalancePayable: Number(s.balancePayable) || 0,
          })),
        },
        {
          name: 'Partners Capital',
          rows: (partnerLedger?.rows || []).map((r) => ({
            Partner: r.partnerName,
            Target: r.targetCapital,
            SecurityShare: r.securityDepositShare,
            SetupPaid: r.setupExpensesPaid,
            CashMaterialPaid: r.cashMaterialPaid,
            TransferNet: r.internalTransferNet,
            NetContributed: r.netContributed,
            PendingPayable: r.pendingPayable,
          })),
        },
      ]
    );
  }

  function handleSavePinSettings(e: FormEvent) {
    e.preventDefault();
    const cleanPin = pinCode.trim();
    if (pinEnabled && cleanPin.length < 4) {
      setError('PIN must be at least 4 digits to enable Screen Lock.');
      return;
    }
    setPinLockConfig({ enabled: pinEnabled, pin: cleanPin || '1111' });
    onPinConfigChanged?.(pinEnabled);
    setPinSavedMsg(true);
    setTimeout(() => setPinSavedMsg(false), 3000);
  }

  async function handleBackupDownload() {
    try {
      await downloadAuthorizedFile(
        '/api/backup/export',
        `powergain-backup-${new Date().toISOString().slice(0, 10)}.json`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup download failed.');
    }
  }

  async function handleBackupRestoreFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setRestoreSuccess(null);
    setRestoringBackup(true);

    try {
      const rawText = await file.text();
      const parsed = parseAndValidateBackup(rawText);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }

      const result = await apiFetch<BackupRestoreResult>('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      });

      const totalNew =
        result.productsRestored +
        result.customersRestored +
        result.suppliersRestored +
        result.purchasesRestored +
        result.invoicesRestored +
        result.paymentsRestored +
        result.expensesRestored;

      setRestoreSuccess(
        totalNew === 0 && result.skippedDuplicates === 0
          ? 'Backup file verified (0 store records in snapshot).'
          : `Restore complete: ${result.productsRestored} products, ${result.customersRestored} customers, ${result.invoicesRestored} bills, ${result.purchasesRestored} purchases, ${result.suppliersRestored} suppliers, ${result.paymentsRestored} payments, ${result.expensesRestored} expenses restored (${result.skippedDuplicates} already present skipped).`
      );

      loadReport();
      onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore database backup.');
    } finally {
      setRestoringBackup(false);
    }
  }

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    setSavingStaff(true);
    setError(null);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name: staffName,
          username: staffUsername,
          email: staffEmail,
          password: staffPassword,
          role: staffRole,
        }),
      });
      setShowStaffModal(false);
      setStaffName('');
      setStaffUsername('');
      setStaffEmail('');
      setStaffPassword('');
      loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setSavingStaff(false);
    }
  }

  async function toggleUserActive(u: AuthUser) {
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Business Reports &amp; Exports
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            Sales, Product Performance, P&amp;L, GST, Stock &amp; Expense analytics in PDF and Excel
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={invoices.length === 0}
            onClick={() =>
              downloadSalesCsv(
                `powergain-sales-${new Date().toISOString().slice(0, 10)}.csv`,
                invoices
              )
            }
            className="px-3.5 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] disabled:opacity-40 text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[var(--pg-accent-text)]" />
            Sales CSV
          </button>
          <button
            type="button"
            onClick={handleFullWorkbookExport}
            className="px-3.5 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--pg-accent-text)]" />
            Full Store Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={activeExportCount === 0}
            onClick={handleExportPdf}
            className="px-3.5 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] disabled:opacity-40 text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-[var(--pg-accent-text)]" />
            Export PDF
          </button>
          <button
            type="button"
            disabled={activeExportCount === 0}
            onClick={handleExportExcel}
            className="px-3.5 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] disabled:opacity-40 text-xs font-semibold text-[var(--pg-accent-fg)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Tab (.xlsx)
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs flex items-center justify-between"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Report Type Tabs + Date Range */}
      <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {REPORT_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveReport(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeReport === tab.key
                  ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                  : 'bg-[var(--pg-surface-alt)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)] border border-[var(--pg-border)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label htmlFor="rep-from" className="block text-[var(--pg-muted)] mb-1">
              From Date
            </label>
            <input
              id="rep-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
            />
          </div>
          <div>
            <label htmlFor="rep-to" className="block text-[var(--pg-muted)] mb-1">
              To Date
            </label>
            <input
              id="rep-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
            />
          </div>
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
            >
              Reset Dates
            </button>
          )}
          {activeReport === 'bills' && (
            <div className="relative flex-1 min-w-[200px] max-w-xs ml-auto">
              <Search className="w-3.5 h-3.5 text-[var(--pg-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search invoices"
                value={billSearch}
                onChange={(e) => setBillSearch(e.target.value)}
                placeholder="Search invoice #, customer, address..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>
          )}
        </div>
      </div>

      {/* Report Data Table */}
      <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
        <div className="overflow-x-auto">
          {activeReport === 'bills' ? (
            filteredBills.length === 0 ? (
              <div className="p-12 text-center text-xs text-[var(--pg-muted)]">
                No invoices match the selected filters.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                    <th className="py-3 px-4 font-medium">Invoice #</th>
                    <th className="py-3 px-3 font-medium">Date</th>
                    <th className="py-3 px-3 font-medium">Customer &amp; Delivery</th>
                    <th className="py-3 px-3 font-medium">Mode / Billed By</th>
                    <th className="py-3 px-3 font-medium text-right">Total</th>
                    <th className="py-3 px-3 font-medium text-right">Due</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pg-border)]">
                  {filteredBills.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[var(--pg-hover)]">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[var(--pg-accent-text)] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectInvoice?.(inv.id)}
                          className="hover:underline text-left"
                        >
                          {inv.invoiceNumber}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[var(--pg-muted)] whitespace-nowrap">
                        {new Date(inv.createdAt).toLocaleDateString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-text)]">
                        <div className="font-medium">
                          {inv.customerName}
                          {inv.customerMobile ? (
                            <span className="ml-2 font-mono text-[11px] text-[var(--pg-muted)]">
                              {inv.customerMobile}
                            </span>
                          ) : null}
                        </div>
                        {inv.customerAddress && inv.customerAddress.trim() !== '' && (
                          <div className="text-[11px] text-[var(--pg-muted)] truncate max-w-xs">
                            Delivery: {inv.customerAddress}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-text-2)] whitespace-nowrap">
                        <div>{inv.paymentMethod}</div>
                        {inv.actorName && (
                          <div className="text-[10px] text-[var(--pg-muted)]">
                            {inv.actorName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--pg-text)] tabular-nums whitespace-nowrap">
                        {formatINR(inv.totalAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[var(--pg-warn)] tabular-nums whitespace-nowrap">
                        {formatINR(inv.balanceDue)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === inv.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingInvoiceId === inv.id}
                              onClick={() => handleDeleteInvoice(inv.id)}
                              className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                            >
                              {deletingInvoiceId === inv.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-muted)]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            {onEditInvoice && (
                              <button
                                type="button"
                                onClick={() => onEditInvoice(inv.id)}
                                aria-label={`Edit invoice ${inv.invoiceNumber}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-text-2)] font-medium"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(inv.id)}
                              aria-label={`Delete invoice ${inv.invoiceNumber}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-danger)] font-medium"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : loading ? (
            <div className="p-12 text-center text-xs text-[var(--pg-muted)]">
              Generating report from PostgreSQL...
            </div>
          ) : rows.length === 0 ? (
            <div className="p-12 text-center text-xs text-[var(--pg-muted)]">
              No records available for the selected report &amp; date range.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                  {columns.map((col) => (
                    <th key={col} className="py-3 px-4 font-medium whitespace-nowrap">
                      {formatHeader(col)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)]">
                {rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-[var(--pg-hover)]">
                    {columns.map((col) => (
                      <td
                        key={col}
                        className={`py-2.5 px-4 whitespace-nowrap ${
                          typeof r[col] === 'number'
                            ? 'font-mono tabular-nums text-[var(--pg-text)]'
                            : 'text-[var(--pg-text-2)]'
                        }`}
                      >
                        {formatCell(col, r[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Admin-only Store Administration: Staff Access & Database Backup */}
      {userRole === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
          <div className="lg:col-span-7 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[var(--pg-accent-text)] shrink-0" />
                <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                  Staff &amp; Role Management
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowStaffModal(true)}
                className="px-3 py-1.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Staff Login
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--pg-border)] text-[var(--pg-muted)]">
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="py-2 px-3 font-medium">Username / Email</th>
                    <th className="py-2 px-3 font-medium">Role</th>
                    <th className="py-2 pl-3 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pg-border)]">
                  {storeUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--pg-text)]">
                        {u.name}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-muted)] font-mono">
                        {u.username || u.email}
                      </td>
                      <td className="py-2.5 px-3 capitalize text-[var(--pg-accent-text)] font-medium">
                        {u.role}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleUserActive(u)}
                          className={`text-xs font-medium ${
                            u.isActive ? 'text-[var(--pg-positive)]' : 'text-[var(--pg-danger)]'
                          } hover:underline`}
                        >
                          {u.isActive ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[var(--pg-accent-text)]" />
                <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                  PostgreSQL Backup &amp; Recovery
                </h2>
              </div>
              <p className="text-xs text-[var(--pg-muted)] leading-relaxed">
                Download a complete JSON snapshot of products, customers, bills,
                purchases, suppliers, and expenses. Anytime in the future, upload that
                .json file here to safely restore missing records without duplicates.
              </p>
              {restoreSuccess && (
                <div
                  role="status"
                  className="px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border-strong)] text-[var(--pg-positive)] text-xs flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="flex-1">{restoreSuccess}</span>
                  <button
                    type="button"
                    onClick={() => setRestoreSuccess(null)}
                    aria-label="Dismiss restore message"
                    className="text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleBackupDownload}
                className="w-full py-2.5 px-4 rounded-lg bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-semibold text-[var(--pg-text)] flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4 text-[var(--pg-accent-text)]" />
                Download Full Database Backup (.json)
              </button>

              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleBackupRestoreFile}
                className="hidden"
                aria-label="Upload JSON backup file"
              />
              <button
                type="button"
                disabled={restoringBackup}
                onClick={() => restoreInputRef.current?.click()}
                className="w-full py-2.5 px-4 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--pg-accent-fg)] flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4" />
                {restoringBackup ? 'Restoring Backup...' : 'Restore Backup (.json)'}
              </button>
            </div>
          </div>

          {/* Optional Quick PIN Lock Settings */}
          <form
            onSubmit={handleSavePinSettings}
            className="lg:col-span-12 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] flex flex-wrap items-end justify-between gap-4 text-xs"
          >
            <div className="space-y-1 max-w-md">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[var(--pg-accent-text)]" />
                <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                  Quick Screen PIN Lock (Optional)
                </h2>
              </div>
              <p className="text-[var(--pg-muted)]">
                Enable an optional 4-digit counter lock screen on this browser without signing out of your cloud session.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 cursor-pointer text-[var(--pg-text-2)]">
                <input
                  type="checkbox"
                  checked={pinEnabled}
                  onChange={(e) => setPinEnabled(e.target.checked)}
                  className="rounded border-[var(--pg-border-strong)] accent-[var(--pg-accent)]"
                />
                <span>Enable PIN Lock</span>
              </label>

              <div>
                <label htmlFor="pin-code-set" className="sr-only">
                  4-digit PIN
                </label>
                <input
                  id="pin-code-set"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                  placeholder="PIN (e.g. 1111)"
                  className="w-32 px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-center text-[var(--pg-text)]"
                />
              </div>

              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold whitespace-nowrap"
              >
                {pinSavedMsg ? 'PIN Saved' : 'Save PIN Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Staff Account Modal */}
      {showStaffModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Staff Login"
        >
          <form
            onSubmit={handleCreateStaff}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Create Staff / Admin Login
              </h2>
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                aria-label="Close staff modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)] hover:text-[var(--pg-text)]" />
              </button>
            </div>
            <div>
              <label htmlFor="st-name" className="block text-[var(--pg-text-2)] mb-1">
                Full Name
              </label>
              <input
                id="st-name"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="st-user" className="block text-[var(--pg-text-2)] mb-1">
                  Username
                </label>
                <input
                  id="st-user"
                  required
                  minLength={3}
                  value={staffUsername}
                  onChange={(e) => setStaffUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="st-role" className="block text-[var(--pg-text-2)] mb-1">
                  Role
                </label>
                <select
                  id="st-role"
                  value={staffRole}
                  onChange={(e) =>
                    setStaffRole(e.target.value as 'staff' | 'admin')
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  <option value="staff">Staff (POS &amp; Stock)</option>
                  <option value="admin">Admin (Full Access)</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="st-email" className="block text-[var(--pg-text-2)] mb-1">
                Email (optional)
              </label>
              <input
                id="st-email"
                type="email"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div>
              <label htmlFor="st-pass" className="block text-[var(--pg-text-2)] mb-1">
                Password (min 6 characters)
              </label>
              <input
                id="st-pass"
                type="password"
                required
                minLength={6}
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStaff}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingStaff ? 'Creating...' : 'Create Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

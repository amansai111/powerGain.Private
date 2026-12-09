import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  IndianRupee,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Customer,
  CustomerPayment,
  CustomerType,
  Invoice,
  UserRole,
} from '../types/store';
import { apiFetch } from '../utils/api';
import { buildWhatsAppUdhaarReminder, formatINR } from '../utils/billingMath';
import {
  downloadCustomerImportTemplate,
  parseCustomerExcelRows,
  readSpreadsheetFile,
  type ExcelParseError,
  type ParsedCustomerRow,
} from '../utils/excelImport';

interface CustomersViewProps {
  customers: Customer[];
  userRole?: UserRole;
  onRefresh: () => void;
  onInspectInvoice: (invoiceId: number) => void;
  onEditInvoice?: (invoiceId: number) => void;
}

export function CustomersView({
  customers,
  userRole: _userRole,
  onRefresh,
  onInspectInvoice,
  onEditInvoice,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [udhaarOnly, setUdhaarOnly] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [customerType, setCustomerType] = useState<CustomerType>('Retail');
  const [outstandingBalanceInput, setOutstandingBalanceInput] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Excel Import State
  const [importOpen, setImportOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedCustomerRow[]>([]);
  const [parseErrors, setParseErrors] = useState<ExcelParseError[]>([]);
  const [importMode, setImportMode] = useState<'upsert' | 'skip'>('upsert');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    insertedCount: number;
    updatedCount: number;
    skippedCount: number;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Customer Ledger Drawer
  const [ledgerData, setLedgerData] = useState<{
    customer: Customer;
    invoices: Invoice[];
    payments: CustomerPayment[];
  } | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [recordingPay, setRecordingPay] = useState(false);
  const [confirmDeleteInvId, setConfirmDeleteInvId] = useState<number | null>(null);
  const [deletingInvId, setDeletingInvId] = useState<number | null>(null);
  const [confirmDeleteCustId, setConfirmDeleteCustId] = useState<number | null>(null);
  const [deletingCustId, setDeletingCustId] = useState<number | null>(null);

  const udhaarStats = useMemo(() => {
    let count = 0;
    let total = 0;
    for (const c of customers) {
      const due = parseFloat(c.outstandingBalance) || 0;
      if (due > 0) {
        count += 1;
        total += due;
      }
    }
    return { count, total };
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (udhaarOnly && (parseFloat(c.outstandingBalance) || 0) <= 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    });
  }, [customers, search, udhaarOnly]);

  function handleSendWhatsAppReminder(c: Customer) {
    const text = buildWhatsAppUdhaarReminder({
      customerName: c.name,
      outstandingBalance: c.outstandingBalance,
    });
    const cleanPhone = c.mobile.replace(/\D/g, '');
    const phonePrefix =
      cleanPhone.length === 10
        ? `91${cleanPhone}`
        : cleanPhone.length >= 11
          ? cleanPhone
          : '';
    const waUrl = phonePrefix
      ? `https://wa.me/${phonePrefix}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    const a = document.createElement('a');
    a.href = waUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function openImportModal() {
    setImportFileName('');
    setParsedRows([]);
    setParseErrors([]);
    setImportResult(null);
    setImportError(null);
    setImportMode('upsert');
    setImportOpen(true);
  }

  async function handleExcelFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setImportResult(null);
    setImportError(null);
    if (!file) return;

    setImportFileName(file.name);
    try {
      const rawRows = await readSpreadsheetFile(file);
      if (rawRows.length === 0) {
        setParsedRows([]);
        setParseErrors([]);
        setImportError('The selected spreadsheet has no data rows.');
        return;
      }
      const { validRows, errors } = parseCustomerExcelRows(rawRows);
      setParsedRows(validRows);
      setParseErrors(errors);
      if (validRows.length === 0 && errors.length > 0) {
        setImportError('No valid customer rows found. Check the columns or download the sample template.');
      }
    } catch (err) {
      setParsedRows([]);
      setParseErrors([]);
      setImportError(
        err instanceof Error ? err.message : 'Could not read Excel/CSV file.'
      );
    }
  }

  async function handleConfirmImport() {
    if (parsedRows.length === 0) return;
    setImporting(true);
    setImportError(null);
    try {
      const result = await apiFetch<{
        insertedCount: number;
        updatedCount: number;
        skippedCount: number;
      }>('/api/customers/import', {
        method: 'POST',
        body: JSON.stringify({
          rows: parsedRows,
          mode: importMode,
        }),
      });
      setImportResult(result);
      onRefresh();
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to import customers.'
      );
    } finally {
      setImporting(false);
    }
  }

  function openAddCustomerModal() {
    setEditingCustomer(null);
    setName('');
    setMobile('');
    setAddress('');
    setCustomerType('Retail');
    setOutstandingBalanceInput('0');
    setShowAdd(true);
  }

  function openEditCustomerModal(c: Customer) {
    setEditingCustomer(c);
    setName(c.name);
    setMobile(c.mobile);
    setAddress(c.address || '');
    setCustomerType(c.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail');
    setOutstandingBalanceInput(String(Number(c.outstandingBalance || 0)));
    setShowAdd(true);
  }

  async function handleSaveCustomer(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editingCustomer) {
        const updated = await apiFetch<Customer>(`/api/customers/${editingCustomer.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name,
            mobile,
            address,
            customerType,
            outstandingBalance: Number(outstandingBalanceInput) || 0,
          }),
        });
        if (ledgerData?.customer.id === editingCustomer.id) {
          setLedgerData((prev) => (prev ? { ...prev, customer: updated } : null));
        }
      } else {
        await apiFetch('/api/customers', {
          method: 'POST',
          body: JSON.stringify({ name, mobile, address, customerType }),
        });
      }
      setShowAdd(false);
      setEditingCustomer(null);
      setName('');
      setMobile('');
      setAddress('');
      setCustomerType('Retail');
      setOutstandingBalanceInput('0');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  }

  async function openLedger(customerId: number) {
    setError(null);
    try {
      const data = await apiFetch<{
        customer: Customer;
        invoices: Invoice[];
        payments: CustomerPayment[];
      }>(`/api/customers/${customerId}/ledger`);
      setLedgerData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load customer ledger.');
    }
  }

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    if (!ledgerData) return;
    setRecordingPay(true);
    setError(null);
    try {
      await apiFetch(`/api/customers/${ledgerData.customer.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          paymentMethod: payMethod,
          notes: payNotes,
        }),
      });
      setPayAmount('');
      setPayNotes('');
      await openLedger(ledgerData.customer.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setRecordingPay(false);
    }
  }

  async function handleDeleteLedgerInvoice(invId: number) {
    if (!ledgerData) return;
    setDeletingInvId(invId);
    setError(null);
    try {
      await apiFetch(`/api/invoices/${invId}`, { method: 'DELETE' });
      setConfirmDeleteInvId(null);
      await openLedger(ledgerData.customer.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete invoice.');
      setConfirmDeleteInvId(null);
    } finally {
      setDeletingInvId(null);
    }
  }

  async function handleDeleteCustomer(custId: number) {
    setDeletingCustId(custId);
    setError(null);
    try {
      await apiFetch(`/api/customers/${custId}`, { method: 'DELETE' });
      setConfirmDeleteCustId(null);
      if (ledgerData?.customer.id === custId) {
        setLedgerData(null);
      }
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete customer.');
      setConfirmDeleteCustId(null);
    } finally {
      setDeletingCustId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Customers &amp; Credit Ledger
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            Track member purchases, outstanding dues &amp; Excel customer imports
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openImportModal}
            className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-[var(--pg-text)] text-xs sm:text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-[var(--pg-accent-text)]" />
            Import Excel
          </button>
          <button
            type="button"
            onClick={openAddCustomerModal}
            className="px-4 py-2.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Customer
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

      <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-[var(--pg-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search customers"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer name, mobile, or area..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs sm:text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--pg-surface-alt)] rounded-lg border border-[var(--pg-border)]">
          <button
            type="button"
            onClick={() => setUdhaarOnly(false)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              !udhaarOnly
                ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
            }`}
          >
            All Customers ({customers.length})
          </button>
          <button
            type="button"
            onClick={() => setUdhaarOnly(true)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              udhaarOnly
                ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
            }`}
          >
            Pending Udhaar ({udhaarStats.count} · {formatINR(udhaarStats.total)})
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                <th className="py-3 px-4 font-medium">Customer Name</th>
                <th className="py-3 px-3 font-medium">Mobile</th>
                <th className="py-3 px-3 font-medium">Address</th>
                <th className="py-3 px-3 font-medium text-right">Total Purchases</th>
                <th className="py-3 px-3 font-medium text-right">Outstanding</th>
                <th className="py-3 px-4 font-medium text-right">History &amp; Reminder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pg-border)]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[var(--pg-muted)]">
                    No customers found. Add a customer manually or import via Excel.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const due = parseFloat(c.outstandingBalance);
                  return (
                    <tr key={c.id} className="hover:bg-[var(--pg-hover)] transition-colors">
                      <td className="py-3 px-4 font-medium text-[var(--pg-text)]">
                        <div>
                          {c.name}
                          {c.customerType === 'Gym Trainer' && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-[var(--pg-accent-soft)] text-[var(--pg-accent-text)] text-[10px] font-medium">
                              Gym Trainer
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[var(--pg-text-2)]">{c.mobile}</td>
                      <td className="py-3 px-3 text-[var(--pg-muted)]">{c.address || 'Guwahati'}</td>
                      <td className="py-3 px-3 text-right font-mono text-[var(--pg-text)] tabular-nums">
                        {formatINR(c.totalPurchases)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                          due > 0 ? 'text-[var(--pg-warn)]' : 'text-[var(--pg-positive)]'
                        }`}
                      >
                        {formatINR(due)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {due > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSendWhatsAppReminder(c)}
                              aria-label={`Send WhatsApp Udhaar reminder to ${c.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--pg-accent-soft)] hover:opacity-90 border border-[var(--pg-accent)]/40 text-xs font-medium text-[var(--pg-accent-text)]"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Remind
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openLedger(c.id)}
                            aria-label={`View ledger for ${c.name}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Ledger
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCustomerModal(c)}
                            aria-label={`Edit customer ${c.name}`}
                            className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteCustId === c.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingCustId === c.id}
                                onClick={() => handleDeleteCustomer(c.id)}
                                className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                              >
                                {deletingCustId === c.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCustId(null)}
                                className="px-1.5 py-1 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-muted)]"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCustId(c.id)}
                              aria-label={`Delete customer ${c.name}`}
                              className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Import Customers from Excel Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Import Customers from Excel"
        >
          <div className="w-full max-w-2xl bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 text-xs my-auto shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--pg-border)]">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[var(--pg-accent-text)]" />
                <h2 className="font-display text-lg font-semibold text-[var(--pg-text)]">
                  Import Customers from Excel (.xlsx / .xls / .csv)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Close Excel customer import modal"
                className="text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)]">
              <div className="text-[var(--pg-text-2)]">
                Upload an Excel or CSV sheet with Customer Name, Mobile Number, Address, and optional Outstanding Balance.
              </div>
              <button
                type="button"
                onClick={downloadCustomerImportTemplate}
                className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-[var(--pg-accent-text)] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sample Template (.xlsx)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                htmlFor="customer-excel-upload"
                className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-lg border border-dashed border-[var(--pg-border-strong)] hover:border-[var(--pg-accent)] bg-[var(--pg-surface-alt)] cursor-pointer text-center transition-colors"
              >
                <Upload className="w-5 h-5 text-[var(--pg-accent-text)]" />
                <span className="font-medium text-[var(--pg-text)]">
                  {importFileName || 'Choose Excel / CSV file'}
                </span>
                <span className="text-[11px] text-[var(--pg-muted)]">
                  Supports .xlsx, .xls, .csv (max 500 rows)
                </span>
                <input
                  id="customer-excel-upload"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileSelect}
                  className="sr-only"
                />
              </label>

              <div className="p-4 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] flex flex-col justify-center space-y-2">
                <span className="font-medium text-[var(--pg-text-2)]">
                  If Mobile Number Already Exists
                </span>
                <label className="flex items-center gap-2 text-[var(--pg-text)] cursor-pointer">
                  <input
                    type="radio"
                    name="cust-import-mode"
                    checked={importMode === 'upsert'}
                    onChange={() => setImportMode('upsert')}
                    className="accent-[var(--pg-accent)]"
                  />
                  <span>Update existing customer details</span>
                </label>
                <label className="flex items-center gap-2 text-[var(--pg-text)] cursor-pointer">
                  <input
                    type="radio"
                    name="cust-import-mode"
                    checked={importMode === 'skip'}
                    onChange={() => setImportMode('skip')}
                    className="accent-[var(--pg-accent)]"
                  />
                  <span>Skip duplicate mobile numbers</span>
                </label>
              </div>
            </div>

            {importError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)]"
              >
                {importError}
              </div>
            )}

            {importResult && (
              <div className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-accent-soft)] border border-[var(--pg-accent)]/40 text-[var(--pg-text)] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--pg-accent-text)] shrink-0" />
                <span>
                  Import complete: <strong>{importResult.insertedCount}</strong> added,{' '}
                  <strong>{importResult.updatedCount}</strong> updated,{' '}
                  <strong>{importResult.skippedCount}</strong> skipped.
                </span>
              </div>
            )}

            {parseErrors.length > 0 && (
              <div className="p-3 rounded-lg bg-[var(--pg-accent-soft)] border border-[var(--pg-warn)]/40 text-[var(--pg-warn)] space-y-1 max-h-28 overflow-y-auto">
                <div className="font-semibold">
                  {parseErrors.length} row(s) skipped due to invalid fields:
                </div>
                {parseErrors.slice(0, 6).map((err, i) => (
                  <div key={i} className="text-[11px]">
                    Row {err.rowNumber}: {err.message}
                  </div>
                ))}
              </div>
            )}

            {parsedRows.length > 0 && (
              <div className="space-y-2">
                <div className="text-[var(--pg-text-2)] font-medium">
                  Preview ({parsedRows.length} valid customer{parsedRows.length === 1 ? '' : 's'} ready)
                </div>
                <div className="max-h-48 overflow-auto border border-[var(--pg-border)] rounded-lg">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-2">Mobile</th>
                        <th className="py-2 px-2">Address</th>
                        <th className="py-2 px-3 text-right">Due Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pg-border)]">
                      {parsedRows.slice(0, 8).map((row) => (
                        <tr key={`${row.rowNumber}-${row.mobile}`}>
                          <td className="py-1.5 px-3 text-[var(--pg-text)] font-medium">
                            {row.name}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-[var(--pg-text-2)]">
                            {row.mobile}
                          </td>
                          <td className="py-1.5 px-2 text-[var(--pg-muted)]">
                            {row.address || 'Guwahati'}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono text-[var(--pg-accent-text)]">
                            {formatINR(row.outstandingBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--pg-border)]">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
              >
                Close
              </button>
              <button
                type="button"
                disabled={importing || parsedRows.length === 0}
                onClick={handleConfirmImport}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] disabled:opacity-50 text-[var(--pg-accent-fg)] font-semibold"
              >
                {importing
                  ? 'Importing...'
                  : `Import ${parsedRows.length} Customer${parsedRows.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingCustomer ? 'Edit Customer' : 'Add Customer'}
        >
          <form
            onSubmit={handleSaveCustomer}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingCustomer ? 'Edit Customer' : 'Add New Customer'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setEditingCustomer(null);
                }}
                aria-label="Close customer modal"
                className="text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="c-name" className="block text-xs text-[var(--pg-text-2)] mb-1">
                Customer Name
              </label>
              <input
                id="c-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>
            <div>
              <label htmlFor="c-mobile" className="block text-xs text-[var(--pg-text-2)] mb-1">
                Mobile Number
              </label>
              <input
                id="c-mobile"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>
            <div className={editingCustomer ? 'grid grid-cols-2 gap-3' : ''}>
              <div>
                <label htmlFor="c-type" className="block text-xs text-[var(--pg-text-2)] mb-1">
                  Customer Category
                </label>
                <select
                  id="c-type"
                  value={customerType}
                  onChange={(e) => setCustomerType(e.target.value as CustomerType)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                >
                  <option value="Retail">Retail Customer</option>
                  <option value="Gym Trainer">Gym Trainer</option>
                </select>
              </div>
              {editingCustomer && (
                <div>
                  <label htmlFor="c-due" className="block text-xs text-[var(--pg-text-2)] mb-1">
                    Outstanding Due (₹)
                  </label>
                  <input
                    id="c-due"
                    type="number"
                    step="0.01"
                    min={0}
                    required
                    value={outstandingBalanceInput}
                    onChange={(e) => setOutstandingBalanceInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                  />
                </div>
              )}
            </div>
            <div>
              <label htmlFor="c-address" className="block text-xs text-[var(--pg-text-2)] mb-1">
                Address
              </label>
              <input
                id="c-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g., Narangi, Guwahati"
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setEditingCustomer(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold"
              >
                {saving
                  ? 'Saving...'
                  : editingCustomer
                    ? 'Save Changes'
                    : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Ledger Modal */}
      {ledgerData && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Customer ledger for ${ledgerData.customer.name}`}
        >
          <div className="w-full max-w-3xl bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-5 my-auto shadow-xl">
            <div className="flex items-start justify-between pb-3 border-b border-[var(--pg-border)]">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--pg-text)]">
                  {ledgerData.customer.name}
                </h2>
                <p className="text-xs text-[var(--pg-muted)] mt-0.5">
                  {ledgerData.customer.mobile} · {ledgerData.customer.address || 'Guwahati'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLedgerData(null)}
                aria-label="Close customer ledger"
                className="text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="p-3.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)]">
                <div className="text-xs text-[var(--pg-muted)]">Lifetime Purchases</div>
                <div className="mt-1 font-mono text-lg font-semibold text-[var(--pg-text)] tabular-nums">
                  {formatINR(ledgerData.customer.totalPurchases)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)]">
                <div className="text-xs text-[var(--pg-muted)]">Outstanding Balance</div>
                <div
                  className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                    parseFloat(ledgerData.customer.outstandingBalance) > 0
                      ? 'text-[var(--pg-warn)]'
                      : 'text-[var(--pg-positive)]'
                  }`}
                >
                  {formatINR(ledgerData.customer.outstandingBalance)}
                </div>
              </div>
            </div>

            {parseFloat(ledgerData.customer.outstandingBalance) > 0 && (
              <form
                onSubmit={handleRecordPayment}
                className="p-4 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] space-y-3"
              >
                <div className="text-xs font-semibold text-[var(--pg-text)] flex items-center gap-1.5">
                  <IndianRupee className="w-3.5 h-3.5 text-[var(--pg-accent-text)]" />
                  Settle Outstanding Balance
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <input
                    type="number"
                    step="0.01"
                    min={1}
                    required
                    aria-label="Payment amount"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Amount (₹)"
                    className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                  />
                  <select
                    aria-label="Payment method"
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Card">Card</option>
                  </select>
                  <input
                    type="text"
                    aria-label="Payment notes"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Notes (optional)"
                    className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={recordingPay}
                  className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold"
                >
                  {recordingPay ? 'Recording...' : 'Record Payment'}
                </button>
              </form>
            )}

            <div>
              <h3 className="text-xs font-semibold text-[var(--pg-text-2)] mb-2">
                Invoice History ({ledgerData.invoices.length})
              </h3>
              {ledgerData.invoices.length === 0 ? (
                <p className="text-xs text-[var(--pg-muted)] py-4">No invoices yet.</p>
              ) : (
                <div className="max-h-56 overflow-y-auto border border-[var(--pg-border)] rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                        <th className="py-2 px-3">Invoice</th>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Mode</th>
                        <th className="py-2 px-3 text-right">Total</th>
                        <th className="py-2 px-3 text-right">Due</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pg-border)] font-mono tabular-nums">
                      {ledgerData.invoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-[var(--pg-hover)]">
                          <td className="py-2 px-3 text-[var(--pg-accent-text)] font-semibold">
                            <button
                              type="button"
                              onClick={() => onInspectInvoice(inv.id)}
                              className="hover:underline"
                            >
                              {inv.invoiceNumber}
                            </button>
                          </td>
                          <td className="py-2 px-3 text-[var(--pg-text-2)]">
                            {new Date(inv.createdAt).toLocaleDateString('en-IN')}
                          </td>
                          <td className="py-2 px-3 font-sans text-[var(--pg-text-2)]">
                            {inv.paymentMethod}
                          </td>
                          <td className="py-2 px-3 text-right text-[var(--pg-text)]">
                            {formatINR(inv.totalAmount)}
                          </td>
                          <td className="py-2 px-3 text-right text-[var(--pg-warn)]">
                            {formatINR(inv.balanceDue)}
                          </td>
                          <td className="py-2 px-3 text-right font-sans whitespace-nowrap">
                            {confirmDeleteInvId === inv.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingInvId === inv.id}
                                  onClick={() => handleDeleteLedgerInvoice(inv.id)}
                                  className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                                >
                                  {deletingInvId === inv.id ? '...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteInvId(null)}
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
                                    onClick={() => {
                                      setLedgerData(null);
                                      onEditInvoice(inv.id);
                                    }}
                                    aria-label={`Edit invoice ${inv.invoiceNumber}`}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-text-2)] font-medium"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    Edit
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteInvId(inv.id)}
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
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Product, UserRole } from '../types/store';
import { apiFetch } from '../utils/api';
import { formatINR, PRODUCT_CATEGORIES } from '../utils/billingMath';
import {
  downloadProductImportTemplate,
  parseProductExcelRows,
  readSpreadsheetFile,
  type ExcelParseError,
  type ParsedProductRow,
} from '../utils/excelImport';

interface ProductsViewProps {
  products: Product[];
  userRole: UserRole;
  onRefresh: () => void;
}

interface ProductFormState {
  id?: number;
  name: string;
  brand: string;
  category: string;
  purchasePrice: string;
  sellingPrice: string;
  mrp: string;
  quantity: string;
  lowStockThreshold: string;
  barcode: string;
  expiryDate: string;
  batchNumber: string;
  gstRate: string;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  brand: '',
  category: '',
  purchasePrice: '',
  sellingPrice: '',
  mrp: '',
  quantity: '',
  lowStockThreshold: '',
  barcode: '',
  expiryDate: '',
  batchNumber: '',
  gstRate: '0',
};

export function ProductsView({ products, userRole, onRefresh }: ProductsViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [alertFilter, setAlertFilter] = useState<'all' | 'low' | 'expiry'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  // Excel Import State
  const [importOpen, setImportOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedProductRow[]>([]);
  const [parseErrors, setParseErrors] = useState<ExcelParseError[]>([]);
  const [importMode, setImportMode] = useState<'upsert' | 'skip'>('upsert');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    insertedCount: number;
    updatedCount: number;
    skippedCount: number;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Quick Price Calculator inside Add/Edit Modal
  const [calcMrpDiscPct, setCalcMrpDiscPct] = useState('25');
  const [calcMarginPct, setCalcMarginPct] = useState('15');

  function applyQuickPriceCalc(mode: 'purchase' | 'selling') {
    const mrpVal = parseFloat(form.mrp) || 0;
    const buyVal = parseFloat(form.purchasePrice) || 0;
    if (mode === 'purchase' && mrpVal > 0) {
      const disc = Math.min(99, Math.max(0, parseFloat(calcMrpDiscPct) || 0));
      const nextBuy = Math.round(mrpVal * (1 - disc / 100) * 100) / 100;
      setForm((prev) => ({ ...prev, purchasePrice: String(nextBuy) }));
    } else if (mode === 'selling' && buyVal > 0) {
      const margin = Math.max(0, parseFloat(calcMarginPct) || 0);
      const nextSell = Math.round(buyVal * (1 + margin / 100) * 100) / 100;
      setForm((prev) => ({ ...prev, sellingPrice: String(nextSell) }));
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (alertFilter === 'low' && !p.alerts.isLowStock && !p.alerts.isOutOfStock) {
        return false;
      }
      if (alertFilter === 'expiry' && !p.alerts.isExpired && !p.alerts.isNearExpiry) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.batchNumber.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, alertFilter]);

  function openAddModal() {
    setForm({
      ...EMPTY_FORM,
    });
    setError(null);
    setModalOpen(true);
  }

  function openEditModal(p: Product) {
    setForm({
      id: p.id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      purchasePrice: p.purchasePrice,
      sellingPrice: p.sellingPrice,
      mrp: p.mrp,
      quantity: String(p.quantity),
      lowStockThreshold: String(p.lowStockThreshold),
      barcode: p.barcode,
      expiryDate: p.expiryDate,
      batchNumber: p.batchNumber,
      gstRate: String(Number(p.gstRate)),
    });
    setError(null);
    setModalOpen(true);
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
      const { validRows, errors } = parseProductExcelRows(rawRows);
      setParsedRows(validRows);
      setParseErrors(errors);
      if (validRows.length === 0 && errors.length > 0) {
        setImportError('No valid product rows found. Check the column format or download the sample template.');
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
      }>('/api/products/import', {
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
        err instanceof Error ? err.message : 'Failed to import products.'
      );
    } finally {
      setImporting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!form.name.trim()) {
      setError('Product Name is required.');
      return;
    }
    if (!form.category.trim()) {
      setError('Category is required.');
      return;
    }
    if (
      form.purchasePrice.trim() === '' ||
      !Number.isFinite(Number(form.purchasePrice)) ||
      Number(form.purchasePrice) < 0
    ) {
      setError('Purchase Price is required.');
      return;
    }
    if (
      form.mrp.trim() === '' ||
      !Number.isFinite(Number(form.mrp)) ||
      Number(form.mrp) < 0
    ) {
      setError('MRP is required.');
      return;
    }
    if (
      form.quantity.trim() === '' ||
      !Number.isFinite(Number(form.quantity)) ||
      Number(form.quantity) < 0
    ) {
      setError('Available Quantity is required.');
      return;
    }

    setSaving(true);
    try {
      const sellingNum =
        form.sellingPrice.trim() === '' ? 0 : Math.max(0, Number(form.sellingPrice) || 0);
      const purchaseNum = Math.max(0, Number(form.purchasePrice));
      const mrpNum = Math.max(0, Number(form.mrp));
      const qtyNum = Math.max(0, Math.floor(Number(form.quantity)));
      const threshNum =
        form.lowStockThreshold.trim() === ''
          ? 5
          : Math.max(1, Math.floor(Number(form.lowStockThreshold) || 5));
      const gstNum =
        form.gstRate.trim() === '' ? 0 : Math.max(0, Number(form.gstRate) || 0);

      const payload = {
        name: form.name.trim(),
        brand: form.brand.trim(),
        category: form.category.trim(),
        imageUrl: '',
        purchasePrice: purchaseNum,
        sellingPrice: sellingNum,
        mrp: mrpNum,
        quantity: qtyNum,
        lowStockThreshold: threshNum,
        barcode: form.barcode.trim(),
        expiryDate: form.expiryDate.trim(),
        batchNumber: form.batchNumber.trim(),
        gstRate: gstNum,
      };

      if (form.id) {
        await apiFetch(`/api/products/${form.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      setModalOpen(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setError(null);
    try {
      await apiFetch(`/api/products/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete product.');
      setDeleteTarget(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Products &amp; Inventory
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            Track batches, expiry dates, GST rates, barcodes &amp; bulk Excel imports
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
            onClick={openAddModal}
            className="px-4 py-2.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs flex items-center justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--pg-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search inventory products"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, brand, barcode, or batch..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs sm:text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by product category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
          >
            <option value="All">All Categories</option>
            {PRODUCT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-[var(--pg-surface-alt)] rounded-lg border border-[var(--pg-border)]">
            {(
              [
                { key: 'all', label: 'All Stock' },
                { key: 'low', label: 'Low Stock' },
                { key: 'expiry', label: 'Expiry Alerts' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setAlertFilter(t.key)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  alertFilter === t.key
                    ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                    : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                <th className="py-3 px-4 font-medium">Product</th>
                <th className="py-3 px-3 font-medium">Barcode / Batch</th>
                <th className="py-3 px-3 font-medium text-right">Purchase</th>
                <th className="py-3 px-3 font-medium text-right">Selling / MRP</th>
                <th className="py-3 px-3 font-medium text-right">In / Out</th>
                <th className="py-3 px-3 font-medium text-right">Closing Stock</th>
                <th className="py-3 px-3 font-medium text-right">Stock Value</th>
                <th className="py-3 px-3 font-medium">Expiry</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pg-border)]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-[var(--pg-muted)]">
                    No products match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isAmberLow =
                    p.quantity > 0 && (p.quantity <= 2 || p.alerts.isLowStock);
                  const computedStockVal =
                    p.stockValue !== undefined
                      ? p.stockValue
                      : p.quantity * (parseFloat(p.purchasePrice) || 0);
                  return (
                    <tr key={p.id} className="hover:bg-[var(--pg-hover)] transition-colors">
                      <td className="py-3 px-4">
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--pg-text)] truncate max-w-[240px]">
                            {p.name}
                          </div>
                          <div className="text-[11px] text-[var(--pg-muted)]">
                            {p.brand ? `${p.brand} · ` : ''}
                            {p.category} · GST {Number(p.gstRate).toFixed(0)}%
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[var(--pg-text-2)]">
                        <div>{p.barcode || '—'}</div>
                        <div className="text-[11px] text-[var(--pg-muted)]">{p.batchNumber || '—'}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[var(--pg-text-2)] tabular-nums">
                        {formatINR(p.purchasePrice)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <div className="text-[var(--pg-accent-text)] font-semibold">
                          {Number(p.sellingPrice) > 0 ? formatINR(p.sellingPrice) : 'Flexible'}
                        </div>
                        <div className="text-[11px] text-[var(--pg-muted)]">
                          MRP {formatINR(p.mrp)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[11px] text-[var(--pg-muted)] tabular-nums whitespace-nowrap">
                        +{p.totalPurchasedQty ?? p.quantity} / −{p.totalSoldQty ?? 0}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <div
                          className={`font-semibold ${
                            p.quantity === 0
                              ? 'text-[var(--pg-danger)]'
                              : isAmberLow
                                ? 'text-[var(--pg-warn)]'
                                : 'text-[var(--pg-text)]'
                          }`}
                        >
                          {p.quantity} units
                        </div>
                        {(p.quantity === 0 || isAmberLow) && (
                          <div
                            className={`text-[10px] font-medium ${
                              p.quantity === 0 ? 'text-[var(--pg-danger)]' : 'text-[var(--pg-warn)]'
                            }`}
                          >
                            {p.quantity === 0 ? 'Out of Stock' : 'Low Stock'}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[var(--pg-text)] tabular-nums">
                        {formatINR(computedStockVal)}
                      </td>
                    <td className="py-3 px-3 font-mono">
                      <div
                        className={
                          p.alerts.isExpired
                            ? 'text-[var(--pg-danger)] font-semibold'
                            : p.alerts.isNearExpiry
                              ? 'text-[var(--pg-warn)] font-semibold'
                              : 'text-[var(--pg-text-2)]'
                        }
                      >
                        {p.expiryDate || '—'}
                      </div>
                      {p.alerts.isExpired && (
                        <div className="text-[11px] text-[var(--pg-danger)]">Expired</div>
                      )}
                      {p.alerts.isNearExpiry && (
                        <div className="text-[11px] text-[var(--pg-warn)]">
                          {p.alerts.daysToExpiry}d left
                        </div>
                      )}
                    </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            aria-label={`Edit ${p.name}`}
                            className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            aria-label={`Delete ${p.name}`}
                            className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Import Products from Excel Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Import Products from Excel"
        >
          <div className="w-full max-w-3xl bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 text-xs my-auto shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--pg-border)]">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[var(--pg-accent-text)]" />
                <h2 className="font-display text-lg font-semibold text-[var(--pg-text)]">
                  Import Products from Excel (.xlsx / .xls / .csv)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Close Excel import modal"
                className="text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)]">
              <div className="text-[var(--pg-text-2)]">
                Upload an Excel or CSV sheet with product name, brand, category, prices, quantity, barcode, batch, and expiry date.
              </div>
              <button
                type="button"
                onClick={downloadProductImportTemplate}
                className="px-3 py-1.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-[var(--pg-accent-text)] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sample Template (.xlsx)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                htmlFor="product-excel-upload"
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
                  id="product-excel-upload"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileSelect}
                  className="sr-only"
                />
              </label>

              <div className="p-4 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] flex flex-col justify-center space-y-2">
                <span className="font-medium text-[var(--pg-text-2)]">
                  If Barcode Already Exists
                </span>
                <label className="flex items-center gap-2 text-[var(--pg-text)] cursor-pointer">
                  <input
                    type="radio"
                    name="prod-import-mode"
                    checked={importMode === 'upsert'}
                    onChange={() => setImportMode('upsert')}
                    className="accent-[var(--pg-accent)]"
                  />
                  <span>Update existing product price &amp; stock</span>
                </label>
                <label className="flex items-center gap-2 text-[var(--pg-text)] cursor-pointer">
                  <input
                    type="radio"
                    name="prod-import-mode"
                    checked={importMode === 'skip'}
                    onChange={() => setImportMode('skip')}
                    className="accent-[var(--pg-accent)]"
                  />
                  <span>Skip duplicate barcodes</span>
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
                  {parseErrors.length} row(s) skipped due to missing fields:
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
                  Preview ({parsedRows.length} valid product{parsedRows.length === 1 ? '' : 's'} ready)
                </div>
                <div className="max-h-52 overflow-auto border border-[var(--pg-border)] rounded-lg">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-2">Category</th>
                        <th className="py-2 px-2">Barcode</th>
                        <th className="py-2 px-2 text-right">Selling</th>
                        <th className="py-2 px-2 text-right">Qty</th>
                        <th className="py-2 px-3">Expiry</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pg-border)]">
                      {parsedRows.slice(0, 8).map((row) => (
                        <tr key={`${row.rowNumber}-${row.barcode}`}>
                          <td className="py-1.5 px-3 text-[var(--pg-text)] font-medium">
                            {row.name}
                          </td>
                          <td className="py-1.5 px-2 text-[var(--pg-muted)]">{row.category}</td>
                          <td className="py-1.5 px-2 font-mono text-[var(--pg-text-2)]">
                            {row.barcode}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-[var(--pg-accent-text)]">
                            {formatINR(row.sellingPrice)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-[var(--pg-text)]">
                            {row.quantity}
                          </td>
                          <td className="py-1.5 px-3 font-mono text-[var(--pg-text-2)]">
                            {row.expiryDate}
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
                  : `Import ${parsedRows.length} Product${parsedRows.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? 'Edit Product' : 'Add New Product'}
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 my-auto shadow-xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-lg font-semibold text-[var(--pg-text)]">
                {form.id ? 'Edit Supplement Product' : 'Add New Supplement Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close product modal"
                className="text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[11px] text-[var(--pg-muted)]">
              Fields marked <strong>*</strong> (Product Name, Category, Purchase Price, MRP, Available Quantity) are required. Selling price &amp; other fields are optional.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label htmlFor="p-name" className="block text-[var(--pg-text-2)] mb-1">
                  Product Name *
                </label>
                <input
                  id="p-name"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Gold Standard Whey 5lb"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-brand" className="block text-[var(--pg-text-2)] mb-1">
                  Brand Name (optional)
                </label>
                <input
                  id="p-brand"
                  value={form.brand}
                  onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-cat" className="block text-[var(--pg-text-2)] mb-1">
                  Category *
                </label>
                <select
                  id="p-cat"
                  required
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                >
                  <option value="">Select Category</option>
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="p-barcode" className="block text-[var(--pg-text-2)] mb-1">
                  Barcode (optional)
                </label>
                <input
                  id="p-barcode"
                  value={form.barcode}
                  onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                  placeholder="Optional (leave blank if none)"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-buy" className="block text-[var(--pg-text-2)] mb-1">
                  Purchase Price (₹) *
                </label>
                <input
                  id="p-buy"
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.purchasePrice}
                  onChange={(e) =>
                    setForm({ ...form, purchasePrice: e.target.value })
                  }
                  placeholder="Enter purchase price"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-sell" className="block text-[var(--pg-text-2)] mb-1">
                  Default Selling Price (₹, optional)
                </label>
                <input
                  id="p-sell"
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.sellingPrice}
                  onChange={(e) =>
                    setForm({ ...form, sellingPrice: e.target.value })
                  }
                  placeholder="0 (editable at POS)"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-mrp" className="block text-[var(--pg-text-2)] mb-1">
                  MRP (₹) *
                </label>
                <input
                  id="p-mrp"
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.mrp}
                  onChange={(e) => setForm({ ...form, mrp: e.target.value })}
                  placeholder="Enter MRP"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-gst" className="block text-[var(--pg-text-2)] mb-1">
                  GST Rate (%, optional)
                </label>
                <select
                  id="p-gst"
                  value={form.gstRate}
                  onChange={(e) => setForm({ ...form, gstRate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                >
                  <option value="0">0%</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                  <option value="28">28%</option>
                </select>
              </div>
              <div>
                <label htmlFor="p-qty" className="block text-[var(--pg-text-2)] mb-1">
                  Available Quantity *
                </label>
                <input
                  id="p-qty"
                  required
                  type="number"
                  min={0}
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                  placeholder="Enter stock quantity"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-thresh" className="block text-[var(--pg-text-2)] mb-1">
                  Low-Stock Threshold (optional)
                </label>
                <input
                  id="p-thresh"
                  type="number"
                  min={1}
                  value={form.lowStockThreshold}
                  onChange={(e) =>
                    setForm({ ...form, lowStockThreshold: e.target.value })
                  }
                  placeholder="5"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-batch" className="block text-[var(--pg-text-2)] mb-1">
                  Batch Number (optional)
                </label>
                <input
                  id="p-batch"
                  value={form.batchNumber}
                  onChange={(e) =>
                    setForm({ ...form, batchNumber: e.target.value })
                  }
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="p-expiry" className="block text-[var(--pg-text-2)] mb-1">
                  Expiry Date (optional)
                </label>
                <input
                  id="p-expiry"
                  type="date"
                  value={form.expiryDate}
                  onChange={(e) =>
                    setForm({ ...form, expiryDate: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs space-y-2">
              <div className="font-medium text-[var(--pg-text-2)]">
                Quick Price Calculator (MRP Discount &amp; Profit Margin)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-center gap-2">
                  <label htmlFor="calc-disc" className="text-[11px] text-[var(--pg-muted)] whitespace-nowrap">
                    MRP Disc %
                  </label>
                  <input
                    id="calc-disc"
                    type="number"
                    min={0}
                    max={99}
                    step="0.5"
                    value={calcMrpDiscPct}
                    onChange={(e) => setCalcMrpDiscPct(e.target.value)}
                    className="w-20 px-2 py-1 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                  />
                  <button
                    type="button"
                    onClick={() => applyQuickPriceCalc('purchase')}
                    className="px-2.5 py-1 rounded bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-[11px] font-medium text-[var(--pg-accent-text)] whitespace-nowrap"
                  >
                    Set Purchase
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="calc-margin" className="text-[11px] text-[var(--pg-muted)] whitespace-nowrap">
                    Margin %
                  </label>
                  <input
                    id="calc-margin"
                    type="number"
                    min={0}
                    step="0.5"
                    value={calcMarginPct}
                    onChange={(e) => setCalcMarginPct(e.target.value)}
                    className="w-20 px-2 py-1 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                  />
                  <button
                    type="button"
                    onClick={() => applyQuickPriceCalc('selling')}
                    className="px-2.5 py-1 rounded bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-[11px] font-medium text-[var(--pg-accent-text)] whitespace-nowrap"
                  >
                    Set Selling
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--pg-border)]">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold"
              >
                {saving ? 'Saving...' : form.id ? 'Update Product' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Product Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete product"
        >
          <div className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-5 space-y-4 shadow-xl">
            <h3 className="font-display text-base font-semibold text-[var(--pg-text)]">
              Delete Product?
            </h3>
            <p className="text-xs text-[var(--pg-muted)] leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <span className="text-[var(--pg-text)] font-medium">{deleteTarget.name}</span>?
              Past invoices and reports will keep their saved bill details.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

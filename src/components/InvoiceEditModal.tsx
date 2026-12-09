import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { Customer, CustomerType, Invoice, ItemTag, Product } from '../types/store';
import { apiFetch } from '../utils/api';
import { calculateCartTotals, formatINR, PAYMENT_METHODS, type GstType } from '../utils/billingMath';

interface InvoiceEditModalProps {
  invoiceId: number;
  products: Product[];
  customers: Customer[];
  onClose: () => void;
  onSaved: (updated: Invoice) => void;
}

interface EditLineDraft {
  productId: number;
  quantity: string;
  unitPrice: string;
  purchasePrice: string;
  itemTag: ItemTag;
}

export function InvoiceEditModal({
  invoiceId,
  products,
  customers,
  onClose,
  onSaved,
}: InvoiceEditModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState('');

  const [invoiceDate, setInvoiceDate] = useState('');
  const [customerId, setCustomerId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerType, setCustomerType] = useState<CustomerType>('Retail');

  const [nonGst, setNonGst] = useState(true);
  const [gstType, setGstType] = useState<GstType>('CGST_SGST');
  const [discountFlat, setDiscountFlat] = useState('0');
  const [applyRoundOff, setApplyRoundOff] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [paidAmount, setPaidAmount] = useState('');
  const [splitCashAmount, setSplitCashAmount] = useState('0');
  const [splitUpiAmount, setSplitUpiAmount] = useState('0');

  const [lines, setLines] = useState<EditLineDraft[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const inv = await apiFetch<Invoice>(`/api/invoices/${invoiceId}`);
        if (!active) return;
        setInvoiceNumber(inv.invoiceNumber);
        setInvoiceDate(inv.createdAt ? inv.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10));
        setCustomerId(inv.customerId ? String(inv.customerId) : '');
        setCustomerName(inv.customerName || 'Walk-in Customer');
        setCustomerMobile(inv.customerMobile || '');
        setCustomerAddress(inv.customerAddress || '');
        setCustomerType(inv.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail');

        const hasTax = Number(inv.totalTax || 0) > 0;
        setNonGst(!hasTax);
        setGstType(inv.gstType === 'IGST' ? 'IGST' : 'CGST_SGST');
        setDiscountFlat(String(Number(inv.discountAmount || 0)));
        setApplyRoundOff(Math.abs(Number(inv.roundOffAmount || 0)) > 0);

        setPaymentMethod(inv.paymentMethod || 'Cash');
        setPaidAmount(String(Number(inv.paidAmount || 0)));
        setSplitCashAmount(String(Number(inv.splitCashAmount || 0)));
        setSplitUpiAmount(String(Number(inv.splitUpiAmount || 0)));

        const invItems = inv.items || [];
        setLines(
          invItems.map((it) => {
            const matchedProd =
              (it.productId ? products.find((p) => p.id === it.productId) : undefined) ||
              products.find((p) => p.name.toLowerCase() === it.productName.toLowerCase()) ||
              products[0];
            const tag: ItemTag =
              it.itemTag === 'foc' || it.itemTag === 'return' || it.itemTag === 'damage'
                ? it.itemTag
                : 'normal';
            return {
              productId: matchedProd ? matchedProd.id : Number(it.productId || 0),
              quantity: String(it.quantity),
              unitPrice: String(Number(it.unitPrice || 0)),
              purchasePrice: String(Number(it.purchasePrice || 0)),
              itemTag: tag,
            };
          })
        );
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load invoice details.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [invoiceId, products]);

  const preview = useMemo(() => {
    const cartInputs = lines.map((l) => {
      const prod = products.find((p) => p.id === l.productId);
      return {
        productId: l.productId,
        productName: prod?.name || 'Product',
        barcode: prod?.barcode || '',
        quantity: Math.max(0, Number(l.quantity) || 0),
        unitPrice:
          l.itemTag === 'foc' || l.itemTag === 'damage'
            ? 0
            : Math.max(0, Number(l.unitPrice) || 0),
        purchasePrice: Math.max(0, Number(l.purchasePrice) || 0),
        gstRate: nonGst ? 0 : Number(prod?.gstRate || 0),
        itemTag: l.itemTag,
      };
    });
    return calculateCartTotals(
      cartInputs.filter((c) => c.quantity > 0),
      Number(discountFlat) || 0,
      'flat',
      gstType,
      applyRoundOff
    );
  }, [lines, products, nonGst, discountFlat, gstType, applyRoundOff]);

  function handleCustomerSelect(nextCustId: string) {
    setCustomerId(nextCustId);
    if (!nextCustId) return;
    const found = customers.find((c) => String(c.id) === nextCustId);
    if (found) {
      setCustomerName(found.name);
      setCustomerMobile(found.mobile);
      setCustomerAddress(found.address || '');
      setCustomerType(found.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail');
    }
  }

  function updateLine(idx: number, patch: Partial<EditLineDraft>) {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.productId !== undefined) {
          const prod = products.find((p) => p.id === patch.productId);
          if (prod) {
            next.unitPrice =
              next.itemTag === 'foc' || next.itemTag === 'damage' ? '0' : prod.sellingPrice;
            next.purchasePrice = prod.purchasePrice;
          }
        }
        if (patch.itemTag === 'foc' || patch.itemTag === 'damage') {
          next.unitPrice = '0';
        }
        return next;
      })
    );
  }

  function handlePaymentModeChange(nextMode: string) {
    setPaymentMethod(nextMode);
    if (nextMode === 'Cash' || nextMode === 'UPI' || nextMode === 'Card') {
      setPaidAmount(String(preview.totalAmount));
    } else if (nextMode === 'Credit' || nextMode === 'FOC' || nextMode === 'Damage') {
      setPaidAmount('0');
    } else if (nextMode === 'Split') {
      setSplitCashAmount(String(preview.totalAmount));
      setSplitUpiAmount('0');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (lines.length === 0) {
      setError('Invoice must contain at least one line item.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        customerId: customerId ? Number(customerId) : null,
        customerName: customerName.trim() || 'Walk-in Customer',
        customerMobile: customerMobile.trim(),
        customerAddress: customerAddress.trim(),
        customerType,
        gstType,
        nonGst,
        discountInput: Number(discountFlat) || 0,
        discountMode: 'flat' as const,
        applyRoundOff,
        paymentMethod,
        paidAmount:
          paymentMethod === 'Split'
            ? undefined
            : paymentMethod === 'FOC' || paymentMethod === 'Damage'
              ? 0
              : paidAmount.trim() === ''
                ? paymentMethod === 'Credit'
                  ? 0
                  : preview.totalAmount
                : Number(paidAmount),
        splitCashAmount: paymentMethod === 'Split' ? Number(splitCashAmount) || 0 : undefined,
        splitUpiAmount: paymentMethod === 'Split' ? Number(splitUpiAmount) || 0 : undefined,
        invoiceDate,
        items: lines.map((l) => ({
          productId: Number(l.productId),
          quantity: Number(l.quantity),
          unitPrice:
            l.itemTag === 'foc' || l.itemTag === 'damage' ? 0 : Number(l.unitPrice) || 0,
          purchasePrice: Number(l.purchasePrice) || 0,
          itemTag: l.itemTag,
        })),
      };

      const updated = await apiFetch<Invoice>(`/api/invoices/${invoiceId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update invoice.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit Invoice ${invoiceNumber || invoiceId}`}
    >
      <div className="w-full max-w-4xl bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 text-xs my-auto shadow-xl">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--pg-border)]">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-[var(--pg-text)]">
              Edit Bill {invoiceNumber ? `· ${invoiceNumber}` : ''}
            </h2>
            <p className="text-[11px] text-[var(--pg-muted)]">
              Editing updates live stock quantities, customer credit balance, and profit calculations
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit invoice modal"
            className="p-1.5 rounded-lg text-[var(--pg-muted)] hover:text-[var(--pg-text)] hover:bg-[var(--pg-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)]"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-[var(--pg-muted)]">Loading invoice details...</div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Customer & Date Info */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="ed-inv-date" className="block text-[var(--pg-text-2)] mb-1">
                  Bill Date
                </label>
                <input
                  id="ed-inv-date"
                  type="date"
                  required
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="ed-inv-cust-sel" className="block text-[var(--pg-text-2)] mb-1">
                  Link Customer Ledger
                </label>
                <select
                  id="ed-inv-cust-sel"
                  value={customerId}
                  onChange={(e) => handleCustomerSelect(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  <option value="">Walk-in / Custom Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name} ({c.mobile})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ed-inv-ctype" className="block text-[var(--pg-text-2)] mb-1">
                  Customer Category
                </label>
                <select
                  id="ed-inv-ctype"
                  value={customerType}
                  onChange={(e) => setCustomerType(e.target.value as CustomerType)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  <option value="Retail">Retail Customer</option>
                  <option value="Gym Trainer">Gym Trainer</option>
                </select>
              </div>
              <div>
                <label htmlFor="ed-inv-cname" className="block text-[var(--pg-text-2)] mb-1">
                  Customer Name
                </label>
                <input
                  id="ed-inv-cname"
                  required
                  disabled={Boolean(customerId)}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] disabled:opacity-65"
                />
              </div>
              <div>
                <label htmlFor="ed-inv-cmob" className="block text-[var(--pg-text-2)] mb-1">
                  Mobile Number
                </label>
                <input
                  id="ed-inv-cmob"
                  disabled={Boolean(customerId)}
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] disabled:opacity-65"
                />
              </div>
              <div>
                <label htmlFor="ed-inv-caddr" className="block text-[var(--pg-text-2)] mb-1">
                  Delivery Address
                </label>
                <input
                  id="ed-inv-caddr"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Optional delivery note"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                />
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--pg-text-2)]">
                  Billed Items ({lines.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const first = products[0];
                    if (!first) return;
                    setLines((prev) => [
                      ...prev,
                      {
                        productId: first.id,
                        quantity: '1',
                        unitPrice: first.sellingPrice,
                        purchasePrice: first.purchasePrice,
                        itemTag: 'normal',
                      },
                    ]);
                  }}
                  className="text-[var(--pg-accent-text)] font-medium hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Item
                </button>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 p-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] items-end"
                  >
                    <div className="col-span-12 sm:col-span-4">
                      <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                        Product
                      </label>
                      <select
                        value={String(line.productId)}
                        onChange={(e) => updateLine(idx, { productId: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.name} (Stock: {p.quantity})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                        Tag
                      </label>
                      <select
                        value={line.itemTag}
                        onChange={(e) => updateLine(idx, { itemTag: e.target.value as ItemTag })}
                        className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                      >
                        <option value="normal">Normal</option>
                        <option value="foc">FOC (₹0)</option>
                        <option value="return">Return</option>
                        <option value="damage">Damage</option>
                      </select>
                    </div>
                    <div className="col-span-4 sm:col-span-1">
                      <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                        Qty
                      </label>
                      <input
                        type="number"
                        min={line.itemTag === 'return' ? 0 : 1}
                        required
                        value={line.quantity}
                        onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                        className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                        Sell Rate (₹)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        required
                        disabled={line.itemTag === 'foc' || line.itemTag === 'damage'}
                        value={line.unitPrice}
                        onChange={(e) => updateLine(idx, { unitPrice: e.target.value })}
                        className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] disabled:opacity-60"
                      />
                    </div>
                    <div className="col-span-8 sm:col-span-2">
                      <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                        Buy Cost (₹)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        required
                        value={line.purchasePrice}
                        onChange={(e) => updateLine(idx, { purchasePrice: e.target.value })}
                        className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-1 flex justify-end">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove line item"
                          className="p-1.5 rounded text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Tax, Discount, Payment */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--pg-border)]">
              <div>
                <label className="block text-[var(--pg-text-2)] mb-1">GST Setting</label>
                <div className="flex items-center gap-2">
                  <select
                    value={nonGst ? 'NON_GST' : gstType}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'NON_GST') {
                        setNonGst(true);
                      } else {
                        setNonGst(false);
                        setGstType(val === 'IGST' ? 'IGST' : 'CGST_SGST');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                  >
                    <option value="NON_GST">Non-GST (0%)</option>
                    <option value="CGST_SGST">CGST + SGST</option>
                    <option value="IGST">IGST</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="ed-inv-disc" className="block text-[var(--pg-text-2)] mb-1">
                  Bill Discount (₹)
                </label>
                <input
                  id="ed-inv-disc"
                  type="number"
                  step="0.01"
                  min={0}
                  value={discountFlat}
                  onChange={(e) => setDiscountFlat(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="ed-inv-pay" className="block text-[var(--pg-text-2)] mb-1">
                  Payment Mode
                </label>
                <select
                  id="ed-inv-pay"
                  value={paymentMethod}
                  onChange={(e) => handlePaymentModeChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              {paymentMethod === 'Split' ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label htmlFor="ed-inv-scash" className="block text-[var(--pg-text-2)] mb-1">
                      Cash (₹)
                    </label>
                    <input
                      id="ed-inv-scash"
                      type="number"
                      step="0.01"
                      min={0}
                      value={splitCashAmount}
                      onChange={(e) => setSplitCashAmount(e.target.value)}
                      className="w-full px-2 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="ed-inv-supi" className="block text-[var(--pg-text-2)] mb-1">
                      UPI (₹)
                    </label>
                    <input
                      id="ed-inv-supi"
                      type="number"
                      step="0.01"
                      min={0}
                      value={splitUpiAmount}
                      onChange={(e) => setSplitUpiAmount(e.target.value)}
                      className="w-full px-2 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="ed-inv-paid" className="block text-[var(--pg-text-2)] mb-1">
                    Paid Amount (₹)
                  </label>
                  <input
                    id="ed-inv-paid"
                    type="number"
                    step="0.01"
                    min={0}
                    disabled={paymentMethod === 'FOC' || paymentMethod === 'Damage'}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] disabled:opacity-60"
                  />
                </div>
              )}
            </div>

            {/* Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)]">
              <label className="inline-flex items-center gap-2 text-[var(--pg-text-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyRoundOff}
                  onChange={(e) => setApplyRoundOff(e.target.checked)}
                  className="accent-[var(--pg-accent)]"
                />
                <span>Round off to nearest ₹</span>
              </label>

              <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                <span className="text-[var(--pg-muted)]">
                  Cost: <strong className="text-[var(--pg-text-2)]">{formatINR(preview.totalCost)}</strong>
                </span>
                <span className="text-[var(--pg-muted)]">
                  Profit:{' '}
                  <strong
                    className={
                      preview.estimatedProfit >= 0
                        ? 'text-[var(--pg-positive)]'
                        : 'text-[var(--pg-danger)]'
                    }
                  >
                    {formatINR(preview.estimatedProfit)}
                  </strong>
                </span>
                <span className="text-sm font-bold text-[var(--pg-accent-text)]">
                  Total: {formatINR(preview.totalAmount)}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] disabled:opacity-50 text-[var(--pg-accent-fg)] font-semibold whitespace-nowrap"
              >
                {saving ? 'Updating Bill...' : 'Save Bill Changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

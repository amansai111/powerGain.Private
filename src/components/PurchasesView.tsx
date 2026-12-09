import { useState, type FormEvent } from 'react';
import { Edit3, IndianRupee, Plus, Trash2, Truck, X } from 'lucide-react';
import type {
  Product,
  Purchase,
  PurchaseEntryType,
  Supplier,
  UserRole,
} from '../types/store';
import { apiFetch } from '../utils/api';
import { formatINR } from '../utils/billingMath';

interface PurchasesViewProps {
  suppliers: Supplier[];
  purchases: Purchase[];
  products: Product[];
  userRole: UserRole;
  onRefresh: () => void;
}

interface PurchaseLineDraft {
  productId: string;
  quantity: string;
  unitCost: string;
  batchNumber: string;
  expiryDate: string;
}

export function PurchasesView({
  suppliers,
  purchases,
  products,
  userRole: _userRole,
  onRefresh,
}: PurchasesViewProps) {
  const [subTab, setSubTab] = useState<'purchases' | 'suppliers'>('purchases');
  const [error, setError] = useState<string | null>(null);
  const [confirmDeletePurchaseId, setConfirmDeletePurchaseId] = useState<number | null>(null);
  const [deletingPurchaseId, setDeletingPurchaseId] = useState<number | null>(null);
  const [confirmDeleteSupplierId, setConfirmDeleteSupplierId] = useState<number | null>(null);
  const [deletingSupplierId, setDeletingSupplierId] = useState<number | null>(null);

  // Add / Edit Supplier Modal
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supMobile, setSupMobile] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  // Add / Edit Purchase Modal
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poSupplierInv, setPoSupplierInv] = useState('');
  const [poDate, setPoDate] = useState(new Date().toISOString().slice(0, 10));
  const [poEntryType, setPoEntryType] = useState<PurchaseEntryType>('paid');
  const [poPaid, setPoPaid] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poLines, setPoLines] = useState<PurchaseLineDraft[]>([
    { productId: '', quantity: '10', unitCost: '', batchNumber: '', expiryDate: '' },
  ]);
  const [savingPo, setSavingPo] = useState(false);

  // Supplier Payment Modal
  const [paySupplierTarget, setPaySupplierTarget] = useState<Supplier | null>(null);
  const [supPayAmt, setSupPayAmt] = useState('');
  const [supPayMethod, setSupPayMethod] = useState('Bank Transfer');
  const [supPayNotes, setSupPayNotes] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  function openAddSupplierModal() {
    setEditingSupplier(null);
    setSupName('');
    setSupContact('');
    setSupMobile('');
    setSupEmail('');
    setSupGstin('');
    setSupAddress('');
    setShowSupplierModal(true);
  }

  function openEditSupplierModal(s: Supplier) {
    setEditingSupplier(s);
    setSupName(s.name);
    setSupContact(s.contactPerson || '');
    setSupMobile(s.mobile || '');
    setSupEmail(s.email || '');
    setSupGstin(s.gstin || '');
    setSupAddress(s.address || '');
    setShowSupplierModal(true);
  }

  async function handleSaveSupplier(e: FormEvent) {
    e.preventDefault();
    setSavingSup(true);
    setError(null);
    try {
      const payload = {
        name: supName,
        contactPerson: supContact,
        mobile: supMobile,
        email: supEmail,
        gstin: supGstin,
        address: supAddress,
      };
      if (editingSupplier) {
        await apiFetch(`/api/suppliers/${editingSupplier.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/suppliers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowSupplierModal(false);
      setEditingSupplier(null);
      setSupName('');
      setSupContact('');
      setSupMobile('');
      setSupEmail('');
      setSupGstin('');
      setSupAddress('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save supplier.');
    } finally {
      setSavingSup(false);
    }
  }

  function openNewPurchaseModal() {
    setEditingPurchase(null);
    setPoSupplierId(suppliers[0] ? String(suppliers[0].id) : '');
    const firstProd = products[0];
    setPoLines([
      {
        productId: firstProd ? String(firstProd.id) : '',
        quantity: '10',
        unitCost: firstProd ? firstProd.purchasePrice : '',
        batchNumber: firstProd ? firstProd.batchNumber : '',
        expiryDate: firstProd ? firstProd.expiryDate : '',
      },
    ]);
    setPoPaid('');
    setPoEntryType('paid');
    setPoDate(new Date().toISOString().slice(0, 10));
    setPoSupplierInv('');
    setPoNotes('');
    setShowPurchaseModal(true);
  }

  function openEditPurchaseModal(po: Purchase) {
    setEditingPurchase(po);
    setPoSupplierId(String(po.supplierId));
    setPoSupplierInv(po.supplierInvoiceNo || '');
    setPoDate(po.purchaseDate || new Date().toISOString().slice(0, 10));
    const entryType: PurchaseEntryType =
      po.entryType === 'opening' || po.entryType === 'free' ? po.entryType : 'paid';
    setPoEntryType(entryType);
    setPoPaid(String(Number(po.paidAmount || 0)));
    setPoNotes(po.notes || '');
    setPoLines(
      (po.items || []).map((it) => {
        const matchedProd =
          (it.productId ? products.find((p) => p.id === it.productId) : undefined) ||
          products.find((p) => p.name.toLowerCase() === it.productName.toLowerCase()) ||
          products[0];
        return {
          productId: matchedProd ? String(matchedProd.id) : String(it.productId || ''),
          quantity: String(it.quantity),
          unitCost: String(Number(it.unitCost || 0)),
          batchNumber: it.batchNumber || '',
          expiryDate: it.expiryDate || '',
        };
      })
    );
    setShowPurchaseModal(true);
  }

  function updatePoLine(idx: number, patch: Partial<PurchaseLineDraft>) {
    setPoLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.productId) {
          const prod = products.find((p) => String(p.id) === patch.productId);
          if (prod) {
            next.unitCost = poEntryType === 'free' ? '0' : prod.purchasePrice;
            next.batchNumber = prod.batchNumber;
            next.expiryDate = prod.expiryDate;
          }
        }
        return next;
      })
    );
  }

  const poTotal = poLines.reduce((sum, l) => {
    const qty = Number(l.quantity) || 0;
    const cost = poEntryType === 'free' ? 0 : Number(l.unitCost) || 0;
    return sum + qty * cost;
  }, 0);

  async function handleSavePurchase(e: FormEvent) {
    e.preventDefault();
    setSavingPo(true);
    setError(null);
    try {
      const payload = {
        supplierId: Number(poSupplierId),
        supplierInvoiceNo: poSupplierInv,
        purchaseDate: poDate,
        entryType: poEntryType,
        paidAmount:
          poEntryType === 'free'
            ? 0
            : poPaid.trim() === ''
              ? poTotal
              : Number(poPaid),
        notes: poNotes,
        items: poLines.map((l) => ({
          productId: Number(l.productId),
          quantity: Number(l.quantity),
          unitCost: poEntryType === 'free' ? 0 : Number(l.unitCost),
          batchNumber: l.batchNumber,
          expiryDate: l.expiryDate,
        })),
      };
      if (editingPurchase) {
        await apiFetch(`/api/purchases/${editingPurchase.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/purchases', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowPurchaseModal(false);
      setEditingPurchase(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save purchase.');
    } finally {
      setSavingPo(false);
    }
  }

  async function handleSupplierPayment(e: FormEvent) {
    e.preventDefault();
    if (!paySupplierTarget) return;
    setSavingPay(true);
    setError(null);
    try {
      await apiFetch(`/api/suppliers/${paySupplierTarget.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(supPayAmt),
          paymentMethod: supPayMethod,
          notes: supPayNotes,
        }),
      });
      setPaySupplierTarget(null);
      setSupPayAmt('');
      setSupPayNotes('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setSavingPay(false);
    }
  }

  async function handleDeletePurchase(id: number) {
    setDeletingPurchaseId(id);
    setError(null);
    try {
      await apiFetch(`/api/purchases/${id}`, { method: 'DELETE' });
      setConfirmDeletePurchaseId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete purchase.');
      setConfirmDeletePurchaseId(null);
    } finally {
      setDeletingPurchaseId(null);
    }
  }

  async function handleDeleteSupplier(id: number) {
    setDeletingSupplierId(id);
    setError(null);
    try {
      await apiFetch(`/api/suppliers/${id}`, { method: 'DELETE' });
      setConfirmDeleteSupplierId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete supplier.');
      setConfirmDeleteSupplierId(null);
    } finally {
      setDeletingSupplierId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Purchases &amp; Suppliers
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            Record supplier restocks, auto-increment inventory &amp; settle vendor balances
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAddSupplierModal}
            className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs sm:text-sm font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Truck className="w-4 h-4" />
            Add Supplier
          </button>
          <button
            type="button"
            onClick={openNewPurchaseModal}
            disabled={suppliers.length === 0 || products.length === 0}
            className="px-4 py-2.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] disabled:opacity-50 text-[var(--pg-accent-fg)] text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Record Purchase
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

      {/* Sub-navigation tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-[var(--pg-surface)] rounded-lg border border-[var(--pg-border)]">
        <button
          type="button"
          onClick={() => setSubTab('purchases')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
            subTab === 'purchases'
              ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
              : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
          }`}
        >
          Purchase Invoices ({purchases.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('suppliers')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
            subTab === 'suppliers'
              ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
              : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
          }`}
        >
          Suppliers &amp; Balances ({suppliers.length})
        </button>
      </div>

      {subTab === 'purchases' ? (
        <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                  <th className="py-3 px-4 font-medium">PO Number</th>
                  <th className="py-3 px-3 font-medium">Supplier</th>
                  <th className="py-3 px-3 font-medium">Date</th>
                  <th className="py-3 px-3 font-medium">Items</th>
                  <th className="py-3 px-3 font-medium text-right">Total</th>
                  <th className="py-3 px-3 font-medium text-right">Paid</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)]">
                {purchases.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-12 text-center text-[var(--pg-muted)]"
                    >
                      No purchase invoices recorded yet. Add a supplier and products first.
                    </td>
                  </tr>
                ) : (
                  purchases.map((po) => (
                    <tr key={po.id} className="hover:bg-[var(--pg-hover)]">
                      <td className="py-3 px-4 font-mono text-[var(--pg-accent-text)] font-semibold">
                        <div>{po.purchaseNumber}</div>
                        <div className="text-[10px] font-normal text-[var(--pg-muted)]">
                          {po.entryType === 'opening'
                            ? 'Opening Stock'
                            : po.entryType === 'free'
                              ? 'Free / Promo'
                              : 'Purchase'}
                          {po.supplierInvoiceNo ? ` · Ref ${po.supplierInvoiceNo}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[var(--pg-text)] font-medium">
                        <div>{po.supplierName}</div>
                        {po.actorName && (
                          <div className="text-[10px] font-normal text-[var(--pg-muted)]">
                            By {po.actorName}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[var(--pg-text-2)]">
                        {po.purchaseDate}
                      </td>
                      <td className="py-3 px-3 text-[var(--pg-text-2)]">
                        {po.items
                          .map((i) => `${i.productName} (+${i.quantity})`)
                          .join(', ')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[var(--pg-text)] tabular-nums">
                        {formatINR(po.totalAmount)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[var(--pg-text-2)] tabular-nums">
                        {formatINR(po.paidAmount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`font-medium ${
                            po.paymentStatus === 'Paid'
                              ? 'text-[var(--pg-positive)]'
                              : po.paymentStatus === 'Partial'
                                ? 'text-[var(--pg-warn)]'
                                : 'text-[var(--pg-danger)]'
                          }`}
                        >
                          {po.paymentStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeletePurchaseId === po.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingPurchaseId === po.id}
                              onClick={() => handleDeletePurchase(po.id)}
                              className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                            >
                              {deletingPurchaseId === po.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePurchaseId(null)}
                              className="px-1.5 py-1 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-muted)]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditPurchaseModal(po)}
                              aria-label={`Edit purchase ${po.purchaseNumber}`}
                              className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePurchaseId(po.id)}
                              aria-label={`Delete purchase ${po.purchaseNumber}`}
                              className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                  <th className="py-3 px-4 font-medium">Supplier</th>
                  <th className="py-3 px-3 font-medium">Contact / GSTIN</th>
                  <th className="py-3 px-3 font-medium text-right">Total Purchased</th>
                  <th className="py-3 px-3 font-medium text-right">Total Paid</th>
                  <th className="py-3 px-3 font-medium text-right">Balance Payable</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)]">
                {suppliers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-[var(--pg-muted)]">
                      No suppliers added yet. Click &ldquo;Add Supplier&rdquo; to register your distributors.
                    </td>
                  </tr>
                ) : (
                  suppliers.map((s) => {
                    const payable = parseFloat(s.balancePayable);
                    return (
                      <tr key={s.id} className="hover:bg-[var(--pg-hover)]">
                        <td className="py-3 px-4">
                          <div className="font-medium text-[var(--pg-text)]">{s.name}</div>
                          <div className="text-[11px] text-[var(--pg-muted)]">{s.address}</div>
                        </td>
                        <td className="py-3 px-3 text-[var(--pg-text-2)]">
                          <div>
                            {s.contactPerson} · {s.mobile}
                          </div>
                          {s.gstin && (
                            <div className="text-[11px] font-mono text-[var(--pg-muted)]">
                              GSTIN {s.gstin}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[var(--pg-text)] tabular-nums">
                          {formatINR(s.totalPurchased)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[var(--pg-text-2)] tabular-nums">
                          {formatINR(s.totalPaid)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                            payable > 0 ? 'text-[var(--pg-warn)]' : 'text-[var(--pg-positive)]'
                          }`}
                        >
                          {formatINR(payable)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            {payable > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setPaySupplierTarget(s);
                                  setSupPayAmt(String(payable));
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--pg-accent-soft)] hover:opacity-90 border border-[var(--pg-accent)]/40 text-[var(--pg-accent-text)] text-xs font-semibold"
                              >
                                <IndianRupee className="w-3 h-3" />
                                Pay Vendor
                              </button>
                            ) : (
                              <span className="text-[var(--pg-muted)]">Settled</span>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditSupplierModal(s)}
                              aria-label={`Edit supplier ${s.name}`}
                              className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {confirmDeleteSupplierId === s.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingSupplierId === s.id}
                                  onClick={() => handleDeleteSupplier(s.id)}
                                  className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                                >
                                  {deletingSupplierId === s.id ? '...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSupplierId(null)}
                                  className="px-1.5 py-1 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-muted)]"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSupplierId(s.id)}
                                aria-label={`Delete supplier ${s.name}`}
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
      )}

      {/* Add / Edit Supplier Modal */}
      {showSupplierModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingSupplier ? 'Edit Supplier' : 'Add Supplier'}
        >
          <form
            onSubmit={handleSaveSupplier}
            className="w-full max-w-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingSupplier ? 'Edit Supplement Supplier' : 'Add Supplement Supplier'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowSupplierModal(false);
                  setEditingSupplier(null);
                }}
                aria-label="Close supplier modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)] hover:text-[var(--pg-text)]" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="s-name" className="block text-[var(--pg-text-2)] mb-1">
                  Supplier / Distributor Name
                </label>
                <input
                  id="s-name"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="s-contact" className="block text-[var(--pg-text-2)] mb-1">
                  Contact Person
                </label>
                <input
                  id="s-contact"
                  value={supContact}
                  onChange={(e) => setSupContact(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="s-mobile" className="block text-[var(--pg-text-2)] mb-1">
                  Mobile Number
                </label>
                <input
                  id="s-mobile"
                  required
                  value={supMobile}
                  onChange={(e) => setSupMobile(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="s-email" className="block text-[var(--pg-text-2)] mb-1">
                  Email
                </label>
                <input
                  id="s-email"
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="s-gstin" className="block text-[var(--pg-text-2)] mb-1">
                  GSTIN
                </label>
                <input
                  id="s-gstin"
                  value={supGstin}
                  onChange={(e) => setSupGstin(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="s-addr" className="block text-[var(--pg-text-2)] mb-1">
                  Address
                </label>
                <input
                  id="s-addr"
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowSupplierModal(false);
                  setEditingSupplier(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSup}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingSup
                  ? 'Saving...'
                  : editingSupplier
                    ? 'Save Changes'
                    : 'Save Supplier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record / Edit Stock Purchase Modal */}
      {showPurchaseModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={editingPurchase ? `Edit Purchase ${editingPurchase.purchaseNumber}` : 'Record Stock Purchase'}
        >
          <form
            onSubmit={handleSavePurchase}
            className="w-full max-w-3xl bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 text-xs my-auto shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingPurchase
                  ? `Edit Purchase · ${editingPurchase.purchaseNumber}`
                  : 'Record Product Purchase (Auto-Updates Stock)'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowPurchaseModal(false);
                  setEditingPurchase(null);
                }}
                aria-label="Close purchase modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)] hover:text-[var(--pg-text)]" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="po-sup" className="block text-[var(--pg-text-2)] mb-1">
                  Supplier
                </label>
                <select
                  id="po-sup"
                  required
                  value={poSupplierId}
                  onChange={(e) => setPoSupplierId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="po-type" className="block text-[var(--pg-text-2)] mb-1">
                  Entry Type
                </label>
                <select
                  id="po-type"
                  value={poEntryType}
                  onChange={(e) => setPoEntryType(e.target.value as PurchaseEntryType)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  <option value="paid">Paid Purchase</option>
                  <option value="opening">Opening Stock</option>
                  <option value="free">Free / Promotional</option>
                </select>
              </div>
              <div>
                <label htmlFor="po-ref" className="block text-[var(--pg-text-2)] mb-1">
                  Supplier Invoice No.
                </label>
                <input
                  id="po-ref"
                  value={poSupplierInv}
                  onChange={(e) => setPoSupplierInv(e.target.value)}
                  placeholder="e.g., INV/26-27/118"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="po-date" className="block text-[var(--pg-text-2)] mb-1">
                  Purchase Date
                </label>
                <input
                  id="po-date"
                  type="date"
                  required
                  value={poDate}
                  onChange={(e) => setPoDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--pg-text-2)]">Purchase Line Items</span>
                <button
                  type="button"
                  onClick={() => {
                    const p = products[0];
                    setPoLines((prev) => [
                      ...prev,
                      {
                        productId: p ? String(p.id) : '',
                        quantity: '5',
                        unitCost: p ? p.purchasePrice : '',
                        batchNumber: p ? p.batchNumber : '',
                        expiryDate: p ? p.expiryDate : '',
                      },
                    ]);
                  }}
                  className="text-[var(--pg-accent-text)] font-medium hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Row
                </button>
              </div>

              {poLines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 p-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] items-end"
                >
                  <div className="col-span-12 sm:col-span-4">
                    <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                      Product
                    </label>
                    <select
                      value={line.productId}
                      onChange={(e) =>
                        updatePoLine(idx, { productId: e.target.value })
                      }
                      className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                      Qty
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={line.quantity}
                      onChange={(e) =>
                        updatePoLine(idx, { quantity: e.target.value })
                      }
                      className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                      Cost (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      value={line.unitCost}
                      onChange={(e) =>
                        updatePoLine(idx, { unitCost: e.target.value })
                      }
                      className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <label className="block text-[11px] text-[var(--pg-muted)] mb-1">
                      Expiry
                    </label>
                    <input
                      type="date"
                      value={line.expiryDate}
                      onChange={(e) =>
                        updatePoLine(idx, { expiryDate: e.target.value })
                      }
                      className="w-full px-2 py-1.5 rounded bg-[var(--pg-surface)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-1 flex justify-end">
                    {poLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPoLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove line"
                        className="p-1.5 text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--pg-border)]">
              <div>
                <label htmlFor="po-paid" className="block text-[var(--pg-text-2)] mb-1">
                  Amount Paid Now (Total: {formatINR(poTotal)})
                </label>
                <input
                  id="po-paid"
                  type="number"
                  step="0.01"
                  min={0}
                  value={poPaid}
                  onChange={(e) => setPoPaid(e.target.value)}
                  placeholder={String(poTotal)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="po-notes" className="block text-[var(--pg-text-2)] mb-1">
                  Notes
                </label>
                <input
                  id="po-notes"
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Optional delivery notes"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowPurchaseModal(false);
                  setEditingPurchase(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPo}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingPo
                  ? 'Saving...'
                  : editingPurchase
                    ? 'Save Purchase Changes'
                    : 'Save Purchase & Update Stock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Supplier Payment Modal */}
      {paySupplierTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Record Supplier Payment"
        >
          <form
            onSubmit={handleSupplierPayment}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-4 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Pay {paySupplierTarget.name}
              </h2>
              <button
                type="button"
                onClick={() => setPaySupplierTarget(null)}
                aria-label="Close vendor payment modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)] hover:text-[var(--pg-text)]" />
              </button>
            </div>
            <div>
              <label htmlFor="sp-amt" className="block text-[var(--pg-text-2)] mb-1">
                Payment Amount (₹)
              </label>
              <input
                id="sp-amt"
                type="number"
                step="0.01"
                min={1}
                required
                value={supPayAmt}
                onChange={(e) => setSupPayAmt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
              />
            </div>
            <div>
              <label htmlFor="sp-mode" className="block text-[var(--pg-text-2)] mb-1">
                Payment Method
              </label>
              <select
                id="sp-mode"
                value={supPayMethod}
                onChange={(e) => setSupPayMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              >
                <option value="Bank Transfer">Bank Transfer / NEFT</option>
                <option value="UPI">UPI</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
            <div>
              <label htmlFor="sp-notes" className="block text-[var(--pg-text-2)] mb-1">
                Reference / Notes
              </label>
              <input
                id="sp-notes"
                value={supPayNotes}
                onChange={(e) => setSupPayNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaySupplierTarget(null)}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPay}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingPay ? 'Processing...' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

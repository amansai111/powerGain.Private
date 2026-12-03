import { useState } from 'react';
import { Check, Download, MessageCircle, Printer, Trash2, X } from 'lucide-react';
import type { Invoice, UserRole } from '../types/store';
import { apiFetch } from '../utils/api';
import { buildWhatsAppInvoiceMessage, formatINR } from '../utils/billingMath';
import { downloadInvoicePdf } from '../utils/exportUtils';
import { STORE_INFO } from '../utils/theme';

interface InvoiceReceiptModalProps {
  invoice: Invoice;
  userRole?: UserRole;
  onClose: () => void;
  onDeleted?: () => void;
}

export function InvoiceReceiptModal({
  invoice,
  userRole,
  onClose,
  onDeleted,
}: InvoiceReceiptModalProps) {
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDeleteInvoice() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/invoices/${invoice.id}`, {
        method: 'DELETE',
      });
      onDeleted?.();
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete invoice.');
      setConfirmingDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const handlePrint = () => {
    window.print();
  };

  const handleWhatsAppShare = async () => {
    const items = invoice.items || [];
    const text = buildWhatsAppInvoiceMessage({
      invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.customerName,
      customerAddress: invoice.customerAddress,
      createdAt: invoice.createdAt,
      items: items.map((i) => ({
        productName: i.productName,
        quantity: i.quantity,
        lineTotal: i.lineTotal,
      })),
      subtotal: invoice.subtotal,
      discountAmount: invoice.discountAmount,
      totalTax: invoice.totalTax,
      totalAmount: invoice.totalAmount,
      paymentMethod: invoice.paymentMethod,
    });

    const cleanPhone = invoice.customerMobile.replace(/\D/g, '');
    const phonePrefix =
      cleanPhone.length === 10
        ? `91${cleanPhone}`
        : cleanPhone.length >= 11
          ? cleanPhone
          : '';
    const waUrl = phonePrefix
      ? `https://wa.me/${phonePrefix}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 3000);
    } catch {
      // ignore clipboard denial
    }

    const a = document.createElement('a');
    a.href = waUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const items = invoice.items || [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice ${invoice.invoiceNumber}`}
    >
      <div className="w-full max-w-2xl bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl overflow-hidden my-auto shadow-xl">
        {/* Action Header (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)]">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
              Tax Invoice · {invoice.invoiceNumber}
            </h2>
            <p className="text-xs text-[var(--pg-muted)]">
              Saved to database · Inventory updated
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={() => downloadInvoicePdf(invoice)}
              className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={handleWhatsAppShare}
              className="px-3 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-xs font-semibold text-[var(--pg-accent-fg)] flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedMsg ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  WhatsApp Opened
                </>
              ) : (
                <>
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </>
              )}
            </button>
            {userRole === 'admin' && (
              confirmingDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDeleteInvoice}
                    className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {deleting ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmingDelete(false)}
                    className="px-2.5 py-2 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border)] text-xs text-[var(--pg-text-2)]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  aria-label={`Delete invoice ${invoice.invoiceNumber}`}
                  className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-danger)] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice preview"
              className="p-2 rounded-lg text-[var(--pg-muted)] hover:text-[var(--pg-text)] hover:bg-[var(--pg-hover)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {deleteError && (
          <div
            role="alert"
            className="no-print mx-5 mt-3 px-3.5 py-2 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs"
          >
            {deleteError}
          </div>
        )}

        {/* Printable Invoice Body */}
        <div className="print-only p-6 space-y-5 text-sm">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[var(--pg-border)]">
            <div>
              <div className="font-display text-lg font-bold text-[var(--pg-accent-text)]">
                {STORE_INFO.name}
              </div>
              <div className="text-xs text-[var(--pg-muted)] mt-0.5">
                {STORE_INFO.address}
              </div>
              <div className="text-xs text-[var(--pg-muted)] mt-0.5">
                Ph: {STORE_INFO.contactNumber} · GST Tax Invoice · Supply:{' '}
                {invoice.gstType === 'IGST' ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}
              </div>
            </div>
            <div className="sm:text-right font-mono text-xs space-y-1">
              <div className="text-[var(--pg-text)] font-semibold">{invoice.invoiceNumber}</div>
              <div className="text-[var(--pg-muted)]">
                {new Date(invoice.createdAt).toLocaleString('en-IN')}
              </div>
              <div className="text-[var(--pg-text-2)]">Payment: {invoice.paymentMethod}</div>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex flex-wrap justify-between gap-2">
              <div>
                <span className="text-[var(--pg-muted)]">Customer: </span>
                <span className="text-[var(--pg-text)] font-medium">{invoice.customerName}</span>
              </div>
              {invoice.customerMobile && (
                <div>
                  <span className="text-[var(--pg-muted)]">Mobile: </span>
                  <span className="font-mono text-[var(--pg-text-2)]">{invoice.customerMobile}</span>
                </div>
              )}
            </div>
            {invoice.customerAddress && invoice.customerAddress.trim() !== '' && (
              <div className="px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]">
                <span className="text-[var(--pg-muted)] font-medium">Delivery Address: </span>
                <span className="text-[var(--pg-text)]">{invoice.customerAddress}</span>
              </div>
            )}
          </div>

          <div className="overflow-x-auto border border-[var(--pg-border)] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                  <th className="py-2.5 px-3 font-medium">Product</th>
                  <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rate</th>
                  <th className="py-2.5 px-3 font-medium text-right">GST %</th>
                  <th className="py-2.5 px-3 font-medium text-right">Tax</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)] font-mono tabular-nums">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-3 font-sans text-[var(--pg-text)]">
                      <div>{item.productName}</div>
                      {item.barcode && (
                        <div className="text-[11px] font-mono text-[var(--pg-muted)]">{item.barcode}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--pg-text-2)]">{item.quantity}</td>
                    <td className="py-2.5 px-3 text-right text-[var(--pg-text-2)]">
                      {formatINR(item.unitPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--pg-muted)]">
                      {Number(item.gstRate).toFixed(0)}%
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--pg-text-2)]">
                      {formatINR(item.taxAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-[var(--pg-text)]">
                      {formatINR(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col items-end gap-1.5 text-xs font-mono tabular-nums pt-2">
            <div className="flex justify-between w-64 text-[var(--pg-muted)]">
              <span className="font-sans">Taxable Subtotal</span>
              <span>{formatINR(invoice.subtotal)}</span>
            </div>
            {invoice.gstType === 'IGST' ? (
              <div className="flex justify-between w-64 text-[var(--pg-muted)]">
                <span className="font-sans">IGST</span>
                <span>{formatINR(invoice.igstAmount)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between w-64 text-[var(--pg-muted)]">
                  <span className="font-sans">CGST</span>
                  <span>{formatINR(invoice.cgstAmount)}</span>
                </div>
                <div className="flex justify-between w-64 text-[var(--pg-muted)]">
                  <span className="font-sans">SGST</span>
                  <span>{formatINR(invoice.sgstAmount)}</span>
                </div>
              </>
            )}
            {Number(invoice.discountAmount) > 0 && (
              <div className="flex justify-between w-64 text-[var(--pg-accent-text)]">
                <span className="font-sans">Discount</span>
                <span>-{formatINR(invoice.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between w-64 pt-2 border-t border-[var(--pg-border)] text-sm font-bold text-[var(--pg-text)]">
              <span className="font-sans">Payable Total</span>
              <span className="text-[var(--pg-accent-text)]">{formatINR(invoice.totalAmount)}</span>
            </div>
            <div className="flex justify-between w-64 text-[var(--pg-muted)]">
              <span className="font-sans">Paid ({invoice.paymentMethod})</span>
              <span>{formatINR(invoice.paidAmount)}</span>
            </div>
            {Number(invoice.balanceDue) > 0 && (
              <div className="flex justify-between w-64 text-[var(--pg-warn)]">
                <span className="font-sans">Balance Due</span>
                <span>{formatINR(invoice.balanceDue)}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

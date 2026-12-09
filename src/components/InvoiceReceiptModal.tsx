import { useState } from 'react';
import { Check, Download, Edit3, MessageCircle, Printer, Trash2, X } from 'lucide-react';
import type { Invoice, UserRole } from '../types/store';
import { apiFetch } from '../utils/api';
import { buildWhatsAppInvoiceMessage, formatINR } from '../utils/billingMath';
import { createInvoicePdfBlob, downloadInvoicePdf } from '../utils/exportUtils';
import { STORE_INFO } from '../utils/theme';

interface InvoiceReceiptModalProps {
  invoice: Invoice;
  userRole?: UserRole;
  onClose: () => void;
  onEdit?: () => void;
  onDeleted?: () => void;
}

export function InvoiceReceiptModal({
  invoice,
  userRole: _userRole,
  onClose,
  onEdit,
  onDeleted,
}: InvoiceReceiptModalProps) {
  const [printMode, setPrintMode] = useState<'a4' | 'thermal'>('a4');
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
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
      customerType: invoice.customerType,
      customerAddress: invoice.customerAddress,
      createdAt: invoice.createdAt,
      items: items.map((i) => ({
        productName: i.productName,
        quantity: i.quantity,
        lineTotal: i.lineTotal,
        itemTag: i.itemTag,
      })),
      subtotal: invoice.subtotal,
      discountAmount: invoice.discountAmount,
      totalTax: invoice.totalTax,
      roundOffAmount: invoice.roundOffAmount,
      totalAmount: invoice.totalAmount,
      paymentMethod: invoice.paymentMethod,
    });

    const { blob, filename } = createInvoicePdfBlob(invoice, printMode);
    const pdfFile = new File([blob], filename, { type: 'application/pdf' });

    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };

    if (typeof nav.share === 'function' && nav.canShare?.({ files: [pdfFile] })) {
      try {
        await nav.share({
          title: `${STORE_INFO.name} - ${invoice.invoiceNumber}`,
          text,
          files: [pdfFile],
        });
        setCopiedMsg(true);
        setShareNotice(`Shared ${filename} successfully.`);
        setTimeout(() => setCopiedMsg(false), 3000);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    // Fallback: download the PDF and open WhatsApp chat with invoice summary
    const blobUrl = URL.createObjectURL(blob);
    const dlLink = document.createElement('a');
    dlLink.href = blobUrl;
    dlLink.download = filename;
    document.body.appendChild(dlLink);
    dlLink.click();
    dlLink.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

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
    } catch {
      // ignore clipboard denial
    }

    setCopiedMsg(true);
    setShareNotice(`Saved ${filename} — attach this PDF inside the opened WhatsApp chat.`);
    setTimeout(() => setCopiedMsg(false), 4000);

    const a = document.createElement('a');
    a.href = waUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const items = invoice.items || [];
  const isGstBill = Number(invoice.totalTax) > 0;
  const splitCash = Number(invoice.splitCashAmount || 0);
  const splitUpi = Number(invoice.splitUpiAmount || 0);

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
              {isGstBill ? 'Tax Invoice' : 'Retail Bill'} · {invoice.invoiceNumber}
            </h2>
            <p className="text-xs text-[var(--pg-muted)]">
              {STORE_INFO.name} · Inventory updated
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--pg-surface)] border border-[var(--pg-border-strong)] text-[11px]">
              <button
                type="button"
                onClick={() => setPrintMode('a4')}
                className={`px-2 py-1 rounded-md font-medium ${
                  printMode === 'a4'
                    ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                    : 'text-[var(--pg-muted)]'
                }`}
              >
                A4 View
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('thermal')}
                className={`px-2 py-1 rounded-md font-medium ${
                  printMode === 'thermal'
                    ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                    : 'text-[var(--pg-muted)]'
                }`}
              >
                80mm Thermal
              </button>
            </div>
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
              onClick={() => downloadInvoicePdf(invoice, 'a4')}
              className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              A4 PDF
            </button>
            <button
              type="button"
              onClick={() => downloadInvoicePdf(invoice, 'thermal')}
              className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              80mm PDF
            </button>
            <button
              type="button"
              onClick={handleWhatsAppShare}
              className="px-3 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-xs font-semibold text-[var(--pg-accent-fg)] flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedMsg ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  WhatsApp PDF Ready
                </>
              ) : (
                <>
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp PDF
                </>
              )}
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                aria-label={`Edit invoice ${invoice.invoiceNumber}`}
                className="px-3 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Bill
              </button>
            )}
            {confirmingDelete ? (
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

        {shareNotice && (
          <div className="no-print mx-5 mt-3 px-3.5 py-2 rounded-lg bg-[var(--pg-accent-soft)] border border-[var(--pg-border-strong)] text-[var(--pg-text)] text-xs">
            {shareNotice}
          </div>
        )}

        {deleteError && (
          <div
            role="alert"
            className="no-print mx-5 mt-3 px-3.5 py-2 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs"
          >
            {deleteError}
          </div>
        )}

        {/* Printable Invoice Body */}
        {printMode === 'thermal' ? (
          <div className="print-only print-thermal-80mm max-w-[320px] mx-auto my-4 p-4 rounded-lg border border-dashed border-[var(--pg-border-strong)] bg-[var(--pg-surface)] font-mono text-[11px] space-y-2.5">
            <div className="text-center border-b border-dashed border-[var(--pg-border-strong)] pb-2">
              <div className="font-bold text-sm text-[var(--pg-text)]">
                {STORE_INFO.name}
              </div>
              <div className="text-[10px] text-[var(--pg-muted)]">{STORE_INFO.address}</div>
              <div className="text-[10px] text-[var(--pg-muted)]">
                Ph: {STORE_INFO.contactNumber}
              </div>
            </div>

            <div className="space-y-0.5 text-[10px] border-b border-dashed border-[var(--pg-border-strong)] pb-2">
              <div className="flex justify-between">
                <span>Bill: {invoice.invoiceNumber}</span>
                <span>{isGstBill ? 'GST' : 'Retail'}</span>
              </div>
              <div className="flex justify-between">
                <span>{new Date(invoice.createdAt).toLocaleDateString('en-IN')}</span>
                <span>{invoice.paymentMethod}</span>
              </div>
              <div>
                Cust: {invoice.customerName}
                {invoice.customerType && invoice.customerType !== 'Retail'
                  ? ` (${invoice.customerType})`
                  : ''}
              </div>
              {invoice.customerMobile && <div>Mob: {invoice.customerMobile}</div>}
            </div>

            <div className="space-y-1.5 border-b border-dashed border-[var(--pg-border-strong)] pb-2">
              {items.map((item) => (
                <div key={item.id} className="space-y-0.5">
                  <div className="font-semibold text-[var(--pg-text)]">
                    {item.productName}
                    {item.itemTag && item.itemTag !== 'normal'
                      ? ` [${item.itemTag.toUpperCase()}]`
                      : ''}
                  </div>
                  <div className="flex justify-between text-[10px] text-[var(--pg-text-2)]">
                    <span>
                      {item.quantity} x {formatINR(item.unitPrice)}
                    </span>
                    <span className="font-semibold text-[var(--pg-text)]">
                      {formatINR(item.lineTotal)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-[10px] tabular-nums">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatINR(invoice.subtotal)}</span>
              </div>
              {isGstBill && (
                <div className="flex justify-between">
                  <span>GST ({invoice.gstType === 'IGST' ? 'IGST' : 'CGST+SGST'})</span>
                  <span>{formatINR(invoice.totalTax)}</span>
                </div>
              )}
              {Number(invoice.discountAmount) > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>-{formatINR(invoice.discountAmount)}</span>
                </div>
              )}
              {Number(invoice.roundOffAmount || 0) !== 0 && (
                <div className="flex justify-between">
                  <span>Round Off</span>
                  <span>{formatINR(invoice.roundOffAmount || 0)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-xs pt-1 border-t border-dashed border-[var(--pg-border-strong)]">
                <span>TOTAL</span>
                <span>{formatINR(invoice.totalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span>Paid ({invoice.paymentMethod})</span>
                <span>{formatINR(invoice.paidAmount)}</span>
              </div>
              {Number(invoice.balanceDue) > 0 && (
                <div className="flex justify-between font-semibold text-[var(--pg-warn)]">
                  <span>Balance Due</span>
                  <span>{formatINR(invoice.balanceDue)}</span>
                </div>
              )}
            </div>

            <div className="text-center text-[10px] text-[var(--pg-muted)] pt-2 border-t border-dashed border-[var(--pg-border-strong)]">
              Thank you for shopping at PowerGain!
            </div>
          </div>
        ) : (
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
                  Ph: {STORE_INFO.contactNumber} ·{' '}
                  {isGstBill
                    ? `GST Tax Invoice · ${invoice.gstType === 'IGST' ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}`
                    : 'Non-GST Retail Bill'}
                </div>
              </div>
              <div className="sm:text-right font-mono text-xs space-y-1">
                <div className="text-[var(--pg-text)] font-semibold">{invoice.invoiceNumber}</div>
                <div className="text-[var(--pg-muted)]">
                  {new Date(invoice.createdAt).toLocaleString('en-IN')}
                </div>
                <div className="text-[var(--pg-text-2)]">
                  Payment: {invoice.paymentMethod}
                  {invoice.paymentMethod === 'Split' && (splitCash > 0 || splitUpi > 0)
                    ? ` (Cash ${formatINR(splitCash)} + UPI ${formatINR(splitUpi)})`
                    : ''}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <span className="text-[var(--pg-muted)]">Customer: </span>
                  <span className="text-[var(--pg-text)] font-medium">
                    {invoice.customerName}
                  </span>
                  {invoice.customerType && invoice.customerType !== 'Retail' && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-[var(--pg-accent-soft)] text-[var(--pg-accent-text)] text-[10px] font-medium">
                      {invoice.customerType}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {invoice.customerMobile && (
                    <span>
                      <span className="text-[var(--pg-muted)]">Mobile: </span>
                      <span className="font-mono text-[var(--pg-text-2)]">
                        {invoice.customerMobile}
                      </span>
                    </span>
                  )}
                </div>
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
                        <div>
                          {item.productName}
                          {item.itemTag && item.itemTag !== 'normal' && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[10px] font-mono uppercase">
                              {item.itemTag}
                            </span>
                          )}
                        </div>
                        {item.barcode && (
                          <div className="text-[11px] font-mono text-[var(--pg-muted)]">
                            {item.barcode}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[var(--pg-text-2)]">
                        {item.quantity}
                      </td>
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
              {isGstBill &&
                (invoice.gstType === 'IGST' ? (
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
                ))}
              {Number(invoice.discountAmount) > 0 && (
                <div className="flex justify-between w-64 text-[var(--pg-accent-text)]">
                  <span className="font-sans">Discount</span>
                  <span>-{formatINR(invoice.discountAmount)}</span>
                </div>
              )}
              {Number(invoice.roundOffAmount || 0) !== 0 && (
                <div className="flex justify-between w-64 text-[var(--pg-muted)]">
                  <span className="font-sans">Round Off</span>
                  <span>{formatINR(invoice.roundOffAmount || 0)}</span>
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

            <div className="pt-4 mt-4 border-t border-[var(--pg-border)] text-center space-y-0.5">
              <div className="text-xs font-semibold text-[var(--pg-text)]">
                Thank you for shopping at PowerGain!
              </div>
              <div className="text-[11px] text-[var(--pg-muted)]">
                {STORE_INFO.name} · Narangi, Guwahati - 781026
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

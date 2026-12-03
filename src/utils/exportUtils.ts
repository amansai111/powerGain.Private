import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { Invoice } from '../types/store';

function fmtPlainINR(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  const safe = Number.isFinite(num) ? num : 0;
  return `Rs. ${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function downloadInvoicePdf(invoice: Invoice) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  // Header band
  doc.setFillColor(6, 6, 8);
  doc.rect(0, 0, 595, 92, 'F');

  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('POWERGAIN SUPPLEMENTS STORE', 40, 38);

  doc.setTextColor(228, 228, 231);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Bonda Gaon, Opposite Assam Roofing Limited, Narangi, Guwahati - 781026  |  Ph: 9365329917', 40, 58);
  doc.text(`Tax Invoice (GST)  |  Invoice No: ${invoice.invoiceNumber}`, 40, 74);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Date: ${new Date(invoice.createdAt).toLocaleDateString('en-IN')}`,
    430,
    58
  );
  doc.text(`Mode: ${invoice.paymentMethod}`, 430, 74);

  // Customer info
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Billed To:', 40, 122);
  doc.setFont('helvetica', 'normal');
  doc.text(invoice.customerName, 40, 138);
  let leftY = 154;
  if (invoice.customerMobile) {
    doc.text(`Mobile: ${invoice.customerMobile}`, 40, leftY);
    leftY += 16;
  }
  const deliveryAddr = invoice.customerAddress?.trim();
  if (deliveryAddr) {
    doc.setFontSize(9.5);
    const addrLines = doc.splitTextToSize(`Delivery Address: ${deliveryAddr}`, 255) as string[];
    doc.text(addrLines, 40, leftY);
    leftY += addrLines.length * 13;
    doc.setFontSize(11);
  }
  doc.text(
    `Supply Type: ${
      invoice.gstType === 'IGST' ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'
    }`,
    320,
    138
  );

  const items = invoice.items || [];
  autoTable(doc, {
    startY: Math.max(175, leftY + 8),
    head: [['Item', 'Barcode', 'Qty', 'Rate', 'GST %', 'Taxable', 'GST', 'Total']],
    body: items.map((it) => [
      it.productName,
      it.barcode,
      String(it.quantity),
      fmtPlainINR(it.unitPrice),
      `${Number(it.gstRate).toFixed(0)}%`,
      fmtPlainINR(it.taxableAmount),
      fmtPlainINR(it.taxAmount),
      fmtPlainINR(it.lineTotal),
    ]),
    headStyles: { fillColor: [245, 183, 0], textColor: [9, 9, 11], fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 6 },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 320;
  let y = finalY + 24;

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Taxable Subtotal: ${fmtPlainINR(invoice.subtotal)}`, 360, y);
  y += 16;
  if (invoice.gstType === 'IGST') {
    doc.text(`IGST: ${fmtPlainINR(invoice.igstAmount)}`, 360, y);
    y += 16;
  } else {
    doc.text(`CGST: ${fmtPlainINR(invoice.cgstAmount)}`, 360, y);
    y += 16;
    doc.text(`SGST: ${fmtPlainINR(invoice.sgstAmount)}`, 360, y);
    y += 16;
  }
  if (Number(invoice.discountAmount) > 0) {
    doc.text(`Discount Applied: -${fmtPlainINR(invoice.discountAmount)}`, 360, y);
    y += 16;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Total Payable: ${fmtPlainINR(invoice.totalAmount)}`, 360, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Paid: ${fmtPlainINR(invoice.paidAmount)}  |  Balance Due: ${fmtPlainINR(invoice.balanceDue)}`, 360, y + 24);

  doc.setFontSize(9);
  doc.setTextColor(113, 113, 122);
  doc.text('Thank you for shopping at PowerGain Supplements Store, Narangi, Guwahati - 781026.', 40, 790);

  doc.save(`${invoice.invoiceNumber}.pdf`);
}

export function downloadReportPdf(
  title: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filename: string
) {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  doc.setFillColor(6, 6, 8);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 68, 'F');
  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('POWERGAIN SUPPLEMENTS STORE — NARANGI, GUWAHATI - 781026', 36, 30);
  doc.setTextColor(244, 244, 245);
  doc.setFontSize(11);
  doc.text(`${title}  ·  Generated ${new Date().toLocaleDateString('en-IN')}`, 36, 50);

  autoTable(doc, {
    startY: 86,
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c))),
    headStyles: { fillColor: [245, 183, 0], textColor: [9, 9, 11], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 5 },
  });

  doc.save(filename);
}

export function downloadReportExcel(
  sheetName: string,
  filename: string,
  rows: Array<Record<string, string | number>>
) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, filename);
}

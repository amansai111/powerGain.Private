import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { Invoice } from '../types/store';

import { STORE_INFO } from './theme';

export type InvoicePdfFormat = 'a4' | 'thermal';

function fmtPlainINR(value: string | number): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  const safe = Number.isFinite(num) ? num : 0;
  return `Rs. ${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getInvoiceFilename(invoiceNumber: string, format: InvoicePdfFormat): string {
  const safeNo = (invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_');
  return format === 'thermal' ? `${safeNo}-80mm.pdf` : `${safeNo}-A4.pdf`;
}

function buildA4InvoicePdf(invoice: Invoice): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;
  const rightX = pageWidth - margin;
  const isGstBill = Number(invoice.totalTax) > 0;
  const items = invoice.items || [];

  // Measure left header block carefully so wrapped lines never overlap right metadata
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const addressLines = doc.splitTextToSize(STORE_INFO.address, 300) as string[];
  const phoneLines = doc.splitTextToSize(`Ph: ${STORE_INFO.contactNumber}`, 300) as string[];

  const splitCash = Number(invoice.splitCashAmount || 0);
  const splitUpi = Number(invoice.splitUpiAmount || 0);
  const modeLabel =
    invoice.paymentMethod === 'Split' && (splitCash > 0 || splitUpi > 0)
      ? `Split (Cash ${fmtPlainINR(splitCash)} + UPI ${fmtPlainINR(splitUpi)})`
      : invoice.paymentMethod;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const modeLines = doc.splitTextToSize(`Mode: ${modeLabel}`, 195) as string[];

  const leftHeaderEnd = 42 + addressLines.length * 12 + phoneLines.length * 12 + 12;
  const rightHeaderEnd = 78 + modeLines.length * 11 + 12;
  const headerH = Math.max(100, leftHeaderEnd, rightHeaderEnd);

  doc.setFillColor(6, 6, 8);
  doc.rect(0, 0, pageWidth, headerH, 'F');

  // Left header: Brand, Address, All Phone Numbers
  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(STORE_INFO.name.toUpperCase(), margin, 32);

  doc.setTextColor(228, 228, 231);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  let hLeftY = 48;
  doc.text(addressLines, margin, hLeftY);
  hLeftY += addressLines.length * 12 + 2;
  doc.text(phoneLines, margin, hLeftY);

  // Right header: Bill Type, Invoice No, Date, Payment Mode
  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(isGstBill ? 'TAX INVOICE (GST)' : 'RETAIL BILL (NON-GST)', rightX, 32, {
    align: 'right',
  });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Invoice: ${invoice.invoiceNumber}`, rightX, 48, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const invDateStr = new Date(invoice.createdAt).toLocaleDateString('en-IN');
  doc.text(`Date: ${invDateStr}`, rightX, 63, { align: 'right' });
  doc.text(modeLines, rightX, 78, { align: 'right' });

  // Customer & Supply Info section (strictly separated left/right columns)
  let leftY = headerH + 22;
  let rightY = headerH + 22;

  doc.setTextColor(113, 113, 122);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('BILLED TO', margin, leftY);
  leftY += 14;

  doc.setTextColor(24, 24, 27);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  const custTitle = `${invoice.customerName}${
    invoice.customerType && invoice.customerType !== 'Retail'
      ? ` (${invoice.customerType})`
      : ''
  }`;
  const custNameLines = doc.splitTextToSize(custTitle, 290) as string[];
  doc.text(custNameLines, margin, leftY);
  leftY += custNameLines.length * 13;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(63, 63, 70);
  if (invoice.customerMobile) {
    doc.text(`Mobile: ${invoice.customerMobile}`, margin, leftY);
    leftY += 13;
  }
  const deliveryAddr = invoice.customerAddress?.trim();
  if (deliveryAddr) {
    const addrLines = doc.splitTextToSize(`Delivery Address: ${deliveryAddr}`, 290) as string[];
    doc.text(addrLines, margin, leftY);
    leftY += addrLines.length * 12 + 2;
  }

  doc.setTextColor(113, 113, 122);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('BILLING DETAILS', rightX, rightY, { align: 'right' });
  rightY += 14;

  doc.setTextColor(24, 24, 27);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const supplyLabel = isGstBill
    ? invoice.gstType === 'IGST'
      ? 'Inter-State (IGST)'
      : 'Intra-State (CGST + SGST)'
    : 'Non-GST Retail Supply';
  doc.text(supplyLabel, rightX, rightY, { align: 'right' });
  rightY += 13;
  doc.text(
    `Status: ${Number(invoice.balanceDue) > 0 ? 'Balance Due' : 'Paid'}`,
    rightX,
    rightY,
    { align: 'right' }
  );
  rightY += 13;

  const tableStartY = Math.max(leftY, rightY) + 12;

  if (isGstBill) {
    autoTable(doc, {
      startY: tableStartY,
      margin: { left: margin, right: margin, bottom: 66 },
      tableWidth: contentWidth,
      head: [['Item Description', 'Qty', 'Rate', 'GST %', 'Taxable', 'GST', 'Total']],
      body: items.map((it) => {
        const tag =
          it.itemTag && it.itemTag !== 'normal' ? ` [${it.itemTag.toUpperCase()}]` : '';
        const nameWithCode = it.barcode
          ? `${it.productName}${tag}\n${it.barcode}`
          : `${it.productName}${tag}`;
        return [
          nameWithCode,
          String(it.quantity),
          fmtPlainINR(it.unitPrice),
          `${Number(it.gstRate).toFixed(0)}%`,
          fmtPlainINR(it.taxableAmount),
          fmtPlainINR(it.taxAmount),
          fmtPlainINR(it.lineTotal),
        ];
      }),
      headStyles: {
        fillColor: [245, 183, 0],
        textColor: [9, 9, 11],
        fontStyle: 'bold',
        fontSize: 8.5,
        cellPadding: { top: 6, right: 5, bottom: 6, left: 5 },
      },
      styles: {
        fontSize: 8.5,
        cellPadding: { top: 6, right: 5, bottom: 6, left: 5 },
        overflow: 'linebreak',
        valign: 'middle',
        textColor: [24, 24, 27],
      },
      alternateRowStyles: { fillColor: [250, 250, 250] },
      columnStyles: {
        0: { cellWidth: 165, halign: 'left' },
        1: { cellWidth: 32, halign: 'right' },
        2: { cellWidth: 74, halign: 'right' },
        3: { cellWidth: 40, halign: 'right' },
        4: { cellWidth: 78, halign: 'right' },
        5: { cellWidth: 56, halign: 'right' },
        6: { cellWidth: 78.28, halign: 'right', fontStyle: 'bold' },
      },
    });
  } else {
    autoTable(doc, {
      startY: tableStartY,
      margin: { left: margin, right: margin, bottom: 66 },
      tableWidth: contentWidth,
      head: [['Item Description', 'Qty', 'Rate', 'Amount']],
      body: items.map((it) => {
        const tag =
          it.itemTag && it.itemTag !== 'normal' ? ` [${it.itemTag.toUpperCase()}]` : '';
        const nameWithCode = it.barcode
          ? `${it.productName}${tag}\n${it.barcode}`
          : `${it.productName}${tag}`;
        return [
          nameWithCode,
          String(it.quantity),
          fmtPlainINR(it.unitPrice),
          fmtPlainINR(it.lineTotal),
        ];
      }),
      headStyles: {
        fillColor: [245, 183, 0],
        textColor: [9, 9, 11],
        fontStyle: 'bold',
        fontSize: 9,
        cellPadding: { top: 7, right: 7, bottom: 7, left: 7 },
      },
      styles: {
        fontSize: 9,
        cellPadding: { top: 7, right: 7, bottom: 7, left: 7 },
        overflow: 'linebreak',
        valign: 'middle',
        textColor: [24, 24, 27],
      },
      alternateRowStyles: { fillColor: [250, 250, 250] },
      columnStyles: {
        0: { cellWidth: 283.28, halign: 'left' },
        1: { cellWidth: 48, halign: 'right' },
        2: { cellWidth: 96, halign: 'right' },
        3: { cellWidth: 96, halign: 'right', fontStyle: 'bold' },
      },
    });
  }

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 320;

  // Build totals rows cleanly inside a right-aligned summary box
  const summaryRows: Array<{ label: string; value: string; bold?: boolean; divider?: boolean }> = [
    { label: isGstBill ? 'Taxable Subtotal' : 'Subtotal', value: fmtPlainINR(invoice.subtotal) },
  ];
  if (isGstBill) {
    if (invoice.gstType === 'IGST') {
      summaryRows.push({ label: 'IGST', value: fmtPlainINR(invoice.igstAmount) });
    } else {
      summaryRows.push({ label: 'CGST', value: fmtPlainINR(invoice.cgstAmount) });
      summaryRows.push({ label: 'SGST', value: fmtPlainINR(invoice.sgstAmount) });
    }
  }
  if (Number(invoice.discountAmount) > 0) {
    summaryRows.push({ label: 'Discount', value: `-${fmtPlainINR(invoice.discountAmount)}` });
  }
  if (Number(invoice.roundOffAmount || 0) !== 0) {
    summaryRows.push({
      label: 'Round Off',
      value: fmtPlainINR(invoice.roundOffAmount || 0),
    });
  }
  summaryRows.push({
    label: 'Payable Total',
    value: fmtPlainINR(invoice.totalAmount),
    bold: true,
    divider: true,
  });
  summaryRows.push({
    label: `Paid (${invoice.paymentMethod})`,
    value: fmtPlainINR(invoice.paidAmount),
  });
  if (Number(invoice.balanceDue) > 0) {
    summaryRows.push({
      label: 'Balance Due',
      value: fmtPlainINR(invoice.balanceDue),
      bold: true,
    });
  }

  const rowStep = 17;
  const boxHeight = summaryRows.length * rowStep + 20;
  let boxTopY = finalY + 18;
  if (boxTopY + boxHeight + 66 > pageHeight) {
    doc.addPage();
    boxTopY = 44;
  }

  const boxX = 315;
  const boxWidth = rightX - boxX;
  doc.setFillColor(250, 248, 242);
  doc.setDrawColor(228, 228, 231);
  doc.roundedRect(boxX, boxTopY, boxWidth, boxHeight, 4, 4, 'FD');

  let sy = boxTopY + 18;
  for (const row of summaryRows) {
    if (row.divider) {
      doc.setDrawColor(212, 212, 216);
      doc.line(boxX + 10, sy - 11, rightX - 10, sy - 11);
      sy += 4;
    }
    doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
    doc.setFontSize(row.bold ? 10.5 : 9.2);
    doc.setTextColor(row.bold ? 24 : 63, row.bold ? 24 : 63, row.bold ? 27 : 70);
    doc.text(row.label, boxX + 12, sy);
    doc.text(row.value, rightX - 12, sy, { align: 'right' });
    sy += rowStep;
  }

  // Bottom Footer on the last page ("Thank you for shopping at PowerGain!")
  doc.setDrawColor(228, 228, 231);
  doc.line(margin, pageHeight - 54, rightX, pageHeight - 54);

  doc.setTextColor(24, 24, 27);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Thank you for shopping at PowerGain!', pageWidth / 2, pageHeight - 36, {
    align: 'center',
  });

  doc.setTextColor(113, 113, 122);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `${STORE_INFO.name} · Narangi, Guwahati - 781026`,
    pageWidth / 2,
    pageHeight - 22,
    { align: 'center' }
  );

  return doc;
}

function renderThermalContent(doc: jsPDF, invoice: Invoice): number {
  const pageWidth = 226.77; // 80mm in points
  const margin = 10;
  const contentWidth = pageWidth - margin * 2;
  const centerX = pageWidth / 2;
  const rightX = pageWidth - margin;
  const isGstBill = Number(invoice.totalTax) > 0;
  const items = invoice.items || [];

  const drawDashedLine = (lineY: number) => {
    doc.setDrawColor(161, 161, 170);
    doc.setLineWidth(0.5);
    for (let dx = margin; dx < rightX; dx += 4) {
      doc.line(dx, lineY, Math.min(dx + 2, rightX), lineY);
    }
  };

  let y = 18;

  // Store Header
  doc.setTextColor(9, 9, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  const storeTitleLines = doc.splitTextToSize(STORE_INFO.name.toUpperCase(), contentWidth) as string[];
  doc.text(storeTitleLines, centerX, y, { align: 'center' });
  y += storeTitleLines.length * 12;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(63, 63, 70);
  const addrLines = doc.splitTextToSize(STORE_INFO.address, contentWidth) as string[];
  doc.text(addrLines, centerX, y, { align: 'center' });
  y += addrLines.length * 9.5 + 2;

  const phLines = doc.splitTextToSize(`Ph: ${STORE_INFO.contactNumber}`, contentWidth) as string[];
  doc.text(phLines, centerX, y, { align: 'center' });
  y += phLines.length * 9.5 + 5;

  drawDashedLine(y);
  y += 11;

  // Invoice Metadata (no Billed By)
  doc.setTextColor(24, 24, 27);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(`Bill: ${invoice.invoiceNumber}`, margin, y);
  doc.text(isGstBill ? 'GST' : 'Retail', rightX, y, { align: 'right' });
  y += 11;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(new Date(invoice.createdAt).toLocaleDateString('en-IN'), margin, y);
  doc.text(invoice.paymentMethod, rightX, y, { align: 'right' });
  y += 11;

  const custText = `Cust: ${invoice.customerName}${
    invoice.customerType && invoice.customerType !== 'Retail'
      ? ` (${invoice.customerType})`
      : ''
  }`;
  const custLines = doc.splitTextToSize(custText, contentWidth) as string[];
  doc.text(custLines, margin, y);
  y += custLines.length * 9.5 + 1;

  if (invoice.customerMobile) {
    doc.text(`Mob: ${invoice.customerMobile}`, margin, y);
    y += 10.5;
  }
  if (invoice.customerAddress?.trim()) {
    const delLines = doc.splitTextToSize(
      `Addr: ${invoice.customerAddress.trim()}`,
      contentWidth
    ) as string[];
    doc.text(delLines, margin, y);
    y += delLines.length * 9.5 + 1;
  }

  y += 3;
  drawDashedLine(y);
  y += 11;

  // Items
  for (const item of items) {
    const tag =
      item.itemTag && item.itemTag !== 'normal' ? ` [${item.itemTag.toUpperCase()}]` : '';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(9, 9, 11);
    const nameLines = doc.splitTextToSize(
      `${item.productName}${tag}`,
      contentWidth - 2
    ) as string[];
    doc.text(nameLines, margin, y);
    y += nameLines.length * 10;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(63, 63, 70);
    doc.text(`${item.quantity} x ${fmtPlainINR(item.unitPrice)}`, margin, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(9, 9, 11);
    doc.text(fmtPlainINR(item.lineTotal), rightX, y, { align: 'right' });
    y += 13;
  }

  drawDashedLine(y - 2);
  y += 10;

  // Totals
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(39, 39, 42);
  doc.text('Subtotal', margin, y);
  doc.text(fmtPlainINR(invoice.subtotal), rightX, y, { align: 'right' });
  y += 11;

  if (isGstBill) {
    doc.text(
      `GST (${invoice.gstType === 'IGST' ? 'IGST' : 'CGST+SGST'})`,
      margin,
      y
    );
    doc.text(fmtPlainINR(invoice.totalTax), rightX, y, { align: 'right' });
    y += 11;
  }
  if (Number(invoice.discountAmount) > 0) {
    doc.text('Discount', margin, y);
    doc.text(`-${fmtPlainINR(invoice.discountAmount)}`, rightX, y, { align: 'right' });
    y += 11;
  }
  if (Number(invoice.roundOffAmount || 0) !== 0) {
    doc.text('Round Off', margin, y);
    doc.text(fmtPlainINR(invoice.roundOffAmount || 0), rightX, y, { align: 'right' });
    y += 11;
  }

  drawDashedLine(y - 2);
  y += 11;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(9, 9, 11);
  doc.text('TOTAL', margin, y);
  doc.text(fmtPlainINR(invoice.totalAmount), rightX, y, { align: 'right' });
  y += 13;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(39, 39, 42);
  doc.text(`Paid (${invoice.paymentMethod})`, margin, y);
  doc.text(fmtPlainINR(invoice.paidAmount), rightX, y, { align: 'right' });
  y += 11;

  if (Number(invoice.balanceDue) > 0) {
    doc.setFont('helvetica', 'bold');
    doc.text('Balance Due', margin, y);
    doc.text(fmtPlainINR(invoice.balanceDue), rightX, y, { align: 'right' });
    y += 12;
  }

  drawDashedLine(y);
  y += 14;

  // Footer
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(9, 9, 11);
  doc.text('Thank you for shopping at PowerGain!', centerX, y, { align: 'center' });
  y += 11;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(113, 113, 122);
  doc.text('Narangi, Guwahati - 781026', centerX, y, { align: 'center' });
  y += 14;

  return y;
}

function buildThermalInvoicePdf(invoice: Invoice): jsPDF {
  const probeDoc = new jsPDF({ unit: 'pt', format: [226.77, 1200] });
  const requiredHeight = Math.max(240, Math.ceil(renderThermalContent(probeDoc, invoice)) + 8);
  const finalDoc = new jsPDF({ unit: 'pt', format: [226.77, requiredHeight] });
  renderThermalContent(finalDoc, invoice);
  return finalDoc;
}

export function buildInvoicePdfDocument(
  invoice: Invoice,
  format: InvoicePdfFormat = 'a4'
): { doc: jsPDF; filename: string } {
  const doc = format === 'thermal' ? buildThermalInvoicePdf(invoice) : buildA4InvoicePdf(invoice);
  return {
    doc,
    filename: getInvoiceFilename(invoice.invoiceNumber, format),
  };
}

export function createInvoicePdfBlob(
  invoice: Invoice,
  format: InvoicePdfFormat = 'a4'
): { blob: Blob; filename: string } {
  const { doc, filename } = buildInvoicePdfDocument(invoice, format);
  return {
    blob: doc.output('blob'),
    filename,
  };
}

export function downloadInvoicePdf(
  invoice: Invoice,
  format: InvoicePdfFormat = 'a4'
): string {
  const { doc, filename } = buildInvoicePdfDocument(invoice, format);
  doc.save(filename);
  return filename;
}

export function downloadReportPdf(
  title: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filename: string
) {
  const doc = new jsPDF({
    orientation: headers.length > 6 ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });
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

export function downloadMultiSheetWorkbook(
  filename: string,
  sheets: Array<{ name: string; rows: Array<Record<string, string | number>> }>
) {
  const workbook = XLSX.utils.book_new();
  for (const s of sheets) {
    const safeRows = s.rows.length > 0 ? s.rows : [{ Info: 'No records' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(workbook, ws, s.name.slice(0, 31));
  }
  XLSX.writeFile(workbook, filename);
}

export function downloadSalesCsv(filename: string, invoices: Invoice[]) {
  const headers = [
    'InvoiceNumber',
    'Date',
    'CustomerName',
    'CustomerType',
    'Mobile',
    'PaymentMode',
    'Subtotal',
    'TotalTax',
    'Discount',
    'RoundOff',
    'TotalAmount',
    'PaidAmount',
    'BalanceDue',
    'BilledBy',
  ];
  const esc = (v: unknown) => {
    const str = String(v ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.join(','),
    ...invoices.map((inv) =>
      [
        inv.invoiceNumber,
        new Date(inv.createdAt).toISOString().slice(0, 10),
        inv.customerName,
        inv.customerType || 'Retail',
        inv.customerMobile || '',
        inv.paymentMethod,
        inv.subtotal,
        inv.totalTax,
        inv.discountAmount,
        inv.roundOffAmount || '0.00',
        inv.totalAmount,
        inv.paidAmount,
        inv.balanceDue,
        inv.actorName || inv.createdByUid || '',
      ]
        .map(esc)
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

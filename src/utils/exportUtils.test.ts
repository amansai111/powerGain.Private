import test from 'node:test';
import assert from 'node:assert/strict';
import type { Invoice } from '../types/store';
import { buildInvoicePdfDocument } from './exportUtils.ts';

const SAMPLE_RETAIL_INVOICE: Invoice = {
  id: 101,
  invoiceNumber: 'PG-20261205-000192',
  customerId: 12,
  customerName: 'Rahul Sharma (Gym Trainer - Sixmile)',
  customerMobile: '9864012345',
  customerAddress: 'Near Narengi Tiniali, Bonda Gaon, Guwahati - 781026',
  customerType: 'Gym Trainer',
  gstType: 'CGST_SGST',
  subtotal: '3450.00',
  discountAmount: '150.00',
  cgstAmount: '0.00',
  sgstAmount: '0.00',
  igstAmount: '0.00',
  totalTax: '0.00',
  roundOffAmount: '0.00',
  totalAmount: '3300.00',
  totalCost: '2700.00',
  paidAmount: '3300.00',
  splitCashAmount: '0.00',
  splitUpiAmount: '0.00',
  balanceDue: '0.00',
  paymentMethod: 'UPI',
  createdByUid: 'local:amansai111',
  actorName: 'Aman Sai',
  createdAt: '2026-12-05T14:00:00.000Z',
  items: [
    {
      id: 1,
      invoiceId: 101,
      productId: 10,
      productName: 'Optimum Nutrition Gold Standard 100% Whey Protein 2lbs Chocolate',
      barcode: 'PG-8901',
      quantity: 1,
      unitPrice: '2800.00',
      purchasePrice: '2200.00',
      gstRate: '0.00',
      taxableAmount: '2800.00',
      taxAmount: '0.00',
      lineTotal: '2800.00',
      itemTag: 'normal',
    },
    {
      id: 2,
      invoiceId: 101,
      productId: 11,
      productName: 'Wellcore Micronised Creatine Monohydrate 100g',
      barcode: 'PG-8902',
      quantity: 1,
      unitPrice: '650.00',
      purchasePrice: '500.00',
      gstRate: '0.00',
      taxableAmount: '650.00',
      taxAmount: '0.00',
      lineTotal: '650.00',
      itemTag: 'normal',
    },
  ],
};

function decodePdfStrings(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('latin1');
}

test('A4 invoice PDF includes all phone numbers, bottom Thank You text, and omits Billed By', () => {
  const { doc, filename } = buildInvoicePdfDocument(SAMPLE_RETAIL_INVOICE, 'a4');
  assert.equal(filename, 'PG-20261205-000192-A4.pdf');
  assert.equal(doc.internal.pageSize.getWidth().toFixed(2), '595.28');
  assert.equal(doc.internal.pageSize.getHeight().toFixed(2), '841.89');

  const raw = decodePdfStrings(new Uint8Array(doc.output('arraybuffer')));
  assert.ok(raw.startsWith('%PDF-1.'), 'Valid PDF header');
  assert.match(raw, /9365329917/);
  assert.match(raw, /87248 18644/);
  assert.match(raw, /88224 58647/);
  assert.equal((raw.match(/9365329917/g) || []).length, 1, 'Phone numbers shown in header only, not bottom footer');
  assert.match(raw, /Thank you for shopping at PowerGain!/);
  assert.doesNotMatch(raw, /Billed By|Billed by|Aman Sai/);
});

test('80mm thermal invoice PDF builds at 80mm width with all phone numbers and omits Billed By', () => {
  const { doc, filename } = buildInvoicePdfDocument(SAMPLE_RETAIL_INVOICE, 'thermal');
  assert.equal(filename, 'PG-20261205-000192-80mm.pdf');
  assert.ok(Math.abs(doc.internal.pageSize.getWidth() - 226.77) < 0.1, '80mm width');
  assert.ok(doc.internal.pageSize.getHeight() >= 240, 'Dynamic roll height');

  const raw = decodePdfStrings(new Uint8Array(doc.output('arraybuffer')));
  assert.ok(raw.startsWith('%PDF-1.'), 'Valid PDF header');
  assert.match(raw, /9365329917/);
  assert.match(raw, /87248 18644/);
  assert.match(raw, /88224 58647/);
  assert.match(raw, /Thank you for shopping at PowerGain!/);
  assert.doesNotMatch(raw, /Billed By|Billed by|Aman Sai/);
});

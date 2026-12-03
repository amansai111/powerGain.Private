import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppInvoiceMessage,
  calculateAvailableProfit,
  calculateCartTotals,
  calculateProfitSummary,
  formatInvoiceNumber,
  getStockAndExpiryStatus,
} from './billingMath.ts';

test('calculateCartTotals computes CGST+SGST inclusive retail GST and discount accurately', () => {
  const result = calculateCartTotals(
    [
      {
        productId: 1,
        productName: 'ON Gold Standard Whey 5lb',
        barcode: 'PG-8901',
        quantity: 2,
        unitPrice: 5900,
        purchasePrice: 4400,
        gstRate: 18,
      },
    ],
    10,
    'percent',
    'CGST_SGST'
  );

  // Gross = 11800, 10% discount = 1180 -> Payable = 10620
  // Taxable = 10620 / 1.18 = 9000, GST = 1620 (CGST 810, SGST 810)
  assert.equal(result.grossSubtotal, 11800);
  assert.equal(result.discountAmount, 1180);
  assert.equal(result.totalAmount, 10620);
  assert.equal(result.taxableSubtotal, 9000);
  assert.equal(result.totalTax, 1620);
  assert.equal(result.cgstAmount, 810);
  assert.equal(result.sgstAmount, 810);
  assert.equal(result.igstAmount, 0);
  assert.equal(result.totalCost, 8800);
  assert.equal(result.estimatedProfit, 200);
});

test('calculateCartTotals computes IGST for inter-state invoices and flat discount', () => {
  const result = calculateCartTotals(
    [
      {
        productId: 2,
        productName: 'Micronized Creatine 250g',
        barcode: 'PG-8902',
        quantity: 1,
        unitPrice: 1180,
        purchasePrice: 700,
        gstRate: 18,
      },
    ],
    180,
    'flat',
    'IGST'
  );

  // 1180 - 180 = 1000 payable; 1000 / 1.18 = 847.46 taxable; 152.54 IGST
  assert.equal(result.totalAmount, 1000);
  assert.equal(result.taxableSubtotal, 847.46);
  assert.equal(result.igstAmount, 152.54);
  assert.equal(result.cgstAmount, 0);
  assert.equal(result.sgstAmount, 0);
});

test('getStockAndExpiryStatus flags low stock, out of stock, expired, and near-expiry items', () => {
  const expired = getStockAndExpiryStatus(0, 5, '2026-11-15', '2026-12-01');
  assert.equal(expired.isOutOfStock, true);
  assert.equal(expired.isLowStock, false);
  assert.equal(expired.isExpired, true);
  assert.equal(expired.isNearExpiry, false);

  const nearExpiryLowStock = getStockAndExpiryStatus(3, 5, '2026-12-20', '2026-12-01');
  assert.equal(nearExpiryLowStock.isOutOfStock, false);
  assert.equal(nearExpiryLowStock.isLowStock, true);
  assert.equal(nearExpiryLowStock.isExpired, false);
  assert.equal(nearExpiryLowStock.isNearExpiry, true);
  assert.equal(nearExpiryLowStock.daysToExpiry, 19);

  const healthy = getStockAndExpiryStatus(25, 5, '2027-08-01', '2026-12-01');
  assert.equal(healthy.isLowStock, false);
  assert.equal(healthy.isNearExpiry, false);
  assert.equal(healthy.isExpired, false);
});

test('calculateProfitSummary deducts GST and COGS and operating expenses correctly', () => {
  const summary = calculateProfitSummary({
    grossSales: 118000,
    taxCollected: 18000,
    costOfGoods: 75000,
    operatingExpenses: 12000,
  });

  assert.equal(summary.netRevenue, 100000);
  assert.equal(summary.grossProfit, 25000);
  assert.equal(summary.netProfit, 13000);
  assert.equal(summary.marginPct, 13);
});

test('buildWhatsAppInvoiceMessage formats invoice summary cleanly', () => {
  const msg = buildWhatsAppInvoiceMessage({
    invoiceNumber: 'PG-20261201-0001',
    customerName: 'Aman sai',
    createdAt: '2026-12-01T10:00:00Z',
    items: [{ productName: 'Whey Isolate 2kg', quantity: 1, lineTotal: 5499 }],
    subtotal: 4660.17,
    discountAmount: 0,
    totalTax: 838.83,
    totalAmount: 5499,
    paymentMethod: 'UPI',
  });

  assert.match(msg, /PowerGain Supplements Store/);
  assert.match(msg, /PG-20261201-0001/);
  assert.match(msg, /Aman sai/);
  assert.match(msg, /UPI/);
});

test('calculateCartTotals supports flexible custom selling prices and empty expiry date', () => {
  const customPriceTotals = calculateCartTotals(
    [
      {
        productId: 9,
        productName: 'Creatine Monohydrate',
        barcode: 'PG-FLEX-1',
        quantity: 2,
        unitPrice: 950,
        purchasePrice: 600,
        gstRate: 18,
      },
    ],
    0,
    'percent',
    'CGST_SGST'
  );
  assert.equal(customPriceTotals.totalAmount, 1900);
  assert.equal(customPriceTotals.totalCost, 1200);

  const noExpiry = getStockAndExpiryStatus(5, 5, '');
  assert.equal(noExpiry.isExpired, false);
  assert.equal(noExpiry.isNearExpiry, false);
  assert.equal(noExpiry.isLowStock, true);
});

test('formatInvoiceNumber formats PG-YYYYMMDD-000001 invoice numbers sequentially', () => {
  const d = '2026-12-03T10:00:00Z';
  assert.equal(formatInvoiceNumber(1, d), 'PG-20261203-000001');
  assert.equal(formatInvoiceNumber(2, d), 'PG-20261203-000002');
  assert.equal(formatInvoiceNumber(45, d), 'PG-20261203-000045');
  assert.equal(formatInvoiceNumber(123456, d), 'PG-20261203-123456');
  assert.equal(formatInvoiceNumber(1000005, d), 'PG-20261203-1000005');

  const msgWithAddr = buildWhatsAppInvoiceMessage({
    invoiceNumber: formatInvoiceNumber(1, d),
    customerName: 'Rahul Das',
    customerAddress: 'Zoo Road Tiniali, Guwahati',
    createdAt: d,
    items: [{ productName: 'Whey 2kg', quantity: 1, lineTotal: 4500 }],
    subtotal: 3813.56,
    discountAmount: 0,
    totalTax: 686.44,
    totalAmount: 4500,
    paymentMethod: 'UPI',
  });
  assert.match(msgWithAddr, /Invoice: \*PG-20261203-000001\*/);
  assert.match(msgWithAddr, /Delivery Address: Zoo Road Tiniali, Guwahati/);
});

test('calculateAvailableProfit subtracts monthly purchases from monthly net profit without double-counting expenses', () => {
  assert.equal(
    calculateAvailableProfit({
      monthlyNetProfit: 21500,
      monthlyPurchases: 10000,
    }),
    11500
  );

  assert.equal(
    calculateAvailableProfit({
      monthlyNetProfit: -1000,
      monthlyPurchases: 0,
    }),
    -1000
  );

  assert.equal(
    calculateAvailableProfit({
      monthlyNetProfit: 1196,
      monthlyPurchases: 17280,
    }),
    -16084
  );

  assert.equal(
    calculateAvailableProfit({
      monthlyNetProfit: 900.4,
      monthlyPurchases: 200.2,
    }),
    700.2
  );
});



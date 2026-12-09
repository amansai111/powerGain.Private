import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppInvoiceMessage,
  buildWhatsAppUdhaarReminder,
  calculateAvailableBalance,
  calculateAvailableProfit,
  calculateAvailablePurchase,
  calculateCartTotals,
  calculatePartnerSummary,
  calculateProfitSummary,
  formatInvoiceNumber,
  getRateBatchProductName,
  getStockAndExpiryStatus,
  stripRateBatchSuffix,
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

test('calculateAvailablePurchase computes (Sales - Credit) - Purchases - Expenses accurately', () => {
  assert.equal(
    calculateAvailablePurchase({
      totalSales: 168746,
      totalCustomerCredit: 13842,
      totalPurchases: 233315.08,
      totalExpenses: 12655,
    }),
    -91066.08
  );

  assert.equal(
    calculateAvailableProfit({
      totalSales: 0,
      totalCustomerCredit: 0,
      totalPurchases: 0,
      totalExpenses: 1000,
    }),
    -1000
  );

  assert.equal(
    calculateAvailablePurchase({
      totalSales: 120000,
      totalCustomerCredit: 20000,
      totalPurchases: 80000,
      totalExpenses: 5000,
    }),
    15000
  );
});

test('getRateBatchProductName separates old and new purchase rates cleanly', () => {
  assert.equal(getRateBatchProductName('Wellcore 122 gm', 287), 'Wellcore 122 gm (₹287)');
  assert.equal(
    getRateBatchProductName('Wellcore 122 gm (₹294)', 287.5),
    'Wellcore 122 gm (₹287.5)'
  );
  assert.equal(stripRateBatchSuffix('Wellcore 122 gm (₹294)'), 'Wellcore 122 gm');
});

test('calculateAvailableBalance reconciles sales, credit, capital, paid purchases, and cash expenses to 9030', () => {
  const balance = calculateAvailableBalance({
    totalSales: 168746,
    totalCustomerCredit: 13842,
    totalPurchasesPaid: 220805, // 72466 opening capital material + 148339 store cash purchases
    totalCashExpenses: 12535, // Aman store counter expenses
    netCapitalCashIn: 87466, // 72466 opening material capital + 15000 Bicky cash
  });
  assert.equal(balance, 9030);

  // Collecting 1000 from customer credit adds 1000 to available balance
  const afterCollection = calculateAvailableBalance({
    totalSales: 168746,
    totalCustomerCredit: 12842,
    totalPurchasesPaid: 220805,
    totalCashExpenses: 12535,
    netCapitalCashIn: 87466,
  });
  assert.equal(afterCollection, 10030);
});

test('calculateCartTotals handles FOC, Customer Return, Damage tags and Round-Off accurately', () => {
  const result = calculateCartTotals(
    [
      {
        productId: 1,
        productName: 'Whey Isolate 2kg',
        barcode: 'PG-1',
        quantity: 1,
        unitPrice: 4500.4,
        purchasePrice: 3600,
        gstRate: 0,
        itemTag: 'normal',
      },
      {
        productId: 2,
        productName: 'PowerGain Shaker',
        barcode: 'PG-2',
        quantity: 1,
        unitPrice: 250,
        purchasePrice: 95,
        gstRate: 0,
        itemTag: 'foc',
      },
      {
        productId: 3,
        productName: 'Creatine 100g',
        barcode: 'PG-3',
        quantity: 1,
        unitPrice: 500,
        purchasePrice: 350,
        gstRate: 0,
        itemTag: 'return',
      },
      {
        productId: 4,
        productName: 'Damaged Bar',
        barcode: 'PG-4',
        quantity: 2,
        unitPrice: 100,
        purchasePrice: 60,
        gstRate: 0,
        itemTag: 'damage',
      },
    ],
    0,
    'flat',
    'CGST_SGST',
    true
  );

  // Normal 4500.40 + FOC 0 + Return -500 + Damage 0 = 4000.40 raw -> rounded to 4000 (roundOff -0.40)
  assert.equal(result.grossSubtotal, 4000.4);
  assert.equal(result.roundOffAmount, -0.4);
  assert.equal(result.totalAmount, 4000);
  // Total cost: 3600 (normal) + 95 (foc) - 350 (return back to stock) + 120 (damage) = 3465
  assert.equal(result.totalCost, 3465);
  assert.equal(result.items[1].lineTotal, 0);
  assert.equal(result.items[2].lineTotal, -500);
  assert.equal(result.items[3].lineTotal, 0);
});

test('calculatePartnerSummary computes 1/4 security deposit split, setup expenses, cash, transfers, and pending target', () => {
  const summary = calculatePartnerSummary({
    capitalEntries: [
      { partnerName: 'Security D,A,B,A', entryType: 'setup_investment', amount: '25000' },
      { partnerName: 'Dharmendra', entryType: 'setup_investment', amount: '28133' },
      { partnerName: 'Aman', entryType: 'setup_investment', amount: '6000' },
      { partnerName: 'Bicky', entryType: 'setup_investment', amount: '3500' },
      { partnerName: 'Aman', entryType: 'cash_in', amount: '27750' },
      { partnerName: 'Bicky', entryType: 'cash_in', amount: '30250' },
      { partnerName: 'Abhinash', entryType: 'cash_in', amount: '25383' },
      { partnerName: 'Dharmendra', entryType: 'cash_in', amount: '5620' },
    ],
    partnerTransfers: [
      { fromPartner: 'Dharmendra', toPartner: 'Abhinash', amount: '1500' },
    ],
  });

  // Security share = 25000 / 4 = 6250 each
  // Dharmendra = 6250 + 28133 + 5620 + 1500 = 41503 -> pending 0
  // Abhinash = 6250 + 0 + 25383 - 1500 = 30133 -> pending 9867
  // Aman = 6250 + 6000 + 27750 = 40000 -> pending 0
  // Bicky = 6250 + 3500 + 30250 = 40000 -> pending 0
  const byName = new Map(summary.rows.map((r) => [r.partnerName, r]));
  assert.equal(byName.get('Dharmendra')?.securityDepositShare, 6250);
  assert.equal(byName.get('Dharmendra')?.netContributed, 41503);
  assert.equal(byName.get('Dharmendra')?.pendingPayable, 0);
  assert.equal(byName.get('Abhinash')?.netContributed, 30133);
  assert.equal(byName.get('Abhinash')?.pendingPayable, 9867);
  assert.equal(byName.get('Aman')?.pendingPayable, 0);
  assert.equal(byName.get('Bicky')?.pendingPayable, 0);
  assert.equal(summary.totals.setupAndSecurityTotal, 62633);
  assert.equal(summary.totals.pendingPayable, 9867);
});

test('buildWhatsAppUdhaarReminder formats polite customer credit reminder with due amount', () => {
  const msg = buildWhatsAppUdhaarReminder({
    customerName: 'Rohan Sharma',
    outstandingBalance: 1450,
  });
  assert.match(msg, /Rohan Sharma/);
  assert.match(msg, /PowerGain Supplements Store/);
  assert.match(msg, /1,450\.00/);
});





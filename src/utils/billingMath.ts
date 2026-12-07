export const PRODUCT_CATEGORIES = [
  'Whey Protein',
  'Mass Gainer',
  'Creatine',
  'Pre-Workout',
  'BCAA',
  'Protein Bars',
  'Peanut Butter',
  'High Protein Oats',
  'Other Supplements',
] as const;

export const EXPENSE_CATEGORIES = [
  'Shop Rent',
  'Electricity Bills',
  'Transport Expenses',
  'Staff Salary',
  'Marketing',
  'Store Setup & Investment',
  'Other Business Expenses',
] as const;

export const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Credit', 'Other'] as const;

export type GstType = 'CGST_SGST' | 'IGST';

export interface CartLineInput {
  productId: number;
  productName: string;
  barcode: string;
  quantity: number;
  unitPrice: number;
  purchasePrice: number;
  gstRate: number;
}

export interface CalculatedLineItem extends CartLineInput {
  grossTotal: number;
  discountShare: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface CartCalculationResult {
  items: CalculatedLineItem[];
  grossSubtotal: number;
  discountAmount: number;
  taxableSubtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  totalAmount: number;
  totalCost: number;
  estimatedProfit: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatInvoiceNumber(
  sequence: number,
  dateInput: Date | string = new Date()
): string {
  const safe = Math.max(1, Math.floor(sequence));
  const seqPart = String(safe).padStart(6, '0');
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const validDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const datePart = validDate.toISOString().slice(0, 10).replace(/-/g, '');
  return `PG-${datePart}-${seqPart}`;
}

/**
 * Calculates GST-inclusive Indian retail POS totals with proportional discount,
 * CGST+SGST (intra-state) or IGST (inter-state), and exact COGS.
 */
export function calculateCartTotals(
  items: CartLineInput[],
  discountInput: number,
  discountMode: 'percent' | 'flat',
  gstType: GstType
): CartCalculationResult {
  const validItems = items.filter((i) => i.quantity > 0 && i.unitPrice >= 0);
  const grossSubtotal = round2(
    validItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  );

  let discountAmount = 0;
  if (grossSubtotal > 0 && discountInput > 0) {
    if (discountMode === 'percent') {
      const clampedPct = Math.min(100, Math.max(0, discountInput));
      discountAmount = round2((grossSubtotal * clampedPct) / 100);
    } else {
      discountAmount = round2(Math.min(grossSubtotal, Math.max(0, discountInput)));
    }
  }

  let taxableSubtotal = 0;
  let totalTax = 0;
  let totalAmount = 0;
  let totalCost = 0;

  const calculatedItems: CalculatedLineItem[] = validItems.map((item, idx) => {
    const grossTotal = round2(item.unitPrice * item.quantity);
    const ratio = grossSubtotal > 0 ? grossTotal / grossSubtotal : 0;
    const discountShare =
      idx === validItems.length - 1 && discountAmount > 0
        ? round2(
            discountAmount -
              validItems
                .slice(0, -1)
                .reduce(
                  (acc, prev) =>
                    acc +
                    round2(
                      (round2(prev.unitPrice * prev.quantity) / grossSubtotal) * discountAmount
                    ),
                  0
                )
          )
        : round2(discountAmount * ratio);

    const lineTotal = round2(Math.max(0, grossTotal - discountShare));
    const rate = Math.max(0, item.gstRate);
    const taxableAmount = round2(lineTotal / (1 + rate / 100));
    const taxAmount = round2(lineTotal - taxableAmount);

    taxableSubtotal = round2(taxableSubtotal + taxableAmount);
    totalTax = round2(totalTax + taxAmount);
    totalAmount = round2(totalAmount + lineTotal);
    totalCost = round2(totalCost + item.purchasePrice * item.quantity);

    return {
      ...item,
      grossTotal,
      discountShare,
      taxableAmount,
      taxAmount,
      lineTotal,
    };
  });

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (gstType === 'CGST_SGST') {
    cgstAmount = round2(totalTax / 2);
    sgstAmount = round2(totalTax - cgstAmount);
  } else {
    igstAmount = totalTax;
  }

  const estimatedProfit = round2(taxableSubtotal - totalCost);

  return {
    items: calculatedItems,
    grossSubtotal,
    discountAmount,
    taxableSubtotal,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    totalAmount,
    totalCost,
    estimatedProfit,
  };
}

export interface StockExpiryStatus {
  isOutOfStock: boolean;
  isLowStock: boolean;
  isExpired: boolean;
  isNearExpiry: boolean;
  daysToExpiry: number | null;
}

export function getStockAndExpiryStatus(
  quantity: number,
  lowStockThreshold: number,
  expiryDateStr: string,
  referenceDateStr?: string
): StockExpiryStatus {
  const isOutOfStock = quantity <= 0;
  const isLowStock = quantity > 0 && quantity <= lowStockThreshold;

  if (!expiryDateStr) {
    return {
      isOutOfStock,
      isLowStock,
      isExpired: false,
      isNearExpiry: false,
      daysToExpiry: null,
    };
  }

  const refDate = referenceDateStr ? new Date(`${referenceDateStr}T00:00:00Z`) : new Date();
  const refUtc = Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate());
  const expDate = new Date(`${expiryDateStr}T00:00:00Z`);
  if (Number.isNaN(expDate.getTime())) {
    return {
      isOutOfStock,
      isLowStock,
      isExpired: false,
      isNearExpiry: false,
      daysToExpiry: null,
    };
  }

  const expUtc = Date.UTC(expDate.getUTCFullYear(), expDate.getUTCMonth(), expDate.getUTCDate());
  const daysToExpiry = Math.floor((expUtc - refUtc) / (1000 * 60 * 60 * 24));
  const isExpired = daysToExpiry < 0;
  const isNearExpiry = daysToExpiry >= 0 && daysToExpiry <= 45;

  return {
    isOutOfStock,
    isLowStock,
    isExpired,
    isNearExpiry,
    daysToExpiry,
  };
}

export function calculateProfitSummary(params: {
  grossSales: number;
  taxCollected: number;
  costOfGoods: number;
  operatingExpenses: number;
}) {
  const netRevenue = round2(params.grossSales - params.taxCollected);
  const grossProfit = round2(netRevenue - params.costOfGoods);
  const netProfit = round2(grossProfit - params.operatingExpenses);
  const marginPct = netRevenue > 0 ? round2((netProfit / netRevenue) * 100) : 0;

  return {
    grossSales: round2(params.grossSales),
    taxCollected: round2(params.taxCollected),
    netRevenue,
    costOfGoods: round2(params.costOfGoods),
    grossProfit,
    operatingExpenses: round2(params.operatingExpenses),
    netProfit,
    marginPct,
  };
}

export function calculateAvailablePurchase(params: {
  totalSales: number;
  totalCustomerCredit: number;
  totalPurchases: number;
  totalExpenses: number;
}): number {
  const collectedSales = round2(params.totalSales - params.totalCustomerCredit);
  return round2(collectedSales - params.totalPurchases - params.totalExpenses);
}

export function calculateAvailableBalance(params: {
  totalSales: number;
  totalCustomerCredit: number;
  totalPurchasesPaid: number;
  totalCashExpenses: number;
  netCapitalCashIn: number;
}): number {
  const collectedSales = round2(params.totalSales - params.totalCustomerCredit);
  return round2(
    collectedSales +
      params.netCapitalCashIn -
      params.totalPurchasesPaid -
      params.totalCashExpenses
  );
}

export const calculateAvailableProfit = calculateAvailablePurchase;

export function stripRateBatchSuffix(name: string): string {
  return name.replace(/\s*\(₹[0-9]+(?:\.[0-9]+)?\)\s*$/, '').trim();
}

export function formatRateTag(rate: number): string {
  const safe = round2(Math.max(0, rate));
  if (Math.abs(safe - Math.round(safe)) < 0.001) {
    return String(Math.round(safe));
  }
  return safe.toFixed(2).replace(/\.?0+$/, '');
}

export function getRateBatchProductName(existingName: string, unitCost: number): string {
  const base = stripRateBatchSuffix(existingName);
  return `${base} (₹${formatRateTag(unitCost)})`;
}

export function formatINR(value: number | string): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function buildWhatsAppInvoiceMessage(params: {
  invoiceNumber: string;
  customerName: string;
  customerAddress?: string;
  createdAt: string;
  items: Array<{ productName: string; quantity: number; lineTotal: number | string }>;
  subtotal: number | string;
  discountAmount: number | string;
  totalTax: number | string;
  totalAmount: number | string;
  paymentMethod: string;
}): string {
  const lines = [
    `*PowerGain Supplements Store*`,
    `Bonda Gaon, Opposite Assam Roofing Limited, Narangi, Guwahati - 781026`,
    `Contact: 9365329917`,
    `Invoice: *${params.invoiceNumber}*`,
    `Customer: ${params.customerName}`,
    params.customerAddress?.trim()
      ? `Delivery Address: ${params.customerAddress.trim()}`
      : null,
    `Date: ${new Date(params.createdAt).toLocaleString('en-IN')}`,
    `----------------------------`,
    ...params.items.map(
      (it) =>
        `• ${it.productName} x${it.quantity} — ${formatINR(it.lineTotal)}`
    ),
    `----------------------------`,
    `Taxable Value: ${formatINR(params.subtotal)}`,
    `GST Total: ${formatINR(params.totalTax)}`,
    Number(params.discountAmount) > 0
      ? `Discount: -${formatINR(params.discountAmount)}`
      : null,
    `*Payable Total: ${formatINR(params.totalAmount)}*`,
    `Payment Mode: ${params.paymentMethod}`,
    `Thank you for fueling your gains with PowerGain!`,
  ].filter(Boolean);

  return lines.join('\n');
}

import type {
  CapitalEntry,
  ItemTag,
  PartnerCapitalRow,
  PartnerLedgerSummary,
  PartnerTransfer,
  StoreActor,
  StorePartner,
} from '../types/store';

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

export const PAYMENT_METHODS = [
  'Cash',
  'UPI',
  'Card',
  'Split',
  'Credit',
  'FOC',
  'Damage',
] as const;

export const STORE_PARTNERS: readonly StorePartner[] = [
  'Dharmendra',
  'Abhinash',
  'Aman',
  'Bicky',
] as const;

export const PARTNER_ACTORS: readonly StoreActor[] = [
  'Aman Sai',
  'Bicky',
  'Dharmendra',
  'Abhinash',
] as const;

export const PARTNER_TARGET_CAPITAL = 40000;

export type GstType = 'CGST_SGST' | 'IGST';

export interface CartLineInput {
  productId: number;
  productName: string;
  barcode: string;
  quantity: number;
  unitPrice: number;
  purchasePrice: number;
  gstRate: number;
  itemTag?: ItemTag;
}

export interface CalculatedLineItem extends CartLineInput {
  itemTag: ItemTag;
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
  roundOffAmount: number;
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
 * CGST+SGST (intra-state) or IGST (inter-state), special item tags (normal, foc,
 * return, damage), optional round-off, and exact COGS.
 */
export function calculateCartTotals(
  items: CartLineInput[],
  discountInput: number,
  discountMode: 'percent' | 'flat',
  gstType: GstType,
  applyRoundOff = false
): CartCalculationResult {
  const validItems = items.filter((i) => i.quantity > 0 && i.unitPrice >= 0);

  // Only normal items carry positive sale price eligible for bill-level discount
  const positiveGrossSubtotal = round2(
    validItems.reduce((sum, item) => {
      const tag: ItemTag = item.itemTag || 'normal';
      if (tag !== 'normal') return sum;
      return sum + item.unitPrice * item.quantity;
    }, 0)
  );

  const grossSubtotal = round2(
    validItems.reduce((sum, item) => {
      const tag: ItemTag = item.itemTag || 'normal';
      if (tag === 'foc' || tag === 'damage') return sum;
      if (tag === 'return') return sum - item.unitPrice * item.quantity;
      return sum + item.unitPrice * item.quantity;
    }, 0)
  );

  let discountAmount = 0;
  if (positiveGrossSubtotal > 0 && discountInput > 0) {
    if (discountMode === 'percent') {
      const clampedPct = Math.min(100, Math.max(0, discountInput));
      discountAmount = round2((positiveGrossSubtotal * clampedPct) / 100);
    } else {
      discountAmount = round2(Math.min(positiveGrossSubtotal, Math.max(0, discountInput)));
    }
  }

  let taxableSubtotal = 0;
  let totalTax = 0;
  let rawTotalAmount = 0;
  let totalCost = 0;

  const normalIndices = validItems
    .map((it, idx) => ((it.itemTag || 'normal') === 'normal' ? idx : -1))
    .filter((idx) => idx >= 0);
  const lastNormalIdx = normalIndices.length > 0 ? normalIndices[normalIndices.length - 1] : -1;

  let distributedDiscount = 0;

  const calculatedItems: CalculatedLineItem[] = validItems.map((item, idx) => {
    const tag: ItemTag = item.itemTag || 'normal';

    if (tag === 'foc' || tag === 'damage') {
      const lineCost = round2(item.purchasePrice * item.quantity);
      totalCost = round2(totalCost + lineCost);
      return {
        ...item,
        itemTag: tag,
        unitPrice: 0,
        grossTotal: 0,
        discountShare: 0,
        taxableAmount: 0,
        taxAmount: 0,
        lineTotal: 0,
      };
    }

    if (tag === 'return') {
      const lineGross = round2(-(item.unitPrice * item.quantity));
      const rate = Math.max(0, item.gstRate);
      const taxableAmount = round2(lineGross / (1 + rate / 100));
      const taxAmount = round2(lineGross - taxableAmount);
      taxableSubtotal = round2(taxableSubtotal + taxableAmount);
      totalTax = round2(totalTax + taxAmount);
      rawTotalAmount = round2(rawTotalAmount + lineGross);
      totalCost = round2(totalCost - item.purchasePrice * item.quantity);
      return {
        ...item,
        itemTag: tag,
        grossTotal: lineGross,
        discountShare: 0,
        taxableAmount,
        taxAmount,
        lineTotal: lineGross,
      };
    }

    const itemGross = round2(item.unitPrice * item.quantity);
    const ratio = positiveGrossSubtotal > 0 ? itemGross / positiveGrossSubtotal : 0;
    const discountShare =
      idx === lastNormalIdx && discountAmount > 0
        ? round2(discountAmount - distributedDiscount)
        : round2(discountAmount * ratio);
    distributedDiscount = round2(distributedDiscount + discountShare);

    const lineTotal = round2(Math.max(0, itemGross - discountShare));
    const rate = Math.max(0, item.gstRate);
    const taxableAmount = round2(lineTotal / (1 + rate / 100));
    const taxAmount = round2(lineTotal - taxableAmount);

    taxableSubtotal = round2(taxableSubtotal + taxableAmount);
    totalTax = round2(totalTax + taxAmount);
    rawTotalAmount = round2(rawTotalAmount + lineTotal);
    totalCost = round2(totalCost + item.purchasePrice * item.quantity);

    return {
      ...item,
      itemTag: tag,
      grossTotal: itemGross,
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

  const roundedTarget = applyRoundOff ? Math.round(rawTotalAmount) : rawTotalAmount;
  const roundOffAmount = applyRoundOff ? round2(roundedTarget - rawTotalAmount) : 0;
  const totalAmount = round2(rawTotalAmount + roundOffAmount);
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
    roundOffAmount,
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

export function normalizeStorePartner(name: string): StorePartner | 'Security' | 'Other' {
  const n = name.trim().toLowerCase();
  if (n.includes('d,a,b,a') || n.includes('security')) return 'Security';
  if (n.includes('dharmendra')) return 'Dharmendra';
  if (n.includes('abhinash')) return 'Abhinash';
  if (n.includes('aman')) return 'Aman';
  if (n.includes('bicky')) return 'Bicky';
  return 'Other';
}

export function calculatePartnerSummary(params: {
  capitalEntries: Array<Pick<CapitalEntry, 'partnerName' | 'entryType' | 'amount'>>;
  partnerTransfers: Array<Pick<PartnerTransfer, 'fromPartner' | 'toPartner' | 'amount'>>;
  targetPerPartner?: number;
}): Pick<PartnerLedgerSummary, 'rows' | 'totals'> {
  const targetPerPartner = params.targetPerPartner ?? PARTNER_TARGET_CAPITAL;

  let sharedSecurityTotal = 0;
  const setupByPartner = new Map<StorePartner, number>();
  const cashByPartner = new Map<StorePartner, number>();
  const transferByPartner = new Map<StorePartner, number>();

  for (const p of STORE_PARTNERS) {
    setupByPartner.set(p, 0);
    cashByPartner.set(p, 0);
    transferByPartner.set(p, 0);
  }

  for (const cap of params.capitalEntries) {
    const amt = Number(cap.amount) || 0;
    const who = normalizeStorePartner(cap.partnerName || '');
    if (cap.entryType === 'setup_investment') {
      if (who === 'Security') {
        sharedSecurityTotal = round2(sharedSecurityTotal + amt);
      } else if (who !== 'Other') {
        setupByPartner.set(who, round2((setupByPartner.get(who) || 0) + amt));
      }
    } else if (cap.entryType === 'cash_in') {
      if (who !== 'Security' && who !== 'Other') {
        cashByPartner.set(who, round2((cashByPartner.get(who) || 0) + amt));
      }
    } else if (cap.entryType === 'withdrawal') {
      if (who !== 'Security' && who !== 'Other') {
        cashByPartner.set(who, round2((cashByPartner.get(who) || 0) - amt));
      }
    }
  }

  for (const tr of params.partnerTransfers) {
    const amt = Number(tr.amount) || 0;
    const fromWho = normalizeStorePartner(tr.fromPartner || '');
    const toWho = normalizeStorePartner(tr.toPartner || '');
    if (fromWho !== 'Security' && fromWho !== 'Other') {
      transferByPartner.set(fromWho, round2((transferByPartner.get(fromWho) || 0) + amt));
    }
    if (toWho !== 'Security' && toWho !== 'Other') {
      transferByPartner.set(toWho, round2((transferByPartner.get(toWho) || 0) - amt));
    }
  }

  const securityShare = round2(sharedSecurityTotal / STORE_PARTNERS.length);

  const rows: PartnerCapitalRow[] = STORE_PARTNERS.map((partner) => {
    const setupPaid = round2(setupByPartner.get(partner) || 0);
    const cashPaid = round2(cashByPartner.get(partner) || 0);
    const transferNet = round2(transferByPartner.get(partner) || 0);
    const netContributed = round2(securityShare + setupPaid + cashPaid + transferNet);
    const pendingPayable = round2(Math.max(0, targetPerPartner - netContributed));

    const noteParts: string[] = [];
    if (pendingPayable === 0) {
      noteParts.push('Target settled');
    } else {
      noteParts.push(`Pending ${formatINR(pendingPayable)}`);
    }
    if (transferNet > 0) {
      noteParts.push(`+${formatINR(transferNet)} partner transfer`);
    } else if (transferNet < 0) {
      noteParts.push(`-${formatINR(Math.abs(transferNet))} adjusted`);
    }

    return {
      partnerName: partner,
      targetCapital: targetPerPartner,
      securityDepositShare: securityShare,
      setupExpensesPaid: setupPaid,
      cashMaterialPaid: cashPaid,
      internalTransferNet: transferNet,
      netContributed,
      pendingPayable,
      notes: noteParts.join(' · '),
    };
  });

  const totals = {
    targetCapital: round2(rows.reduce((s, r) => s + r.targetCapital, 0)),
    securityDepositShare: round2(rows.reduce((s, r) => s + r.securityDepositShare, 0)),
    setupExpensesPaid: round2(rows.reduce((s, r) => s + r.setupExpensesPaid, 0)),
    cashMaterialPaid: round2(rows.reduce((s, r) => s + r.cashMaterialPaid, 0)),
    internalTransferNet: round2(rows.reduce((s, r) => s + r.internalTransferNet, 0)),
    netContributed: round2(rows.reduce((s, r) => s + r.netContributed, 0)),
    pendingPayable: round2(rows.reduce((s, r) => s + r.pendingPayable, 0)),
    setupAndSecurityTotal: round2(
      sharedSecurityTotal + rows.reduce((s, r) => s + r.setupExpensesPaid, 0)
    ),
  };

  return { rows, totals };
}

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
  customerType?: string;
  customerAddress?: string;
  createdAt: string;
  items: Array<{
    productName: string;
    quantity: number;
    lineTotal: number | string;
    itemTag?: string;
  }>;
  subtotal: number | string;
  discountAmount: number | string;
  totalTax: number | string;
  roundOffAmount?: number | string;
  totalAmount: number | string;
  paymentMethod: string;
}): string {
  const lines = [
    `*PowerGain Supplements Store*`,
    `Bonda Gaon, Opp. Assam Roofing Ltd., Narangi, Guwahati - 781026`,
    `Contact: 9365329917, 87248 18644, 88224 58647`,
    `Invoice: *${params.invoiceNumber}*`,
    `Customer: ${params.customerName}${params.customerType && params.customerType !== 'Retail' ? ` (${params.customerType})` : ''}`,
    params.customerAddress?.trim()
      ? `Delivery Address: ${params.customerAddress.trim()}`
      : null,
    `Date: ${new Date(params.createdAt).toLocaleString('en-IN')}`,
    `----------------------------`,
    ...params.items.map((it) => {
      const tagLabel =
        it.itemTag && it.itemTag !== 'normal' ? ` [${it.itemTag.toUpperCase()}]` : '';
      return `• ${it.productName}${tagLabel} x${it.quantity} — ${formatINR(it.lineTotal)}`;
    }),
    `----------------------------`,
    `Taxable Value: ${formatINR(params.subtotal)}`,
    Number(params.totalTax) > 0 ? `GST Total: ${formatINR(params.totalTax)}` : `GST: Non-GST Retail Bill`,
    Number(params.discountAmount) > 0
      ? `Discount: -${formatINR(params.discountAmount)}`
      : null,
    Number(params.roundOffAmount || 0) !== 0
      ? `Round Off: ${formatINR(params.roundOffAmount || 0)}`
      : null,
    `*Payable Total: ${formatINR(params.totalAmount)}*`,
    `Payment Mode: ${params.paymentMethod}`,
    `Thank you for shopping at PowerGain!`,
  ].filter(Boolean);

  return lines.join('\n');
}

export function buildWhatsAppUdhaarReminder(params: {
  customerName: string;
  outstandingBalance: number | string;
}): string {
  const dueFormatted = formatINR(params.outstandingBalance);
  return [
    `Namaste ${params.customerName} ji,`,
    `Gentle reminder from *PowerGain Supplements Store* (Bonda Gaon, Narangi, Guwahati).`,
    `Aapka pending store balance (Udhaar) *${dueFormatted}* due hai.`,
    `Please UPI / Cash se jaldi clear kar dijiyega. Contact: 9365329917, 87248 18644, 88224 58647.`,
    `Thank you!`,
  ].join('\n');
}

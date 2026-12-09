export interface BackupProductRow {
  id: number;
  name: string;
  brand: string;
  category: string;
  imageUrl?: string;
  purchasePrice: string | number;
  sellingPrice: string | number;
  mrp: string | number;
  quantity: number;
  lowStockThreshold?: number;
  barcode: string;
  expiryDate: string;
  batchNumber: string;
  gstRate?: string | number;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface BackupCustomerRow {
  id: number;
  name: string;
  mobile: string;
  address?: string;
  customerType?: string;
  totalPurchases?: string | number;
  outstandingBalance?: string | number;
  createdAt?: string | Date;
}

export interface BackupCustomerPaymentRow {
  id?: number;
  customerId: number;
  amount: string | number;
  paymentMethod?: string;
  notes?: string;
  paymentDate: string;
  createdAt?: string | Date;
}

export interface BackupInvoiceRow {
  id: number;
  invoiceNumber: string;
  customerId?: number | null;
  customerName: string;
  customerMobile?: string;
  customerAddress?: string;
  customerType?: string;
  gstType?: string;
  subtotal: string | number;
  discountAmount?: string | number;
  cgstAmount?: string | number;
  sgstAmount?: string | number;
  igstAmount?: string | number;
  totalTax?: string | number;
  roundOffAmount?: string | number;
  totalAmount: string | number;
  totalCost?: string | number;
  paidAmount: string | number;
  splitCashAmount?: string | number;
  splitUpiAmount?: string | number;
  balanceDue?: string | number;
  paymentMethod: string;
  createdByUid?: string;
  actorName?: string;
  createdAt?: string | Date;
}

export interface BackupInvoiceItemRow {
  id?: number;
  invoiceId: number;
  productId: number | null;
  productName: string;
  barcode: string;
  quantity: number;
  unitPrice: string | number;
  purchasePrice: string | number;
  gstRate: string | number;
  taxableAmount: string | number;
  taxAmount: string | number;
  lineTotal: string | number;
  itemTag?: string;
}

export interface BackupSupplierRow {
  id: number;
  name: string;
  contactPerson?: string;
  mobile: string;
  email?: string;
  gstin?: string;
  address?: string;
  totalPurchased?: string | number;
  totalPaid?: string | number;
  balancePayable?: string | number;
  createdAt?: string | Date;
}

export interface BackupPurchaseRow {
  id: number;
  purchaseNumber: string;
  supplierId: number;
  supplierName: string;
  supplierInvoiceNo?: string;
  purchaseDate: string;
  totalAmount: string | number;
  paidAmount?: string | number;
  paymentStatus?: string;
  entryType?: string;
  notes?: string;
  actorName?: string;
  createdAt?: string | Date;
}

export interface BackupPurchaseItemRow {
  id?: number;
  purchaseId: number;
  productId: number | null;
  productName: string;
  quantity: number;
  unitCost: string | number;
  batchNumber?: string;
  expiryDate?: string;
  lineTotal: string | number;
}

export interface BackupSupplierPaymentRow {
  id?: number;
  supplierId: number;
  purchaseId?: number | null;
  amount: string | number;
  paymentMethod?: string;
  notes?: string;
  paymentDate: string;
  createdAt?: string | Date;
}

export interface BackupExpenseRow {
  id?: number;
  title: string;
  category: string;
  amount: string | number;
  expenseDate: string;
  paymentMethod?: string;
  paidBy?: string;
  notes?: string;
  createdByUid?: string;
  actorName?: string;
  createdAt?: string | Date;
}

export interface BackupCapitalEntryRow {
  id?: number;
  title: string;
  partnerName?: string;
  entryType?: string;
  amount: string | number;
  entryDate: string;
  notes?: string;
  createdByUid?: string;
  actorName?: string;
  createdAt?: string | Date;
}

export interface BackupPartnerTransferRow {
  id?: number;
  fromPartner: string;
  toPartner: string;
  amount: string | number;
  transferDate: string;
  notes?: string;
  createdByUid?: string;
  actorName?: string;
  createdAt?: string | Date;
}

export interface NormalizedBackupTables {
  products: BackupProductRow[];
  customers: BackupCustomerRow[];
  customerPayments: BackupCustomerPaymentRow[];
  invoices: BackupInvoiceRow[];
  invoiceItems: BackupInvoiceItemRow[];
  suppliers: BackupSupplierRow[];
  purchases: BackupPurchaseRow[];
  purchaseItems: BackupPurchaseItemRow[];
  supplierPayments: BackupSupplierPaymentRow[];
  expenses: BackupExpenseRow[];
  capitalEntries?: BackupCapitalEntryRow[];
  partnerTransfers?: BackupPartnerTransferRow[];
}

export interface ValidatedBackupPayload {
  exportedAt: string;
  store: string;
  tables: NormalizedBackupTables;
  totalRecords: number;
}

export interface BackupRestoreResult {
  productsRestored: number;
  customersRestored: number;
  suppliersRestored: number;
  purchasesRestored: number;
  invoicesRestored: number;
  paymentsRestored: number;
  expensesRestored: number;
  capitalRestored?: number;
  transfersRestored?: number;
  skippedDuplicates: number;
}

const CORE_TABLE_KEYS = [
  'products',
  'customers',
  'invoices',
  'suppliers',
  'purchases',
  'expenses',
] as const;

const ALL_TABLE_KEYS = [
  'products',
  'customers',
  'customerPayments',
  'invoices',
  'invoiceItems',
  'suppliers',
  'purchases',
  'purchaseItems',
  'supplierPayments',
  'expenses',
  'capitalEntries',
  'partnerTransfers',
] as const;

export function parseAndValidateBackup(
  input: unknown
): { ok: true; data: ValidatedBackupPayload } | { ok: false; error: string } {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input);
    } catch {
      return { ok: false, error: 'Invalid JSON file. Please select a valid PowerGain .json backup.' };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup file must contain a JSON object with a "tables" section.' };
  }

  const root = parsed as Record<string, unknown>;
  if (!root.tables || typeof root.tables !== 'object' || Array.isArray(root.tables)) {
    return { ok: false, error: 'Invalid backup format: missing "tables" object.' };
  }

  const rawTables = root.tables as Record<string, unknown>;

  const hasCoreTable = CORE_TABLE_KEYS.some((key) => Array.isArray(rawTables[key]));
  if (!hasCoreTable) {
    return {
      ok: false,
      error: 'Invalid backup format: no recognized store tables (products, customers, invoices, expenses) found.',
    };
  }

  for (const key of ALL_TABLE_KEYS) {
    if (rawTables[key] !== undefined && !Array.isArray(rawTables[key])) {
      return {
        ok: false,
        error: `Invalid backup format: "${key}" must be an array.`,
      };
    }
  }

  const tables: NormalizedBackupTables = {
    products: (rawTables.products as BackupProductRow[]) ?? [],
    customers: (rawTables.customers as BackupCustomerRow[]) ?? [],
    customerPayments: (rawTables.customerPayments as BackupCustomerPaymentRow[]) ?? [],
    invoices: (rawTables.invoices as BackupInvoiceRow[]) ?? [],
    invoiceItems: (rawTables.invoiceItems as BackupInvoiceItemRow[]) ?? [],
    suppliers: (rawTables.suppliers as BackupSupplierRow[]) ?? [],
    purchases: (rawTables.purchases as BackupPurchaseRow[]) ?? [],
    purchaseItems: (rawTables.purchaseItems as BackupPurchaseItemRow[]) ?? [],
    supplierPayments: (rawTables.supplierPayments as BackupSupplierPaymentRow[]) ?? [],
    expenses: (rawTables.expenses as BackupExpenseRow[]) ?? [],
    capitalEntries: (rawTables.capitalEntries as BackupCapitalEntryRow[]) ?? [],
    partnerTransfers: (rawTables.partnerTransfers as BackupPartnerTransferRow[]) ?? [],
  };

  const totalRecords =
    tables.products.length +
    tables.customers.length +
    tables.customerPayments.length +
    tables.invoices.length +
    tables.invoiceItems.length +
    tables.suppliers.length +
    tables.purchases.length +
    tables.purchaseItems.length +
    tables.supplierPayments.length +
    tables.expenses.length +
    (tables.capitalEntries?.length ?? 0) +
    (tables.partnerTransfers?.length ?? 0);

  return {
    ok: true,
    data: {
      exportedAt: typeof root.exportedAt === 'string' ? root.exportedAt : '',
      store: typeof root.store === 'string' ? root.store : 'PowerGain Supplements Store',
      tables,
      totalRecords,
    },
  };
}

export type UserRole = 'admin' | 'staff';

export type StorePartner = 'Dharmendra' | 'Abhinash' | 'Aman' | 'Bicky';
export type StoreActor = 'Aman Sai' | 'Bicky' | 'Dharmendra' | 'Abhinash';
export type CustomerType = 'Retail' | 'Gym Trainer';
export type ItemTag = 'normal' | 'foc' | 'return' | 'damage';
export type PurchaseEntryType = 'paid' | 'opening' | 'free';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  username: string | null;
  name: string;
  role: UserRole;
  isActive?: boolean;
  createdAt?: string;
}

export interface ProductAlerts {
  isOutOfStock: boolean;
  isLowStock: boolean;
  isExpired: boolean;
  isNearExpiry: boolean;
  daysToExpiry: number | null;
}

export interface Product {
  id: number;
  name: string;
  brand: string;
  category: string;
  imageUrl: string;
  purchasePrice: string;
  sellingPrice: string;
  mrp: string;
  quantity: number;
  lowStockThreshold: number;
  barcode: string;
  expiryDate: string;
  batchNumber: string;
  gstRate: string;
  createdAt: string;
  updatedAt: string;
  alerts: ProductAlerts;
  totalPurchasedQty?: number;
  totalSoldQty?: number;
  stockValue?: number;
}

export interface Customer {
  id: number;
  name: string;
  mobile: string;
  address: string;
  customerType?: CustomerType | string;
  totalPurchases: string;
  outstandingBalance: string;
  createdAt: string;
}

export interface CustomerPayment {
  id: number;
  customerId: number;
  amount: string;
  paymentMethod: string;
  notes: string;
  paymentDate: string;
  createdAt: string;
}

export interface InvoiceItem {
  id: number;
  invoiceId: number;
  productId: number | null;
  productName: string;
  barcode: string;
  quantity: number;
  unitPrice: string;
  purchasePrice: string;
  gstRate: string;
  taxableAmount: string;
  taxAmount: string;
  lineTotal: string;
  itemTag?: ItemTag | string;
}

export interface Invoice {
  id: number;
  invoiceNumber: string;
  customerId: number | null;
  customerName: string;
  customerMobile: string;
  customerAddress?: string;
  customerType?: CustomerType | string;
  gstType: 'CGST_SGST' | 'IGST';
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalTax: string;
  roundOffAmount?: string;
  totalAmount: string;
  totalCost: string;
  paidAmount: string;
  splitCashAmount?: string;
  splitUpiAmount?: string;
  balanceDue: string;
  paymentMethod: string;
  createdByUid: string;
  actorName?: string;
  createdAt: string;
  items?: InvoiceItem[];
}

export interface Supplier {
  id: number;
  name: string;
  contactPerson: string;
  mobile: string;
  email: string;
  gstin: string;
  address: string;
  totalPurchased: string;
  totalPaid: string;
  balancePayable: string;
  createdAt: string;
}

export interface PurchaseItem {
  id: number;
  purchaseId: number;
  productId: number | null;
  productName: string;
  quantity: number;
  unitCost: string;
  batchNumber: string;
  expiryDate: string;
  lineTotal: string;
}

export interface Purchase {
  id: number;
  purchaseNumber: string;
  supplierId: number;
  supplierName: string;
  supplierInvoiceNo: string;
  purchaseDate: string;
  totalAmount: string;
  paidAmount: string;
  paymentStatus: string;
  entryType?: PurchaseEntryType | string;
  notes: string;
  actorName?: string;
  createdAt: string;
  items: PurchaseItem[];
}

export interface Expense {
  id: number;
  title: string;
  category: string;
  amount: string;
  expenseDate: string;
  paymentMethod: string;
  paidBy?: string;
  notes: string;
  createdByUid: string;
  actorName?: string;
  createdAt: string;
}

export interface CapitalEntry {
  id: number;
  title: string;
  partnerName: string;
  entryType: 'cash_in' | 'withdrawal' | 'setup_investment' | string;
  amount: string;
  entryDate: string;
  notes: string;
  createdByUid: string;
  actorName?: string;
  createdAt: string;
}

export interface PartnerTransfer {
  id: number;
  fromPartner: string;
  toPartner: string;
  amount: string;
  transferDate: string;
  notes: string;
  createdByUid: string;
  actorName?: string;
  createdAt: string;
}

export interface PartnerCapitalRow {
  partnerName: StorePartner;
  targetCapital: number;
  securityDepositShare: number;
  setupExpensesPaid: number;
  cashMaterialPaid: number;
  internalTransferNet: number;
  netContributed: number;
  pendingPayable: number;
  notes: string;
}

export interface PartnerLedgerSummary {
  rows: PartnerCapitalRow[];
  totals: {
    targetCapital: number;
    securityDepositShare: number;
    setupExpensesPaid: number;
    cashMaterialPaid: number;
    internalTransferNet: number;
    netContributed: number;
    pendingPayable: number;
    setupAndSecurityTotal: number;
  };
  setupEntries: CapitalEntry[];
  cashEntries: CapitalEntry[];
  transfers: PartnerTransfer[];
}

export interface TopSellingProduct {
  productName: string;
  unitsSold: number;
  revenue: number;
  profit: number;
}

export interface MonthlySalesVsExpense {
  month: string;
  label: string;
  sales: number;
  expenses: number;
  profit: number;
}

export interface DashboardData {
  kpis: {
    todaySales: number;
    totalSales: number;
    collectedSales: number;
    totalInvoices: number;
    totalPurchasedQty: number;
    totalSoldQty: number;
    closingStockUnits: number;
    closingStockValue: number;
    totalPurchases: number;
    totalPurchasesPaid: number;
    totalSupplierPayable: number;
    totalProfit: number;
    availableProfit: number;
    availablePurchase: number;
    availableBalance: number;
    grossProfit: number;
    totalExpenses: number;
    totalCashExpenses: number;
    netCapitalCashIn: number;
    setupInvestmentTotal: number;
    pendingPartnerCapital: number;
    totalPartnerTarget: number;
    totalPartnerContributed: number;
    overallNetProfit: number;
    totalProducts: number;
    lowStockCount: number;
    expiryAlertCount: number;
    totalCustomers: number;
    totalCustomerCredit: number;
    udhaarCustomersCount: number;
  };
  chartSeries: Array<{
    date: string;
    sales: number;
    profit: number;
    expenses: number;
  }>;
  monthlySeries: MonthlySalesVsExpense[];
  topSellingProducts: TopSellingProduct[];
  categoryBreakdown: Array<{
    category: string;
    stockValue: number;
    units: number;
  }>;
  recentTransactions: Invoice[];
  lowStockProducts: Product[];
  expiryAlertProducts: Product[];
}

export type AppTab =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'customers'
  | 'purchases'
  | 'expenses'
  | 'partners'
  | 'reports'
  | 'about';

export type UserRole = 'admin' | 'staff';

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
}

export interface Customer {
  id: number;
  name: string;
  mobile: string;
  address: string;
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
}

export interface Invoice {
  id: number;
  invoiceNumber: string;
  customerId: number | null;
  customerName: string;
  customerMobile: string;
  customerAddress?: string;
  gstType: 'CGST_SGST' | 'IGST';
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalTax: string;
  totalAmount: string;
  totalCost: string;
  paidAmount: string;
  balanceDue: string;
  paymentMethod: string;
  createdByUid: string;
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
  notes: string;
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
  notes: string;
  createdByUid: string;
  createdAt: string;
}

export interface DashboardData {
  kpis: {
    todaySales: number;
    monthlySales: number;
    monthlyPurchases: number;
    totalProfit: number;
    availableProfit: number;
    grossProfit: number;
    totalExpenses: number;
    overallNetProfit: number;
    totalProducts: number;
    lowStockCount: number;
    expiryAlertCount: number;
    totalCustomers: number;
    totalCustomerCredit: number;
  };
  chartSeries: Array<{
    date: string;
    sales: number;
    profit: number;
    expenses: number;
  }>;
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
  | 'reports'
  | 'about';

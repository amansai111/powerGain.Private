import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  username: text('username').unique(),
  name: text('name').notNull(),
  role: text('role').notNull().default('staff'), // 'admin' | 'staff'
  passwordHash: text('password_hash'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  brand: text('brand').notNull(),
  category: text('category').notNull(),
  imageUrl: text('image_url').notNull().default(''),
  purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }).notNull(),
  sellingPrice: numeric('selling_price', { precision: 12, scale: 2 }).notNull(),
  mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull(),
  quantity: integer('quantity').notNull().default(0),
  lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
  barcode: text('barcode').notNull().default(''),
  expiryDate: text('expiry_date').notNull(), // YYYY-MM-DD
  batchNumber: text('batch_number').notNull(),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('0.00'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  mobile: text('mobile').notNull().unique(),
  address: text('address').notNull().default(''),
  customerType: text('customer_type').notNull().default('Retail'), // 'Retail' | 'Gym Trainer'
  totalPurchases: numeric('total_purchases', { precision: 12, scale: 2 }).notNull().default('0.00'),
  outstandingBalance: numeric('outstanding_balance', { precision: 12, scale: 2 }).notNull().default('0.00'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const customerPayments = pgTable('customer_payments', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id')
    .references(() => customers.id, { onDelete: 'cascade' })
    .notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').notNull().default('Cash'),
  notes: text('notes').notNull().default(''),
  paymentDate: text('payment_date').notNull(), // YYYY-MM-DD
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull(),
  customerMobile: text('customer_mobile').notNull().default(''),
  customerAddress: text('customer_address').notNull().default(''),
  customerType: text('customer_type').notNull().default('Retail'),
  gstType: text('gst_type').notNull().default('CGST_SGST'), // 'CGST_SGST' | 'IGST'
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  cgstAmount: numeric('cgst_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  sgstAmount: numeric('sgst_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  igstAmount: numeric('igst_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  totalTax: numeric('total_tax', { precision: 12, scale: 2 }).notNull().default('0.00'),
  roundOffAmount: numeric('round_off_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  totalCost: numeric('total_cost', { precision: 12, scale: 2 }).notNull().default('0.00'),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull(),
  splitCashAmount: numeric('split_cash_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  splitUpiAmount: numeric('split_upi_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  balanceDue: numeric('balance_due', { precision: 12, scale: 2 }).notNull().default('0.00'),
  paymentMethod: text('payment_method').notNull(), // 'Cash' | 'UPI' | 'Card' | 'Split' | 'Credit' | 'FOC' | 'Damage' | 'Other'
  createdByUid: text('created_by_uid').notNull().default(''),
  actorName: text('actor_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invoiceItems = pgTable('invoice_items', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id')
    .references(() => invoices.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'set null' }),
  productName: text('product_name').notNull(),
  barcode: text('barcode').notNull(),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }).notNull(),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull(),
  taxableAmount: numeric('taxable_amount', { precision: 12, scale: 2 }).notNull(),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull(),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  itemTag: text('item_tag').notNull().default('normal'), // 'normal' | 'foc' | 'return' | 'damage'
});

export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  contactPerson: text('contact_person').notNull().default(''),
  mobile: text('mobile').notNull(),
  email: text('email').notNull().default(''),
  gstin: text('gstin').notNull().default(''),
  address: text('address').notNull().default(''),
  totalPurchased: numeric('total_purchased', { precision: 12, scale: 2 }).notNull().default('0.00'),
  totalPaid: numeric('total_paid', { precision: 12, scale: 2 }).notNull().default('0.00'),
  balancePayable: numeric('balance_payable', { precision: 12, scale: 2 }).notNull().default('0.00'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const purchases = pgTable('purchases', {
  id: serial('id').primaryKey(),
  purchaseNumber: text('purchase_number').notNull().unique(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id, { onDelete: 'restrict' })
    .notNull(),
  supplierName: text('supplier_name').notNull(),
  supplierInvoiceNo: text('supplier_invoice_no').notNull().default(''),
  purchaseDate: text('purchase_date').notNull(), // YYYY-MM-DD
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  paymentStatus: text('payment_status').notNull().default('Paid'), // 'Paid' | 'Partial' | 'Unpaid'
  entryType: text('entry_type').notNull().default('paid'), // 'paid' | 'opening' | 'free'
  notes: text('notes').notNull().default(''),
  actorName: text('actor_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const purchaseItems = pgTable('purchase_items', {
  id: serial('id').primaryKey(),
  purchaseId: integer('purchase_id')
    .references(() => purchases.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'set null' }),
  productName: text('product_name').notNull(),
  quantity: integer('quantity').notNull(),
  unitCost: numeric('unit_cost', { precision: 12, scale: 2 }).notNull(),
  batchNumber: text('batch_number').notNull().default(''),
  expiryDate: text('expiry_date').notNull().default(''),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
});

export const supplierPayments = pgTable('supplier_payments', {
  id: serial('id').primaryKey(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id, { onDelete: 'cascade' })
    .notNull(),
  purchaseId: integer('purchase_id').references(() => purchases.id, { onDelete: 'set null' }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').notNull().default('Bank Transfer'),
  notes: text('notes').notNull().default(''),
  paymentDate: text('payment_date').notNull(), // YYYY-MM-DD
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  expenseDate: text('expense_date').notNull(), // YYYY-MM-DD
  paymentMethod: text('payment_method').notNull().default('Cash'),
  paidBy: text('paid_by').notNull().default('Store'),
  notes: text('notes').notNull().default(''),
  createdByUid: text('created_by_uid').notNull().default(''),
  actorName: text('actor_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const storeCounters = pgTable('store_counters', {
  key: text('key').primaryKey(),
  value: integer('value').notNull().default(0),
});

export const capitalEntries = pgTable('capital_entries', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  partnerName: text('partner_name').notNull().default('Store Capital'),
  entryType: text('entry_type').notNull().default('cash_in'), // 'cash_in' | 'withdrawal' | 'setup_investment'
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  entryDate: text('entry_date').notNull(), // YYYY-MM-DD
  notes: text('notes').notNull().default(''),
  createdByUid: text('created_by_uid').notNull().default(''),
  actorName: text('actor_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const partnerTransfers = pgTable('partner_transfers', {
  id: serial('id').primaryKey(),
  fromPartner: text('from_partner').notNull(),
  toPartner: text('to_partner').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  transferDate: text('transfer_date').notNull(), // YYYY-MM-DD
  notes: text('notes').notNull().default(''),
  createdByUid: text('created_by_uid').notNull().default(''),
  actorName: text('actor_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const customersRelations = relations(customers, ({ many }) => ({
  invoices: many(invoices),
  payments: many(customerPayments),
}));

export const customerPaymentsRelations = relations(customerPayments, ({ one }) => ({
  customer: one(customers, {
    fields: [customerPayments.customerId],
    references: [customers.id],
  }),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  customer: one(customers, {
    fields: [invoices.customerId],
    references: [customers.id],
  }),
  items: many(invoiceItems),
}));

export const invoiceItemsRelations = relations(invoiceItems, ({ one }) => ({
  invoice: one(invoices, {
    fields: [invoiceItems.invoiceId],
    references: [invoices.id],
  }),
  product: one(products, {
    fields: [invoiceItems.productId],
    references: [products.id],
  }),
}));

export const suppliersRelations = relations(suppliers, ({ many }) => ({
  purchases: many(purchases),
  payments: many(supplierPayments),
}));

export const purchasesRelations = relations(purchases, ({ one, many }) => ({
  supplier: one(suppliers, {
    fields: [purchases.supplierId],
    references: [suppliers.id],
  }),
  items: many(purchaseItems),
}));

export const purchaseItemsRelations = relations(purchaseItems, ({ one }) => ({
  purchase: one(purchases, {
    fields: [purchaseItems.purchaseId],
    references: [purchases.id],
  }),
  product: one(products, {
    fields: [purchaseItems.productId],
    references: [products.id],
  }),
}));

export const supplierPaymentsRelations = relations(supplierPayments, ({ one }) => ({
  supplier: one(suppliers, {
    fields: [supplierPayments.supplierId],
    references: [suppliers.id],
  }),
  purchase: one(purchases, {
    fields: [supplierPayments.purchaseId],
    references: [purchases.id],
  }),
}));

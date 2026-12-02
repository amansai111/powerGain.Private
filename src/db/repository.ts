import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  customerPayments,
  customers,
  expenses,
  invoiceItems,
  invoices,
  products,
  purchaseItems,
  purchases,
  supplierPayments,
  suppliers,
  users,
} from './schema.ts';
import {
  calculateCartTotals,
  calculateProfitSummary,
  getStockAndExpiryStatus,
  type GstType,
} from '../utils/billingMath.ts';
import {
  parseAndValidateBackup,
  type BackupRestoreResult,
} from '../utils/backupValidation.ts';

export class BusinessError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function toNum(v: string | number | null | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function toMoneyStr(n: number): string {
  return (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
}

// ==========================================
// PRODUCTS & INVENTORY
// ==========================================

export async function listProducts(search?: string, category?: string) {
  try {
    const conditions = [];
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(
        or(
          ilike(products.name, q),
          ilike(products.brand, q),
          ilike(products.barcode, q),
          ilike(products.batchNumber, q)
        )
      );
    }
    if (category && category !== 'All') {
      conditions.push(eq(products.category, category));
    }

    const rows =
      conditions.length > 0
        ? await db
            .select()
            .from(products)
            .where(and(...conditions))
            .orderBy(desc(products.id))
        : await db.select().from(products).orderBy(desc(products.id));

    return rows.map((p) => ({
      ...p,
      alerts: getStockAndExpiryStatus(p.quantity, p.lowStockThreshold, p.expiryDate),
    }));
  } catch (err) {
    console.error('Failed to list products:', err);
    throw new Error('Failed to load products.', { cause: err });
  }
}

export async function createProduct(input: {
  name: string;
  brand: string;
  category: string;
  imageUrl?: string;
  purchasePrice: number;
  sellingPrice: number;
  mrp: number;
  quantity: number;
  lowStockThreshold?: number;
  barcode: string;
  expiryDate: string;
  batchNumber: string;
  gstRate: number;
}) {
  try {
    const [created] = await db
      .insert(products)
      .values({
        name: input.name.trim(),
        brand: input.brand.trim(),
        category: input.category.trim(),
        imageUrl: input.imageUrl?.trim() || '',
        purchasePrice: toMoneyStr(input.purchasePrice),
        sellingPrice: toMoneyStr(input.sellingPrice),
        mrp: toMoneyStr(input.mrp),
        quantity: Math.max(0, Math.floor(input.quantity)),
        lowStockThreshold: Math.max(1, Math.floor(input.lowStockThreshold ?? 5)),
        barcode: input.barcode.trim(),
        expiryDate: input.expiryDate.trim(),
        batchNumber: input.batchNumber.trim(),
        gstRate: toMoneyStr(input.gstRate),
      })
      .returning();

    return {
      ...created,
      alerts: getStockAndExpiryStatus(
        created.quantity,
        created.lowStockThreshold,
        created.expiryDate
      ),
    };
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      throw new BusinessError('A product with this barcode already exists.', 409);
    }
    console.error('Failed to create product:', err);
    throw new Error('Failed to save product.', { cause: err });
  }
}

export async function updateProduct(
  id: number,
  input: Partial<{
    name: string;
    brand: string;
    category: string;
    imageUrl: string;
    purchasePrice: number;
    sellingPrice: number;
    mrp: number;
    quantity: number;
    lowStockThreshold: number;
    barcode: string;
    expiryDate: string;
    batchNumber: string;
    gstRate: number;
  }>
) {
  try {
    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) updateData.name = input.name.trim();
    if (input.brand !== undefined) updateData.brand = input.brand.trim();
    if (input.category !== undefined) updateData.category = input.category.trim();
    if (input.imageUrl !== undefined) updateData.imageUrl = input.imageUrl.trim();
    if (input.purchasePrice !== undefined)
      updateData.purchasePrice = toMoneyStr(input.purchasePrice);
    if (input.sellingPrice !== undefined)
      updateData.sellingPrice = toMoneyStr(input.sellingPrice);
    if (input.mrp !== undefined) updateData.mrp = toMoneyStr(input.mrp);
    if (input.quantity !== undefined)
      updateData.quantity = Math.max(0, Math.floor(input.quantity));
    if (input.lowStockThreshold !== undefined)
      updateData.lowStockThreshold = Math.max(1, Math.floor(input.lowStockThreshold));
    if (input.barcode !== undefined) updateData.barcode = input.barcode.trim();
    if (input.expiryDate !== undefined) updateData.expiryDate = input.expiryDate.trim();
    if (input.batchNumber !== undefined) updateData.batchNumber = input.batchNumber.trim();
    if (input.gstRate !== undefined) updateData.gstRate = toMoneyStr(input.gstRate);

    const [updated] = await db
      .update(products)
      .set(updateData)
      .where(eq(products.id, id))
      .returning();

    if (!updated) {
      throw new BusinessError('Product not found.', 404);
    }

    return {
      ...updated,
      alerts: getStockAndExpiryStatus(
        updated.quantity,
        updated.lowStockThreshold,
        updated.expiryDate
      ),
    };
  } catch (err: unknown) {
    if (err instanceof BusinessError) throw err;
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      throw new BusinessError('Another product already uses this barcode.', 409);
    }
    console.error('Failed to update product:', err);
    throw new Error('Failed to update product.', { cause: err });
  }
}

export async function deleteProduct(id: number) {
  try {
    const [deleted] = await db
      .delete(products)
      .where(eq(products.id, id))
      .returning();
    if (!deleted) {
      throw new BusinessError('Product not found.', 404);
    }
    return deleted;
  } catch (err: unknown) {
    if (err instanceof BusinessError) throw err;
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23503') {
      throw new BusinessError(
        'Cannot delete product because it is referenced in existing invoices or purchases. Set quantity to 0 instead.',
        409
      );
    }
    console.error('Failed to delete product:', err);
    throw new Error('Failed to delete product.', { cause: err });
  }
}

export async function bulkImportProducts(
  rows: Array<{
    name: string;
    brand: string;
    category: string;
    purchasePrice: number;
    sellingPrice: number;
    mrp: number;
    quantity: number;
    lowStockThreshold: number;
    barcode: string;
    expiryDate: string;
    batchNumber: string;
    gstRate: number;
  }>,
  mode: 'upsert' | 'skip' = 'upsert'
) {
  if (!rows.length) {
    throw new BusinessError('No valid product rows provided for import.', 400);
  }
  try {
    return await db.transaction(async (tx) => {
      let insertedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const row of rows) {
        const cleanBarcode = row.barcode.trim();
        const existing = await tx
          .select({ id: products.id })
          .from(products)
          .where(eq(products.barcode, cleanBarcode))
          .limit(1);

        if (existing.length > 0) {
          if (mode === 'skip') {
            skippedCount += 1;
            continue;
          }
          await tx
            .update(products)
            .set({
              name: row.name.trim(),
              brand: row.brand.trim(),
              category: row.category.trim(),
              purchasePrice: toMoneyStr(row.purchasePrice),
              sellingPrice: toMoneyStr(row.sellingPrice),
              mrp: toMoneyStr(row.mrp),
              quantity: Math.max(0, Math.floor(row.quantity)),
              lowStockThreshold: Math.max(1, Math.floor(row.lowStockThreshold || 5)),
              expiryDate: row.expiryDate.trim(),
              batchNumber: row.batchNumber.trim(),
              gstRate: toMoneyStr(row.gstRate),
              updatedAt: new Date(),
            })
            .where(eq(products.id, existing[0].id));
          updatedCount += 1;
        } else {
          await tx.insert(products).values({
            name: row.name.trim(),
            brand: row.brand.trim(),
            category: row.category.trim(),
            imageUrl: '',
            purchasePrice: toMoneyStr(row.purchasePrice),
            sellingPrice: toMoneyStr(row.sellingPrice),
            mrp: toMoneyStr(row.mrp),
            quantity: Math.max(0, Math.floor(row.quantity)),
            lowStockThreshold: Math.max(1, Math.floor(row.lowStockThreshold || 5)),
            barcode: cleanBarcode,
            expiryDate: row.expiryDate.trim(),
            batchNumber: row.batchNumber.trim(),
            gstRate: toMoneyStr(row.gstRate),
          });
          insertedCount += 1;
        }
      }

      return { insertedCount, updatedCount, skippedCount };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to bulk import products:', err);
    throw new Error('Failed to import products from Excel.', { cause: err });
  }
}

// ==========================================
// CUSTOMERS & LEDGER
// ==========================================

export async function listCustomers(search?: string) {
  try {
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      return await db
        .select()
        .from(customers)
        .where(or(ilike(customers.name, q), ilike(customers.mobile, q)))
        .orderBy(desc(customers.id));
    }
    return await db.select().from(customers).orderBy(desc(customers.id));
  } catch (err) {
    console.error('Failed to list customers:', err);
    throw new Error('Failed to load customers.', { cause: err });
  }
}

export async function createCustomer(input: {
  name: string;
  mobile: string;
  address?: string;
}) {
  try {
    const [created] = await db
      .insert(customers)
      .values({
        name: input.name.trim(),
        mobile: input.mobile.trim(),
        address: input.address?.trim() || '',
      })
      .returning();
    return created;
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      throw new BusinessError('A customer with this mobile number already exists.', 409);
    }
    console.error('Failed to create customer:', err);
    throw new Error('Failed to save customer.', { cause: err });
  }
}

export async function updateCustomer(
  id: number,
  input: { name?: string; mobile?: string; address?: string }
) {
  try {
    const updateData: Record<string, string> = {};
    if (input.name !== undefined) updateData.name = input.name.trim();
    if (input.mobile !== undefined) updateData.mobile = input.mobile.trim();
    if (input.address !== undefined) updateData.address = input.address.trim();

    const [updated] = await db
      .update(customers)
      .set(updateData)
      .where(eq(customers.id, id))
      .returning();
    if (!updated) throw new BusinessError('Customer not found.', 404);
    return updated;
  } catch (err: unknown) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to update customer:', err);
    throw new Error('Failed to update customer.', { cause: err });
  }
}

export async function bulkImportCustomers(
  rows: Array<{
    name: string;
    mobile: string;
    address: string;
    outstandingBalance: number;
  }>,
  mode: 'upsert' | 'skip' = 'upsert'
) {
  if (!rows.length) {
    throw new BusinessError('No valid customer rows provided for import.', 400);
  }
  try {
    return await db.transaction(async (tx) => {
      let insertedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const row of rows) {
        const cleanMobile = row.mobile.trim();
        const existing = await tx
          .select({ id: customers.id })
          .from(customers)
          .where(eq(customers.mobile, cleanMobile))
          .limit(1);

        if (existing.length > 0) {
          if (mode === 'skip') {
            skippedCount += 1;
            continue;
          }
          await tx
            .update(customers)
            .set({
              name: row.name.trim(),
              address: row.address.trim(),
            })
            .where(eq(customers.id, existing[0].id));
          updatedCount += 1;
        } else {
          await tx.insert(customers).values({
            name: row.name.trim(),
            mobile: cleanMobile,
            address: row.address.trim(),
            outstandingBalance: toMoneyStr(Math.max(0, row.outstandingBalance || 0)),
          });
          insertedCount += 1;
        }
      }

      return { insertedCount, updatedCount, skippedCount };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to bulk import customers:', err);
    throw new Error('Failed to import customers from Excel.', { cause: err });
  }
}

export async function getCustomerLedger(customerId: number) {
  try {
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!customer) throw new BusinessError('Customer not found.', 404);

    const customerInvoices = await db
      .select()
      .from(invoices)
      .where(eq(invoices.customerId, customerId))
      .orderBy(desc(invoices.createdAt));

    const payments = await db
      .select()
      .from(customerPayments)
      .where(eq(customerPayments.customerId, customerId))
      .orderBy(desc(customerPayments.createdAt));

    return { customer, invoices: customerInvoices, payments };
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to fetch customer ledger:', err);
    throw new Error('Failed to fetch customer history.', { cause: err });
  }
}

export async function recordCustomerPayment(input: {
  customerId: number;
  amount: number;
  paymentMethod: string;
  notes?: string;
}) {
  if (input.amount <= 0) {
    throw new BusinessError('Payment amount must be greater than zero.', 400);
  }
  try {
    return await db.transaction(async (tx) => {
      const [cust] = await tx
        .select()
        .from(customers)
        .where(eq(customers.id, input.customerId))
        .limit(1);
      if (!cust) throw new BusinessError('Customer not found.', 404);

      const currentDue = toNum(cust.outstandingBalance);
      const nextDue = Math.max(0, currentDue - input.amount);

      await tx
        .update(customers)
        .set({ outstandingBalance: toMoneyStr(nextDue) })
        .where(eq(customers.id, input.customerId));

      const [payment] = await tx
        .insert(customerPayments)
        .values({
          customerId: input.customerId,
          amount: toMoneyStr(input.amount),
          paymentMethod: input.paymentMethod || 'Cash',
          notes: input.notes?.trim() || '',
          paymentDate: new Date().toISOString().slice(0, 10),
        })
        .returning();

      return { payment, updatedBalance: toMoneyStr(nextDue) };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to record customer payment:', err);
    throw new Error('Failed to record payment.', { cause: err });
  }
}

// ==========================================
// SMART POS BILLING & INVOICES
// ==========================================

export async function createPosInvoice(input: {
  customerId?: number | null;
  customerName: string;
  customerMobile?: string;
  gstType: GstType;
  discountInput: number;
  discountMode: 'percent' | 'flat';
  paymentMethod: string;
  paidAmount?: number;
  items: Array<{ productId: number; quantity: number }>;
  createdByUid: string;
}) {
  if (!input.items || input.items.length === 0) {
    throw new BusinessError('Add at least one product to the invoice.', 400);
  }

  try {
    return await db.transaction(async (tx) => {
      const cartInputs = [];

      for (const reqItem of input.items) {
        if (reqItem.quantity <= 0) {
          throw new BusinessError('Item quantity must be at least 1.', 400);
        }

        // Atomic conditional decrement to prevent negative stock under concurrency
        const updatedProducts = await tx
          .update(products)
          .set({
            quantity: sql`${products.quantity} - ${reqItem.quantity}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(products.id, reqItem.productId),
              gte(products.quantity, reqItem.quantity)
            )
          )
          .returning();

        if (updatedProducts.length === 0) {
          const [existing] = await tx
            .select()
            .from(products)
            .where(eq(products.id, reqItem.productId))
            .limit(1);
          if (!existing) {
            throw new BusinessError(`Product ID ${reqItem.productId} not found.`, 404);
          }
          throw new BusinessError(
            `Insufficient stock for "${existing.name}" (Available: ${existing.quantity}).`,
            409
          );
        }

        const prod = updatedProducts[0];
        cartInputs.push({
          productId: prod.id,
          productName: prod.name,
          barcode: prod.barcode,
          quantity: reqItem.quantity,
          unitPrice: toNum(prod.sellingPrice),
          purchasePrice: toNum(prod.purchasePrice),
          gstRate: toNum(prod.gstRate),
        });
      }

      const totals = calculateCartTotals(
        cartInputs,
        input.discountInput || 0,
        input.discountMode || 'percent',
        input.gstType || 'CGST_SGST'
      );

      const paidAmount =
        input.paymentMethod === 'Credit'
          ? Math.max(0, Math.min(totals.totalAmount, input.paidAmount ?? 0))
          : input.paidAmount !== undefined
            ? Math.max(0, Math.min(totals.totalAmount, input.paidAmount))
            : totals.totalAmount;

      const balanceDue = Math.max(0, totals.totalAmount - paidAmount);

      const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(invoices);
      const seq = String(count + 1).padStart(4, '0');
      const randSuffix = Math.floor(10 + Math.random() * 90);
      const invoiceNumber = `PG-${dateTag}-${seq}${randSuffix}`;

      let resolvedCustomerId = input.customerId || null;
      let resolvedName = input.customerName.trim() || 'Walk-in Customer';
      let resolvedMobile = input.customerMobile?.trim() || '';

      if (resolvedCustomerId) {
        const [cust] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, resolvedCustomerId))
          .limit(1);
        if (cust) {
          resolvedName = cust.name;
          resolvedMobile = cust.mobile;
          await tx
            .update(customers)
            .set({
              totalPurchases: toMoneyStr(toNum(cust.totalPurchases) + totals.totalAmount),
              outstandingBalance: toMoneyStr(toNum(cust.outstandingBalance) + balanceDue),
            })
            .where(eq(customers.id, cust.id));
        } else {
          resolvedCustomerId = null;
        }
      }

      const [createdInvoice] = await tx
        .insert(invoices)
        .values({
          invoiceNumber,
          customerId: resolvedCustomerId,
          customerName: resolvedName,
          customerMobile: resolvedMobile,
          gstType: input.gstType || 'CGST_SGST',
          subtotal: toMoneyStr(totals.taxableSubtotal),
          discountAmount: toMoneyStr(totals.discountAmount),
          cgstAmount: toMoneyStr(totals.cgstAmount),
          sgstAmount: toMoneyStr(totals.sgstAmount),
          igstAmount: toMoneyStr(totals.igstAmount),
          totalTax: toMoneyStr(totals.totalTax),
          totalAmount: toMoneyStr(totals.totalAmount),
          totalCost: toMoneyStr(totals.totalCost),
          paidAmount: toMoneyStr(paidAmount),
          balanceDue: toMoneyStr(balanceDue),
          paymentMethod: input.paymentMethod || 'Cash',
          createdByUid: input.createdByUid,
        })
        .returning();

      const insertedItems = await tx
        .insert(invoiceItems)
        .values(
          totals.items.map((item) => ({
            invoiceId: createdInvoice.id,
            productId: item.productId,
            productName: item.productName,
            barcode: item.barcode,
            quantity: item.quantity,
            unitPrice: toMoneyStr(item.unitPrice),
            purchasePrice: toMoneyStr(item.purchasePrice),
            gstRate: toMoneyStr(item.gstRate),
            taxableAmount: toMoneyStr(item.taxableAmount),
            taxAmount: toMoneyStr(item.taxAmount),
            lineTotal: toMoneyStr(item.lineTotal),
          }))
        )
        .returning();

      return { ...createdInvoice, items: insertedItems };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to create POS invoice:', err);
    throw new Error('Failed to generate invoice.', { cause: err });
  }
}

export async function listInvoices(limit = 50) {
  try {
    const rows = await db
      .select()
      .from(invoices)
      .orderBy(desc(invoices.createdAt))
      .limit(limit);
    return rows;
  } catch (err) {
    console.error('Failed to list invoices:', err);
    throw new Error('Failed to load invoices.', { cause: err });
  }
}

export async function getInvoiceById(id: number) {
  try {
    const [inv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!inv) throw new BusinessError('Invoice not found.', 404);

    const items = await db
      .select()
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, id));

    return { ...inv, items };
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to fetch invoice:', err);
    throw new Error('Failed to fetch invoice.', { cause: err });
  }
}

// ==========================================
// SUPPLIERS & PURCHASES
// ==========================================

export async function listSuppliers() {
  try {
    return await db.select().from(suppliers).orderBy(desc(suppliers.id));
  } catch (err) {
    console.error('Failed to list suppliers:', err);
    throw new Error('Failed to load suppliers.', { cause: err });
  }
}

export async function createSupplier(input: {
  name: string;
  contactPerson?: string;
  mobile: string;
  email?: string;
  gstin?: string;
  address?: string;
}) {
  try {
    const [created] = await db
      .insert(suppliers)
      .values({
        name: input.name.trim(),
        contactPerson: input.contactPerson?.trim() || '',
        mobile: input.mobile.trim(),
        email: input.email?.trim() || '',
        gstin: input.gstin?.trim() || '',
        address: input.address?.trim() || '',
      })
      .returning();
    return created;
  } catch (err) {
    console.error('Failed to create supplier:', err);
    throw new Error('Failed to save supplier.', { cause: err });
  }
}

export async function listPurchases() {
  try {
    const rows = await db
      .select()
      .from(purchases)
      .orderBy(desc(purchases.createdAt));

    const allItems = await db.select().from(purchaseItems);
    const itemsByPurchase = new Map<number, typeof allItems>();
    for (const item of allItems) {
      const list = itemsByPurchase.get(item.purchaseId) || [];
      list.push(item);
      itemsByPurchase.set(item.purchaseId, list);
    }

    return rows.map((p) => ({
      ...p,
      items: itemsByPurchase.get(p.id) || [],
    }));
  } catch (err) {
    console.error('Failed to list purchases:', err);
    throw new Error('Failed to load purchases.', { cause: err });
  }
}

export async function createPurchase(input: {
  supplierId: number;
  supplierInvoiceNo?: string;
  purchaseDate: string;
  paidAmount: number;
  notes?: string;
  items: Array<{
    productId: number;
    quantity: number;
    unitCost: number;
    batchNumber?: string;
    expiryDate?: string;
  }>;
}) {
  if (!input.items || input.items.length === 0) {
    throw new BusinessError('Add at least one product to the purchase.', 400);
  }

  try {
    return await db.transaction(async (tx) => {
      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, input.supplierId))
        .limit(1);
      if (!sup) throw new BusinessError('Supplier not found.', 404);

      let totalAmount = 0;
      const lineRecords = [];

      for (const item of input.items) {
        if (item.quantity <= 0 || item.unitCost < 0) {
          throw new BusinessError('Invalid purchase item quantity or cost.', 400);
        }

        const [prod] = await tx
          .select()
          .from(products)
          .where(eq(products.id, item.productId))
          .limit(1);
        if (!prod) {
          throw new BusinessError(`Product ID ${item.productId} not found.`, 404);
        }

        const lineTotal = item.quantity * item.unitCost;
        totalAmount += lineTotal;

        const updateFields: Record<string, unknown> = {
          quantity: sql`${products.quantity} + ${item.quantity}`,
          purchasePrice: toMoneyStr(item.unitCost),
          updatedAt: new Date(),
        };
        if (item.batchNumber?.trim()) {
          updateFields.batchNumber = item.batchNumber.trim();
        }
        if (item.expiryDate?.trim()) {
          updateFields.expiryDate = item.expiryDate.trim();
        }

        await tx
          .update(products)
          .set(updateFields)
          .where(eq(products.id, prod.id));

        lineRecords.push({
          productId: prod.id,
          productName: prod.name,
          quantity: item.quantity,
          unitCost: toMoneyStr(item.unitCost),
          batchNumber: item.batchNumber?.trim() || prod.batchNumber,
          expiryDate: item.expiryDate?.trim() || prod.expiryDate,
          lineTotal: toMoneyStr(lineTotal),
        });
      }

      const paidAmount = Math.max(0, Math.min(totalAmount, input.paidAmount || 0));
      const balance = Math.max(0, totalAmount - paidAmount);
      const paymentStatus =
        balance === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid';

      const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(purchases);
      const poNumber = `PO-${dateTag}-${String(count + 1).padStart(4, '0')}`;

      const [createdPurchase] = await tx
        .insert(purchases)
        .values({
          purchaseNumber: poNumber,
          supplierId: sup.id,
          supplierName: sup.name,
          supplierInvoiceNo: input.supplierInvoiceNo?.trim() || '',
          purchaseDate: input.purchaseDate || new Date().toISOString().slice(0, 10),
          totalAmount: toMoneyStr(totalAmount),
          paidAmount: toMoneyStr(paidAmount),
          paymentStatus,
          notes: input.notes?.trim() || '',
        })
        .returning();

      const insertedItems = await tx
        .insert(purchaseItems)
        .values(
          lineRecords.map((lr) => ({
            purchaseId: createdPurchase.id,
            ...lr,
          }))
        )
        .returning();

      await tx
        .update(suppliers)
        .set({
          totalPurchased: toMoneyStr(toNum(sup.totalPurchased) + totalAmount),
          totalPaid: toMoneyStr(toNum(sup.totalPaid) + paidAmount),
          balancePayable: toMoneyStr(toNum(sup.balancePayable) + balance),
        })
        .where(eq(suppliers.id, sup.id));

      return { ...createdPurchase, items: insertedItems };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to record purchase:', err);
    throw new Error('Failed to record purchase.', { cause: err });
  }
}

export async function recordSupplierPayment(input: {
  supplierId: number;
  amount: number;
  paymentMethod: string;
  notes?: string;
}) {
  if (input.amount <= 0) {
    throw new BusinessError('Payment amount must be positive.', 400);
  }
  try {
    return await db.transaction(async (tx) => {
      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, input.supplierId))
        .limit(1);
      if (!sup) throw new BusinessError('Supplier not found.', 404);

      const nextPaid = toNum(sup.totalPaid) + input.amount;
      const nextBalance = Math.max(0, toNum(sup.balancePayable) - input.amount);

      await tx
        .update(suppliers)
        .set({
          totalPaid: toMoneyStr(nextPaid),
          balancePayable: toMoneyStr(nextBalance),
        })
        .where(eq(suppliers.id, sup.id));

      const [payment] = await tx
        .insert(supplierPayments)
        .values({
          supplierId: sup.id,
          amount: toMoneyStr(input.amount),
          paymentMethod: input.paymentMethod || 'Bank Transfer',
          notes: input.notes?.trim() || '',
          paymentDate: new Date().toISOString().slice(0, 10),
        })
        .returning();

      return { payment, updatedBalance: toMoneyStr(nextBalance) };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to record supplier payment:', err);
    throw new Error('Failed to record supplier payment.', { cause: err });
  }
}

// ==========================================
// EXPENSES & PROFIT
// ==========================================

export async function listExpenses() {
  try {
    return await db
      .select()
      .from(expenses)
      .orderBy(desc(expenses.expenseDate), desc(expenses.id));
  } catch (err) {
    console.error('Failed to list expenses:', err);
    throw new Error('Failed to load expenses.', { cause: err });
  }
}

export async function createExpense(input: {
  title: string;
  category: string;
  amount: number;
  expenseDate: string;
  paymentMethod: string;
  notes?: string;
  createdByUid: string;
}) {
  if (input.amount <= 0) {
    throw new BusinessError('Expense amount must be greater than zero.', 400);
  }
  try {
    const [created] = await db
      .insert(expenses)
      .values({
        title: input.title.trim(),
        category: input.category.trim(),
        amount: toMoneyStr(input.amount),
        expenseDate: input.expenseDate || new Date().toISOString().slice(0, 10),
        paymentMethod: input.paymentMethod || 'Cash',
        notes: input.notes?.trim() || '',
        createdByUid: input.createdByUid,
      })
      .returning();
    return created;
  } catch (err) {
    console.error('Failed to create expense:', err);
    throw new Error('Failed to record expense.', { cause: err });
  }
}

export async function deleteExpense(id: number) {
  try {
    const [deleted] = await db
      .delete(expenses)
      .where(eq(expenses.id, id))
      .returning();
    if (!deleted) throw new BusinessError('Expense record not found.', 404);
    return deleted;
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to delete expense:', err);
    throw new Error('Failed to delete expense.', { cause: err });
  }
}

// ==========================================
// DASHBOARD & ANALYTICS
// ==========================================

export async function getDashboardData() {
  try {
    const allProducts = await db.select().from(products);
    const allInvoices = await db
      .select()
      .from(invoices)
      .orderBy(desc(invoices.createdAt));
    const allExpenses = await db.select().from(expenses);
    const [{ count: totalCustomers }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(customers);

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthPrefix = todayStr.slice(0, 7); // YYYY-MM

    let todaySales = 0;
    let monthlySales = 0;
    let monthlyTax = 0;
    let monthlyCost = 0;
    let allTimeSales = 0;
    let allTimeTax = 0;
    let allTimeCost = 0;

    // Last 14 days daily sales & profit series
    const dailyMap = new Map<
      string,
      { date: string; sales: number; profit: number; expenses: number }
    >();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, sales: 0, profit: 0, expenses: 0 });
    }

    for (const inv of allInvoices) {
      const amt = toNum(inv.totalAmount);
      const tax = toNum(inv.totalTax);
      const cost = toNum(inv.totalCost);
      const invDate = inv.createdAt.toISOString().slice(0, 10);

      allTimeSales += amt;
      allTimeTax += tax;
      allTimeCost += cost;

      if (invDate === todayStr) {
        todaySales += amt;
      }
      if (invDate.startsWith(monthPrefix)) {
        monthlySales += amt;
        monthlyTax += tax;
        monthlyCost += cost;
      }

      const bucket = dailyMap.get(invDate);
      if (bucket) {
        bucket.sales += amt;
        bucket.profit += amt - tax - cost;
      }
    }

    let monthlyExpenses = 0;
    let allTimeExpenses = 0;
    for (const exp of allExpenses) {
      const amt = toNum(exp.amount);
      allTimeExpenses += amt;
      if (exp.expenseDate.startsWith(monthPrefix)) {
        monthlyExpenses += amt;
      }
      const bucket = dailyMap.get(exp.expenseDate);
      if (bucket) {
        bucket.expenses += amt;
      }
    }

    const monthlyProfitSummary = calculateProfitSummary({
      grossSales: monthlySales,
      taxCollected: monthlyTax,
      costOfGoods: monthlyCost,
      operatingExpenses: monthlyExpenses,
    });

    const overallProfitSummary = calculateProfitSummary({
      grossSales: allTimeSales,
      taxCollected: allTimeTax,
      costOfGoods: allTimeCost,
      operatingExpenses: allTimeExpenses,
    });

    const lowStockProducts = [];
    const expiryAlertProducts = [];
    const categoryTotals = new Map<string, { category: string; stockValue: number; units: number }>();

    for (const p of allProducts) {
      const status = getStockAndExpiryStatus(
        p.quantity,
        p.lowStockThreshold,
        p.expiryDate
      );
      if (status.isLowStock || status.isOutOfStock) {
        lowStockProducts.push({ ...p, alerts: status });
      }
      if (status.isExpired || status.isNearExpiry) {
        expiryAlertProducts.push({ ...p, alerts: status });
      }

      const existingCat = categoryTotals.get(p.category) || {
        category: p.category,
        stockValue: 0,
        units: 0,
      };
      existingCat.stockValue += toNum(p.purchasePrice) * p.quantity;
      existingCat.units += p.quantity;
      categoryTotals.set(p.category, existingCat);
    }

    return {
      kpis: {
        todaySales: Math.round(todaySales * 100) / 100,
        monthlySales: Math.round(monthlySales * 100) / 100,
        totalProfit: monthlyProfitSummary.netProfit,
        grossProfit: monthlyProfitSummary.grossProfit,
        totalExpenses: Math.round(monthlyExpenses * 100) / 100,
        overallNetProfit: overallProfitSummary.netProfit,
        totalProducts: allProducts.length,
        lowStockCount: lowStockProducts.length,
        expiryAlertCount: expiryAlertProducts.length,
        totalCustomers,
      },
      chartSeries: Array.from(dailyMap.values()),
      categoryBreakdown: Array.from(categoryTotals.values()).sort(
        (a, b) => b.stockValue - a.stockValue
      ),
      recentTransactions: allInvoices.slice(0, 8),
      lowStockProducts,
      expiryAlertProducts,
    };
  } catch (err) {
    console.error('Failed to compute dashboard data:', err);
    throw new Error('Failed to load dashboard metrics.', { cause: err });
  }
}

// ==========================================
// REPORTS & BACKUP
// ==========================================

export async function generateReportData(
  reportType: string,
  fromDate?: string,
  toDate?: string
) {
  try {
    const start = fromDate ? new Date(`${fromDate}T00:00:00Z`) : null;
    const end = toDate ? new Date(`${toDate}T23:59:59Z`) : null;

    const invoiceFilter =
      start && end
        ? and(gte(invoices.createdAt, start), lte(invoices.createdAt, end))
        : undefined;

    const filteredInvoices = invoiceFilter
      ? await db
          .select()
          .from(invoices)
          .where(invoiceFilter)
          .orderBy(desc(invoices.createdAt))
      : await db.select().from(invoices).orderBy(desc(invoices.createdAt));

    const filteredExpenses =
      fromDate && toDate
        ? await db
            .select()
            .from(expenses)
            .where(
              and(gte(expenses.expenseDate, fromDate), lte(expenses.expenseDate, toDate))
            )
            .orderBy(desc(expenses.expenseDate))
        : await db.select().from(expenses).orderBy(desc(expenses.expenseDate));

    if (
      reportType === 'daily' ||
      reportType === 'weekly' ||
      reportType === 'monthly' ||
      reportType === 'yearly'
    ) {
      const grouped = new Map<
        string,
        {
          period: string;
          invoiceCount: number;
          taxableSales: number;
          gstCollected: number;
          grossSales: number;
          cogs: number;
          grossProfit: number;
        }
      >();

      for (const inv of filteredInvoices) {
        const d = inv.createdAt;
        let key = d.toISOString().slice(0, 10);
        if (reportType === 'weekly') {
          const day = d.getUTCDay();
          const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
          const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
          key = `Week of ${monday.toISOString().slice(0, 10)}`;
        } else if (reportType === 'monthly') {
          key = d.toISOString().slice(0, 7);
        } else if (reportType === 'yearly') {
          key = d.toISOString().slice(0, 4);
        }

        const entry = grouped.get(key) || {
          period: key,
          invoiceCount: 0,
          taxableSales: 0,
          gstCollected: 0,
          grossSales: 0,
          cogs: 0,
          grossProfit: 0,
        };

        const taxable = toNum(inv.subtotal);
        const gst = toNum(inv.totalTax);
        const total = toNum(inv.totalAmount);
        const cost = toNum(inv.totalCost);

        entry.invoiceCount += 1;
        entry.taxableSales += taxable;
        entry.gstCollected += gst;
        entry.grossSales += total;
        entry.cogs += cost;
        entry.grossProfit += taxable - cost;
        grouped.set(key, entry);
      }

      return {
        reportType,
        rows: Array.from(grouped.values()),
      };
    }

    if (reportType === 'products') {
      const items = await db
        .select({
          productId: invoiceItems.productId,
          productName: invoiceItems.productName,
          barcode: invoiceItems.barcode,
          quantity: invoiceItems.quantity,
          taxableAmount: invoiceItems.taxableAmount,
          taxAmount: invoiceItems.taxAmount,
          lineTotal: invoiceItems.lineTotal,
          purchasePrice: invoiceItems.purchasePrice,
          createdAt: invoices.createdAt,
        })
        .from(invoiceItems)
        .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id));

      const filtered = items.filter((it) => {
        if (start && it.createdAt < start) return false;
        if (end && it.createdAt > end) return false;
        return true;
      });

      const byProduct = new Map<
        number,
        {
          productId: number;
          productName: string;
          barcode: string;
          unitsSold: number;
          taxableRevenue: number;
          gstAmount: number;
          grossSales: number;
          costOfGoods: number;
          profit: number;
        }
      >();

      for (const it of filtered) {
        const cur = byProduct.get(it.productId) || {
          productId: it.productId,
          productName: it.productName,
          barcode: it.barcode,
          unitsSold: 0,
          taxableRevenue: 0,
          gstAmount: 0,
          grossSales: 0,
          costOfGoods: 0,
          profit: 0,
        };
        const taxable = toNum(it.taxableAmount);
        const cogs = toNum(it.purchasePrice) * it.quantity;
        cur.unitsSold += it.quantity;
        cur.taxableRevenue += taxable;
        cur.gstAmount += toNum(it.taxAmount);
        cur.grossSales += toNum(it.lineTotal);
        cur.costOfGoods += cogs;
        cur.profit += taxable - cogs;
        byProduct.set(it.productId, cur);
      }

      return {
        reportType,
        rows: Array.from(byProduct.values()).sort((a, b) => b.grossSales - a.grossSales),
      };
    }

    if (reportType === 'pnl') {
      const grossSales = filteredInvoices.reduce(
        (s, i) => s + toNum(i.totalAmount),
        0
      );
      const taxCollected = filteredInvoices.reduce(
        (s, i) => s + toNum(i.totalTax),
        0
      );
      const costOfGoods = filteredInvoices.reduce(
        (s, i) => s + toNum(i.totalCost),
        0
      );
      const operatingExpenses = filteredExpenses.reduce(
        (s, e) => s + toNum(e.amount),
        0
      );

      const summary = calculateProfitSummary({
        grossSales,
        taxCollected,
        costOfGoods,
        operatingExpenses,
      });

      const expByCategory = new Map<string, number>();
      for (const e of filteredExpenses) {
        expByCategory.set(
          e.category,
          (expByCategory.get(e.category) || 0) + toNum(e.amount)
        );
      }

      return {
        reportType,
        summary,
        rows: [
          { lineItem: 'Gross Sales (Incl. GST)', amount: summary.grossSales },
          { lineItem: 'Less: Output GST Collected', amount: -summary.taxCollected },
          { lineItem: 'Net Sales Revenue (Excl. GST)', amount: summary.netRevenue },
          { lineItem: 'Less: Cost of Goods Sold (COGS)', amount: -summary.costOfGoods },
          { lineItem: 'Gross Profit', amount: summary.grossProfit },
          ...Array.from(expByCategory.entries()).map(([cat, amt]) => ({
            lineItem: `Expense: ${cat}`,
            amount: -Math.round(amt * 100) / 100,
          })),
          { lineItem: 'Net Profit / (Loss)', amount: summary.netProfit },
        ],
      };
    }

    if (reportType === 'stock') {
      const allProducts = await listProducts();
      return {
        reportType,
        rows: allProducts.map((p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
          category: p.category,
          barcode: p.barcode,
          batchNumber: p.batchNumber,
          expiryDate: p.expiryDate,
          quantity: p.quantity,
          purchasePrice: toNum(p.purchasePrice),
          sellingPrice: toNum(p.sellingPrice),
          stockValue: Math.round(toNum(p.purchasePrice) * p.quantity * 100) / 100,
          status: p.alerts.isExpired
            ? 'Expired'
            : p.alerts.isOutOfStock
              ? 'Out of Stock'
              : p.alerts.isLowStock
                ? 'Low Stock'
                : p.alerts.isNearExpiry
                  ? 'Near Expiry'
                  : 'Healthy',
        })),
      };
    }

    if (reportType === 'gst') {
      return {
        reportType,
        rows: filteredInvoices.map((inv) => ({
          invoiceNumber: inv.invoiceNumber,
          date: inv.createdAt.toISOString().slice(0, 10),
          customerName: inv.customerName,
          gstType: inv.gstType,
          taxableValue: toNum(inv.subtotal),
          cgst: toNum(inv.cgstAmount),
          sgst: toNum(inv.sgstAmount),
          igst: toNum(inv.igstAmount),
          totalGst: toNum(inv.totalTax),
          invoiceTotal: toNum(inv.totalAmount),
        })),
      };
    }

    // expenses report
    return {
      reportType: 'expenses',
      rows: filteredExpenses.map((e) => ({
        id: e.id,
        date: e.expenseDate,
        title: e.title,
        category: e.category,
        paymentMethod: e.paymentMethod,
        amount: toNum(e.amount),
        notes: e.notes,
      })),
    };
  } catch (err) {
    console.error('Failed to generate report:', err);
    throw new Error('Failed to generate report.', { cause: err });
  }
}

export async function exportFullBackup() {
  try {
    const [
      allUsers,
      allProducts,
      allCustomers,
      allCustomerPayments,
      allInvoices,
      allInvoiceItems,
      allSuppliers,
      allPurchases,
      allPurchaseItems,
      allSupplierPayments,
      allExpenses,
    ] = await Promise.all([
      db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          username: users.username,
          name: users.name,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users),
      db.select().from(products),
      db.select().from(customers),
      db.select().from(customerPayments),
      db.select().from(invoices),
      db.select().from(invoiceItems),
      db.select().from(suppliers),
      db.select().from(purchases),
      db.select().from(purchaseItems),
      db.select().from(supplierPayments),
      db.select().from(expenses),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      store: 'PowerGain Supplements Store - Bonda Gaon, Opposite Assam Roofing Limited, Narangi, Guwahati - 781026',
      tables: {
        users: allUsers,
        products: allProducts,
        customers: allCustomers,
        customerPayments: allCustomerPayments,
        invoices: allInvoices,
        invoiceItems: allInvoiceItems,
        suppliers: allSuppliers,
        purchases: allPurchases,
        purchaseItems: allPurchaseItems,
        supplierPayments: allSupplierPayments,
        expenses: allExpenses,
      },
    };
  } catch (err) {
    console.error('Failed to export database backup:', err);
    throw new Error('Failed to create database backup.', { cause: err });
  }
}

function parseSafeDate(value: string | Date | undefined): Date | undefined {
  if (!value) return undefined;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export async function restoreFullBackup(payload: unknown): Promise<BackupRestoreResult> {
  const validated = parseAndValidateBackup(payload);
  if (!validated.ok) {
    throw new BusinessError(validated.error, 400);
  }

  const { tables } = validated.data;

  try {
    return await db.transaction(async (tx) => {
      const summary: BackupRestoreResult = {
        productsRestored: 0,
        customersRestored: 0,
        suppliersRestored: 0,
        purchasesRestored: 0,
        invoicesRestored: 0,
        paymentsRestored: 0,
        expensesRestored: 0,
        skippedDuplicates: 0,
      };

      const productMap = new Map<number, number>();
      const customerMap = new Map<number, number>();
      const supplierMap = new Map<number, number>();
      const purchaseMap = new Map<number, number>();
      const invoiceMap = new Map<number, number>();
      const newlyRestoredPurchaseOldIds = new Set<number>();
      const newlyRestoredInvoiceOldIds = new Set<number>();

      const [
        existingProducts,
        existingCustomers,
        existingSuppliers,
        existingPurchases,
        existingInvoices,
        existingCustPayments,
        existingSuppPayments,
        existingExpenses,
      ] = await Promise.all([
        tx.select({ id: products.id, barcode: products.barcode }).from(products),
        tx.select({ id: customers.id, mobile: customers.mobile }).from(customers),
        tx
          .select({ id: suppliers.id, name: suppliers.name, mobile: suppliers.mobile })
          .from(suppliers),
        tx
          .select({ id: purchases.id, purchaseNumber: purchases.purchaseNumber })
          .from(purchases),
        tx
          .select({ id: invoices.id, invoiceNumber: invoices.invoiceNumber })
          .from(invoices),
        tx.select().from(customerPayments),
        tx.select().from(supplierPayments),
        tx.select().from(expenses),
      ]);

      const barcodeToId = new Map(existingProducts.map((p) => [p.barcode.trim(), p.id]));
      const mobileToId = new Map(existingCustomers.map((c) => [c.mobile.trim(), c.id]));
      const supplierKeyToId = new Map(
        existingSuppliers.map((s) => [
          `${s.name.trim().toLowerCase()}::${s.mobile.trim()}`,
          s.id,
        ])
      );
      const purchaseNoToId = new Map(
        existingPurchases.map((po) => [po.purchaseNumber.trim(), po.id])
      );
      const invoiceNoToId = new Map(
        existingInvoices.map((inv) => [inv.invoiceNumber.trim(), inv.id])
      );

      const custPaymentKeys = new Set(
        existingCustPayments.map(
          (cp) =>
            `${cp.customerId}::${cp.paymentDate}::${toMoneyStr(toNum(cp.amount))}::${cp.paymentMethod}::${cp.notes}`
        )
      );
      const suppPaymentKeys = new Set(
        existingSuppPayments.map(
          (sp) =>
            `${sp.supplierId}::${sp.paymentDate}::${toMoneyStr(toNum(sp.amount))}::${sp.paymentMethod}::${sp.notes}`
        )
      );
      const expenseKeys = new Set(
        existingExpenses.map(
          (ex) =>
            `${ex.title.trim()}::${ex.category.trim()}::${toMoneyStr(toNum(ex.amount))}::${ex.expenseDate}::${ex.paymentMethod}`
        )
      );

      // 1. Products
      for (const p of tables.products) {
        const barcode = String(p.barcode || '').trim();
        if (!barcode || !p.name) continue;
        const existingId = barcodeToId.get(barcode);
        if (existingId) {
          if (typeof p.id === 'number') productMap.set(p.id, existingId);
          summary.skippedDuplicates++;
          continue;
        }
        const [inserted] = await tx
          .insert(products)
          .values({
            name: String(p.name).trim(),
            brand: String(p.brand || 'Generic').trim(),
            category: String(p.category || 'Other Supplements').trim(),
            imageUrl: String(p.imageUrl || ''),
            purchasePrice: toMoneyStr(toNum(p.purchasePrice)),
            sellingPrice: toMoneyStr(toNum(p.sellingPrice)),
            mrp: toMoneyStr(toNum(p.mrp)),
            quantity: Math.max(0, Math.round(Number(p.quantity) || 0)),
            lowStockThreshold: Math.max(0, Math.round(Number(p.lowStockThreshold ?? 5) || 5)),
            barcode,
            expiryDate: String(p.expiryDate || ''),
            batchNumber: String(p.batchNumber || ''),
            gstRate: toMoneyStr(toNum(p.gstRate ?? 18)),
            createdAt: parseSafeDate(p.createdAt),
            updatedAt: parseSafeDate(p.updatedAt),
          })
          .returning({ id: products.id });

        barcodeToId.set(barcode, inserted.id);
        if (typeof p.id === 'number') productMap.set(p.id, inserted.id);
        summary.productsRestored++;
      }

      // 2. Customers
      for (const c of tables.customers) {
        const mobile = String(c.mobile || '').trim();
        if (!mobile || !c.name) continue;
        const existingId = mobileToId.get(mobile);
        if (existingId) {
          if (typeof c.id === 'number') customerMap.set(c.id, existingId);
          summary.skippedDuplicates++;
          continue;
        }
        const [inserted] = await tx
          .insert(customers)
          .values({
            name: String(c.name).trim(),
            mobile,
            address: String(c.address || ''),
            totalPurchases: toMoneyStr(toNum(c.totalPurchases)),
            outstandingBalance: toMoneyStr(toNum(c.outstandingBalance)),
            createdAt: parseSafeDate(c.createdAt),
          })
          .returning({ id: customers.id });

        mobileToId.set(mobile, inserted.id);
        if (typeof c.id === 'number') customerMap.set(c.id, inserted.id);
        summary.customersRestored++;
      }

      // 3. Suppliers
      for (const s of tables.suppliers) {
        const name = String(s.name || '').trim();
        const mobile = String(s.mobile || '').trim();
        if (!name || !mobile) continue;
        const key = `${name.toLowerCase()}::${mobile}`;
        const existingId = supplierKeyToId.get(key);
        if (existingId) {
          if (typeof s.id === 'number') supplierMap.set(s.id, existingId);
          summary.skippedDuplicates++;
          continue;
        }
        const [inserted] = await tx
          .insert(suppliers)
          .values({
            name,
            contactPerson: String(s.contactPerson || ''),
            mobile,
            email: String(s.email || ''),
            gstin: String(s.gstin || ''),
            address: String(s.address || ''),
            totalPurchased: toMoneyStr(toNum(s.totalPurchased)),
            totalPaid: toMoneyStr(toNum(s.totalPaid)),
            balancePayable: toMoneyStr(toNum(s.balancePayable)),
            createdAt: parseSafeDate(s.createdAt),
          })
          .returning({ id: suppliers.id });

        supplierKeyToId.set(key, inserted.id);
        if (typeof s.id === 'number') supplierMap.set(s.id, inserted.id);
        summary.suppliersRestored++;
      }

      // 4. Purchases & Purchase Items
      for (const po of tables.purchases) {
        const purchaseNumber = String(po.purchaseNumber || '').trim();
        if (!purchaseNumber) continue;
        const existingId = purchaseNoToId.get(purchaseNumber);
        if (existingId) {
          if (typeof po.id === 'number') purchaseMap.set(po.id, existingId);
          summary.skippedDuplicates++;
          continue;
        }
        const mappedSupplierId = supplierMap.get(po.supplierId);
        if (!mappedSupplierId) continue;

        const [inserted] = await tx
          .insert(purchases)
          .values({
            purchaseNumber,
            supplierId: mappedSupplierId,
            supplierName: String(po.supplierName || ''),
            supplierInvoiceNo: String(po.supplierInvoiceNo || ''),
            purchaseDate: String(po.purchaseDate || new Date().toISOString().slice(0, 10)),
            totalAmount: toMoneyStr(toNum(po.totalAmount)),
            paidAmount: toMoneyStr(toNum(po.paidAmount)),
            paymentStatus: String(po.paymentStatus || 'Paid'),
            notes: String(po.notes || ''),
            createdAt: parseSafeDate(po.createdAt),
          })
          .returning({ id: purchases.id });

        purchaseNoToId.set(purchaseNumber, inserted.id);
        if (typeof po.id === 'number') {
          purchaseMap.set(po.id, inserted.id);
          newlyRestoredPurchaseOldIds.add(po.id);
        }
        summary.purchasesRestored++;
      }

      for (const pi of tables.purchaseItems) {
        if (!newlyRestoredPurchaseOldIds.has(pi.purchaseId)) continue;
        const mappedPurchaseId = purchaseMap.get(pi.purchaseId);
        const mappedProductId = productMap.get(pi.productId);
        if (!mappedPurchaseId || !mappedProductId) continue;

        await tx.insert(purchaseItems).values({
          purchaseId: mappedPurchaseId,
          productId: mappedProductId,
          productName: String(pi.productName || ''),
          quantity: Math.max(1, Math.round(Number(pi.quantity) || 1)),
          unitCost: toMoneyStr(toNum(pi.unitCost)),
          batchNumber: String(pi.batchNumber || ''),
          expiryDate: String(pi.expiryDate || ''),
          lineTotal: toMoneyStr(toNum(pi.lineTotal)),
        });
      }

      // 5. Supplier Payments
      for (const sp of tables.supplierPayments) {
        const mappedSupplierId = supplierMap.get(sp.supplierId);
        if (!mappedSupplierId) continue;
        const mappedPurchaseId =
          typeof sp.purchaseId === 'number'
            ? (purchaseMap.get(sp.purchaseId) ?? null)
            : null;
        const method = String(sp.paymentMethod || 'Bank Transfer');
        const notes = String(sp.notes || '');
        const amountStr = toMoneyStr(toNum(sp.amount));
        const paymentDate = String(sp.paymentDate || new Date().toISOString().slice(0, 10));
        const key = `${mappedSupplierId}::${paymentDate}::${amountStr}::${method}::${notes}`;
        if (suppPaymentKeys.has(key)) {
          summary.skippedDuplicates++;
          continue;
        }
        await tx.insert(supplierPayments).values({
          supplierId: mappedSupplierId,
          purchaseId: mappedPurchaseId,
          amount: amountStr,
          paymentMethod: method,
          notes,
          paymentDate,
          createdAt: parseSafeDate(sp.createdAt),
        });
        suppPaymentKeys.add(key);
        summary.paymentsRestored++;
      }

      // 6. Invoices & Invoice Items
      for (const inv of tables.invoices) {
        const invoiceNumber = String(inv.invoiceNumber || '').trim();
        if (!invoiceNumber) continue;
        const existingId = invoiceNoToId.get(invoiceNumber);
        if (existingId) {
          if (typeof inv.id === 'number') invoiceMap.set(inv.id, existingId);
          summary.skippedDuplicates++;
          continue;
        }
        const mappedCustomerId =
          typeof inv.customerId === 'number'
            ? (customerMap.get(inv.customerId) ?? null)
            : null;

        const [inserted] = await tx
          .insert(invoices)
          .values({
            invoiceNumber,
            customerId: mappedCustomerId,
            customerName: String(inv.customerName || 'Walk-in Customer'),
            customerMobile: String(inv.customerMobile || ''),
            gstType: String(inv.gstType || 'CGST_SGST'),
            subtotal: toMoneyStr(toNum(inv.subtotal)),
            discountAmount: toMoneyStr(toNum(inv.discountAmount)),
            cgstAmount: toMoneyStr(toNum(inv.cgstAmount)),
            sgstAmount: toMoneyStr(toNum(inv.sgstAmount)),
            igstAmount: toMoneyStr(toNum(inv.igstAmount)),
            totalTax: toMoneyStr(toNum(inv.totalTax)),
            totalAmount: toMoneyStr(toNum(inv.totalAmount)),
            totalCost: toMoneyStr(toNum(inv.totalCost)),
            paidAmount: toMoneyStr(toNum(inv.paidAmount)),
            balanceDue: toMoneyStr(toNum(inv.balanceDue)),
            paymentMethod: String(inv.paymentMethod || 'Cash'),
            createdByUid: String(inv.createdByUid || ''),
            createdAt: parseSafeDate(inv.createdAt),
          })
          .returning({ id: invoices.id });

        invoiceNoToId.set(invoiceNumber, inserted.id);
        if (typeof inv.id === 'number') {
          invoiceMap.set(inv.id, inserted.id);
          newlyRestoredInvoiceOldIds.add(inv.id);
        }
        summary.invoicesRestored++;
      }

      for (const ii of tables.invoiceItems) {
        if (!newlyRestoredInvoiceOldIds.has(ii.invoiceId)) continue;
        const mappedInvoiceId = invoiceMap.get(ii.invoiceId);
        const mappedProductId = productMap.get(ii.productId);
        if (!mappedInvoiceId || !mappedProductId) continue;

        await tx.insert(invoiceItems).values({
          invoiceId: mappedInvoiceId,
          productId: mappedProductId,
          productName: String(ii.productName || ''),
          barcode: String(ii.barcode || ''),
          quantity: Math.max(1, Math.round(Number(ii.quantity) || 1)),
          unitPrice: toMoneyStr(toNum(ii.unitPrice)),
          purchasePrice: toMoneyStr(toNum(ii.purchasePrice)),
          gstRate: toMoneyStr(toNum(ii.gstRate)),
          taxableAmount: toMoneyStr(toNum(ii.taxableAmount)),
          taxAmount: toMoneyStr(toNum(ii.taxAmount)),
          lineTotal: toMoneyStr(toNum(ii.lineTotal)),
        });
      }

      // 7. Customer Payments
      for (const cp of tables.customerPayments) {
        const mappedCustomerId = customerMap.get(cp.customerId);
        if (!mappedCustomerId) continue;
        const method = String(cp.paymentMethod || 'Cash');
        const notes = String(cp.notes || '');
        const amountStr = toMoneyStr(toNum(cp.amount));
        const paymentDate = String(cp.paymentDate || new Date().toISOString().slice(0, 10));
        const key = `${mappedCustomerId}::${paymentDate}::${amountStr}::${method}::${notes}`;
        if (custPaymentKeys.has(key)) {
          summary.skippedDuplicates++;
          continue;
        }
        await tx.insert(customerPayments).values({
          customerId: mappedCustomerId,
          amount: amountStr,
          paymentMethod: method,
          notes,
          paymentDate,
          createdAt: parseSafeDate(cp.createdAt),
        });
        custPaymentKeys.add(key);
        summary.paymentsRestored++;
      }

      // 8. Expenses
      for (const ex of tables.expenses) {
        const title = String(ex.title || '').trim();
        const category = String(ex.category || 'Other').trim();
        if (!title) continue;
        const amountStr = toMoneyStr(toNum(ex.amount));
        const expenseDate = String(ex.expenseDate || new Date().toISOString().slice(0, 10));
        const method = String(ex.paymentMethod || 'Cash');
        const key = `${title}::${category}::${amountStr}::${expenseDate}::${method}`;
        if (expenseKeys.has(key)) {
          summary.skippedDuplicates++;
          continue;
        }
        await tx.insert(expenses).values({
          title,
          category,
          amount: amountStr,
          expenseDate,
          paymentMethod: method,
          notes: String(ex.notes || ''),
          createdByUid: String(ex.createdByUid || ''),
          createdAt: parseSafeDate(ex.createdAt),
        });
        expenseKeys.add(key);
        summary.expensesRestored++;
      }

      return summary;
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to restore database backup:', err);
    throw new Error('Failed to restore database backup.', { cause: err });
  }
}

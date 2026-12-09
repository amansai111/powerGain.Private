import { and, desc, eq, gte, ilike, lte, ne, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  capitalEntries,
  customerPayments,
  customers,
  expenses,
  invoiceItems,
  invoices,
  partnerTransfers,
  products,
  purchaseItems,
  purchases,
  storeCounters,
  supplierPayments,
  suppliers,
  users,
} from './schema.ts';
import {
  calculateAvailableBalance,
  calculateCartTotals,
  calculatePartnerSummary,
  calculateProfitSummary,
  formatInvoiceNumber,
  formatRateTag,
  getRateBatchProductName,
  getStockAndExpiryStatus,
  stripRateBatchSuffix,
  type GstType,
} from '../utils/billingMath.ts';
import type { ItemTag, PurchaseEntryType } from '../types/store.ts';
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

    const [rows, purchaseAggs, soldAggs] = await Promise.all([
      conditions.length > 0
        ? db
            .select()
            .from(products)
            .where(and(...conditions))
            .orderBy(desc(products.id))
        : db.select().from(products).orderBy(desc(products.id)),
      db
        .select({
          productId: purchaseItems.productId,
          qty: sql<number>`COALESCE(SUM(${purchaseItems.quantity}), 0)::int`,
        })
        .from(purchaseItems)
        .groupBy(purchaseItems.productId),
      db
        .select({
          productId: invoiceItems.productId,
          qty: sql<number>`COALESCE(SUM(CASE WHEN ${invoiceItems.itemTag} = 'return' THEN -${invoiceItems.quantity} ELSE ${invoiceItems.quantity} END), 0)::int`,
        })
        .from(invoiceItems)
        .groupBy(invoiceItems.productId),
    ]);

    const purchasedMap = new Map<number, number>();
    for (const r of purchaseAggs) {
      if (r.productId !== null) purchasedMap.set(r.productId, Number(r.qty) || 0);
    }
    const soldMap = new Map<number, number>();
    for (const r of soldAggs) {
      if (r.productId !== null) soldMap.set(r.productId, Math.max(0, Number(r.qty) || 0));
    }

    return rows.map((p) => {
      const totalPurchasedQty = purchasedMap.get(p.id) || 0;
      const totalSoldQty = soldMap.get(p.id) || 0;
      const stockValue = Math.round(toNum(p.purchasePrice) * p.quantity * 100) / 100;
      return {
        ...p,
        totalPurchasedQty,
        totalSoldQty,
        stockValue,
        alerts: getStockAndExpiryStatus(p.quantity, p.lowStockThreshold, p.expiryDate),
      };
    });
  } catch (err) {
    console.error('Failed to list products:', err);
    throw new Error('Failed to load products.', { cause: err });
  }
}

export async function createProduct(input: {
  name: string;
  brand?: string;
  category?: string;
  imageUrl?: string;
  purchasePrice?: number;
  sellingPrice?: number;
  mrp?: number;
  quantity?: number;
  lowStockThreshold?: number;
  barcode?: string;
  expiryDate?: string;
  batchNumber?: string;
  gstRate?: number;
}) {
  try {
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new BusinessError('Product name is required.', 400);
    }
    const cleanSelling = Number.isFinite(Number(input.sellingPrice))
      ? Math.max(0, Number(input.sellingPrice))
      : 0;
    const cleanPurchase = Number.isFinite(Number(input.purchasePrice))
      ? Math.max(0, Number(input.purchasePrice))
      : 0;
    const cleanMrp =
      input.mrp !== undefined && Number.isFinite(Number(input.mrp))
        ? Math.max(0, Number(input.mrp))
        : cleanSelling;
    const cleanQty = Number.isFinite(Number(input.quantity))
      ? Math.max(0, Math.floor(Number(input.quantity)))
      : 0;
    const cleanThreshold = Number.isFinite(Number(input.lowStockThreshold))
      ? Math.max(1, Math.floor(Number(input.lowStockThreshold)))
      : 5;
    const cleanGst = Number.isFinite(Number(input.gstRate))
      ? Math.max(0, Number(input.gstRate))
      : 0;
    const cleanBarcode = input.barcode?.trim() || '';

    if (cleanBarcode) {
      const existingBarcode = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.barcode, cleanBarcode))
        .limit(1);
      if (existingBarcode.length > 0) {
        throw new BusinessError('A product with this barcode already exists.', 409);
      }
    }

    const [created] = await db
      .insert(products)
      .values({
        name: cleanName,
        brand: (input.brand ?? '').trim(),
        category: (input.category ?? '').trim() || 'Other Supplements',
        imageUrl: '',
        purchasePrice: toMoneyStr(cleanPurchase),
        sellingPrice: toMoneyStr(cleanSelling),
        mrp: toMoneyStr(cleanMrp),
        quantity: cleanQty,
        lowStockThreshold: cleanThreshold,
        barcode: cleanBarcode,
        expiryDate: (input.expiryDate ?? '').trim(),
        batchNumber: (input.batchNumber ?? '').trim(),
        gstRate: toMoneyStr(cleanGst),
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
    if (err instanceof BusinessError) throw err;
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
    if (input.barcode !== undefined) {
      const cleanBarcode = input.barcode.trim();
      if (cleanBarcode) {
        const dup = await db
          .select({ id: products.id })
          .from(products)
          .where(and(eq(products.barcode, cleanBarcode), ne(products.id, id)))
          .limit(1);
        if (dup.length > 0) {
          throw new BusinessError('Another product already uses this barcode.', 409);
        }
      }
      updateData.barcode = cleanBarcode;
    }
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
  customerType?: string;
}) {
  try {
    const cleanType = input.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail';
    const [created] = await db
      .insert(customers)
      .values({
        name: input.name.trim(),
        mobile: input.mobile.trim(),
        address: input.address?.trim() || '',
        customerType: cleanType,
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
  input: {
    name?: string;
    mobile?: string;
    address?: string;
    customerType?: string;
    outstandingBalance?: number;
  }
) {
  try {
    const updateData: Record<string, string> = {};
    if (input.name !== undefined) updateData.name = input.name.trim();
    if (input.mobile !== undefined) updateData.mobile = input.mobile.trim();
    if (input.address !== undefined) updateData.address = input.address.trim();
    if (input.customerType !== undefined) {
      updateData.customerType =
        input.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail';
    }
    if (
      input.outstandingBalance !== undefined &&
      Number.isFinite(Number(input.outstandingBalance))
    ) {
      updateData.outstandingBalance = toMoneyStr(
        Math.max(0, Number(input.outstandingBalance))
      );
    }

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

export async function deleteCustomer(id: number) {
  try {
    const [deleted] = await db
      .delete(customers)
      .where(eq(customers.id, id))
      .returning();
    if (!deleted) {
      throw new BusinessError('Customer not found.', 404);
    }
    return deleted;
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to delete customer:', err);
    throw new Error('Failed to delete customer.', { cause: err });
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
      .orderBy(desc(invoices.createdAt), desc(invoices.id));

    const payments = await db
      .select()
      .from(customerPayments)
      .where(eq(customerPayments.customerId, customerId))
      .orderBy(desc(customerPayments.createdAt), desc(customerPayments.id));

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
  customerAddress?: string;
  customerType?: string;
  gstType: GstType;
  nonGst?: boolean;
  discountInput: number;
  discountMode: 'percent' | 'flat';
  applyRoundOff?: boolean;
  paymentMethod: string;
  paidAmount?: number;
  splitCashAmount?: number;
  splitUpiAmount?: number;
  invoiceDate?: string;
  items: Array<{
    productId: number;
    quantity: number;
    unitPrice?: number;
    itemTag?: ItemTag;
  }>;
  createdByUid: string;
  actorName?: string;
}) {
  if (!input.items || input.items.length === 0) {
    throw new BusinessError('Add at least one product to the invoice.', 400);
  }

  const allowedTags = new Set<ItemTag>(['normal', 'foc', 'return', 'damage']);

  try {
    return await db.transaction(async (tx) => {
      const cartInputs = [];

      for (const reqItem of input.items) {
        if (reqItem.quantity <= 0) {
          throw new BusinessError('Item quantity must be at least 1.', 400);
        }
        if (
          reqItem.unitPrice !== undefined &&
          (!Number.isFinite(reqItem.unitPrice) || reqItem.unitPrice < 0)
        ) {
          throw new BusinessError('Selling price cannot be negative.', 400);
        }

        const itemTag: ItemTag =
          reqItem.itemTag && allowedTags.has(reqItem.itemTag) ? reqItem.itemTag : 'normal';

        let prod;
        if (itemTag === 'return') {
          // Return adds returned stock back to shelf
          const returnedProducts = await tx
            .update(products)
            .set({
              quantity: sql`${products.quantity} + ${reqItem.quantity}`,
              updatedAt: new Date(),
            })
            .where(eq(products.id, reqItem.productId))
            .returning();
          if (returnedProducts.length === 0) {
            throw new BusinessError(`Product ID ${reqItem.productId} not found.`, 404);
          }
          prod = returnedProducts[0];
        } else {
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
          prod = updatedProducts[0];
        }

        const effectiveUnitPrice =
          itemTag === 'foc' || itemTag === 'damage'
            ? 0
            : reqItem.unitPrice !== undefined && Number.isFinite(reqItem.unitPrice)
              ? reqItem.unitPrice
              : toNum(prod.sellingPrice);

        cartInputs.push({
          productId: prod.id,
          productName: prod.name,
          barcode: prod.barcode,
          quantity: reqItem.quantity,
          unitPrice: effectiveUnitPrice,
          purchasePrice: toNum(prod.purchasePrice),
          gstRate: input.nonGst ? 0 : toNum(prod.gstRate),
          itemTag,
        });
      }

      const totals = calculateCartTotals(
        cartInputs,
        input.discountInput || 0,
        input.discountMode || 'percent',
        input.gstType || 'CGST_SGST',
        Boolean(input.applyRoundOff)
      );

      let splitCash = 0;
      let splitUpi = 0;
      let paidAmount = 0;

      if (totals.totalAmount <= 0) {
        paidAmount = 0;
      } else if (input.paymentMethod === 'Split') {
        splitCash = Math.max(0, Number(input.splitCashAmount ?? 0));
        splitUpi = Math.max(0, Number(input.splitUpiAmount ?? 0));
        paidAmount = Math.min(
          totals.totalAmount,
          Math.round((splitCash + splitUpi) * 100) / 100
        );
      } else if (input.paymentMethod === 'Credit') {
        paidAmount = Math.max(0, Math.min(totals.totalAmount, input.paidAmount ?? 0));
      } else if (input.paymentMethod === 'FOC' || input.paymentMethod === 'Damage') {
        paidAmount = 0;
      } else {
        paidAmount =
          input.paidAmount !== undefined
            ? Math.max(0, Math.min(totals.totalAmount, input.paidAmount))
            : totals.totalAmount;
      }

      const balanceDue = Math.max(
        0,
        Math.round((totals.totalAmount - paidAmount) * 100) / 100
      );

      await tx.execute(sql`SELECT pg_advisory_xact_lock(900001)`);

      const [{ maxSeq }] = await tx
        .select({
          maxSeq: sql<number>`COALESCE(MAX(CASE WHEN ${invoices.invoiceNumber} ~ '^(PG-[0-9]{8}-)?[0-9]+$' THEN (SUBSTRING(${invoices.invoiceNumber} FROM '([0-9]+)$'))::bigint ELSE 0 END), 0)::int`,
        })
        .from(invoices);

      const [counterRow] = await tx
        .select()
        .from(storeCounters)
        .where(eq(storeCounters.key, 'invoice_seq'))
        .limit(1);

      let billCreatedAt = new Date();
      const trimmedDate = input.invoiceDate?.trim();
      if (trimmedDate && /^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
        const todayIso = new Date().toISOString().slice(0, 10);
        if (trimmedDate !== todayIso) {
          const parsedDt = new Date(`${trimmedDate}T14:00:00Z`);
          if (!Number.isNaN(parsedDt.getTime())) {
            billCreatedAt = parsedDt;
          }
        }
      }

      const currentCounter = counterRow ? Number(counterRow.value) || 0 : 0;
      let nextSeq = Math.max(currentCounter, Number(maxSeq) || 0) + 1;
      let invoiceNumber = formatInvoiceNumber(nextSeq, billCreatedAt);

      while (true) {
        const [clash] = await tx
          .select({ id: invoices.id })
          .from(invoices)
          .where(eq(invoices.invoiceNumber, invoiceNumber))
          .limit(1);
        if (!clash) break;
        nextSeq += 1;
        invoiceNumber = formatInvoiceNumber(nextSeq, billCreatedAt);
      }

      await tx
        .insert(storeCounters)
        .values({ key: 'invoice_seq', value: nextSeq })
        .onConflictDoUpdate({
          target: storeCounters.key,
          set: { value: nextSeq },
        });

      let resolvedCustomerId = input.customerId || null;
      let resolvedName = input.customerName.trim() || 'Walk-in Customer';
      let resolvedMobile = input.customerMobile?.trim() || '';
      const resolvedAddress = input.customerAddress?.trim() || '';
      let resolvedCustomerType =
        input.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail';

      if (resolvedCustomerId) {
        const [cust] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, resolvedCustomerId))
          .limit(1);
        if (cust) {
          resolvedName = cust.name;
          resolvedMobile = cust.mobile;
          resolvedCustomerType =
            input.customerType === 'Gym Trainer' || cust.customerType === 'Gym Trainer'
              ? 'Gym Trainer'
              : 'Retail';
          await tx
            .update(customers)
            .set({
              totalPurchases: toMoneyStr(
                Math.max(0, toNum(cust.totalPurchases) + totals.totalAmount)
              ),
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
          customerAddress: resolvedAddress,
          customerType: resolvedCustomerType,
          gstType: input.gstType || 'CGST_SGST',
          subtotal: toMoneyStr(totals.taxableSubtotal),
          discountAmount: toMoneyStr(totals.discountAmount),
          cgstAmount: toMoneyStr(totals.cgstAmount),
          sgstAmount: toMoneyStr(totals.sgstAmount),
          igstAmount: toMoneyStr(totals.igstAmount),
          totalTax: toMoneyStr(totals.totalTax),
          roundOffAmount: toMoneyStr(totals.roundOffAmount),
          totalAmount: toMoneyStr(totals.totalAmount),
          totalCost: toMoneyStr(totals.totalCost),
          paidAmount: toMoneyStr(paidAmount),
          splitCashAmount: toMoneyStr(splitCash),
          splitUpiAmount: toMoneyStr(splitUpi),
          balanceDue: toMoneyStr(balanceDue),
          paymentMethod: input.paymentMethod || 'Cash',
          createdByUid: input.createdByUid,
          actorName: input.actorName?.trim() || 'Aman Sai',
          createdAt: billCreatedAt,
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
            itemTag: item.itemTag || 'normal',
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
      .orderBy(desc(invoices.createdAt), desc(invoices.id))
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

export async function deleteInvoice(id: number) {
  try {
    return await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, id))
        .limit(1);
      if (!inv) {
        throw new BusinessError('Invoice not found.', 404);
      }

      const items = await tx
        .select()
        .from(invoiceItems)
        .where(eq(invoiceItems.invoiceId, id));

      // Restore product inventory quantities for items still present in catalog
      for (const item of items) {
        if (item.productId !== null) {
          if (item.itemTag === 'return') {
            await tx
              .update(products)
              .set({
                quantity: sql`GREATEST(0, ${products.quantity} - ${item.quantity})`,
                updatedAt: new Date(),
              })
              .where(eq(products.id, item.productId));
          } else {
            await tx
              .update(products)
              .set({
                quantity: sql`${products.quantity} + ${item.quantity}`,
                updatedAt: new Date(),
              })
              .where(eq(products.id, item.productId));
          }
        }
      }

      // Reverse customer purchase total & outstanding due if linked
      if (inv.customerId !== null) {
        const [cust] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, inv.customerId))
          .limit(1);
        if (cust) {
          const nextPurchases = Math.max(
            0,
            toNum(cust.totalPurchases) - toNum(inv.totalAmount)
          );
          const nextDue = Math.max(
            0,
            toNum(cust.outstandingBalance) - toNum(inv.balanceDue)
          );
          await tx
            .update(customers)
            .set({
              totalPurchases: toMoneyStr(nextPurchases),
              outstandingBalance: toMoneyStr(nextDue),
            })
            .where(eq(customers.id, cust.id));
        }
      }

      const [deleted] = await tx
        .delete(invoices)
        .where(eq(invoices.id, id))
        .returning();

      return deleted;
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to delete invoice:', err);
    throw new Error('Failed to delete invoice.', { cause: err });
  }
}

export async function updateInvoice(
  id: number,
  input: {
    customerId?: number | null;
    customerName?: string;
    customerMobile?: string;
    customerAddress?: string;
    customerType?: string;
    gstType?: GstType;
    nonGst?: boolean;
    discountInput?: number;
    discountMode?: 'percent' | 'flat';
    applyRoundOff?: boolean;
    paymentMethod?: string;
    paidAmount?: number;
    splitCashAmount?: number;
    splitUpiAmount?: number;
    invoiceDate?: string;
    actorName?: string;
    items: Array<{
      productId: number;
      quantity: number;
      unitPrice?: number;
      purchasePrice?: number;
      itemTag?: ItemTag;
    }>;
  }
) {
  if (!input.items || input.items.length === 0) {
    throw new BusinessError('Invoice must contain at least one item.', 400);
  }
  const allowedTags = new Set<ItemTag>(['normal', 'foc', 'return', 'damage']);

  try {
    return await db.transaction(async (tx) => {
      const [existingInv] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, id))
        .limit(1);
      if (!existingInv) {
        throw new BusinessError('Invoice not found.', 404);
      }

      const oldItems = await tx
        .select()
        .from(invoiceItems)
        .where(eq(invoiceItems.invoiceId, id));

      // 1. Compute net stock effect per productId across old vs new items
      const oldEffectMap = new Map<number, number>();
      for (const item of oldItems) {
        if (item.productId !== null) {
          const prev = oldEffectMap.get(item.productId) ?? 0;
          oldEffectMap.set(
            item.productId,
            prev + (item.itemTag === 'return' ? item.quantity : -item.quantity)
          );
        }
      }

      // 2. Reverse old customer totals
      if (existingInv.customerId !== null) {
        const [oldCust] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, existingInv.customerId))
          .limit(1);
        if (oldCust) {
          await tx
            .update(customers)
            .set({
              totalPurchases: toMoneyStr(
                Math.max(0, toNum(oldCust.totalPurchases) - toNum(existingInv.totalAmount))
              ),
              outstandingBalance: toMoneyStr(
                Math.max(0, toNum(oldCust.outstandingBalance) - toNum(existingInv.balanceDue))
              ),
            })
            .where(eq(customers.id, oldCust.id));
        }
      }

      // 3. Validate new line items & compute new stock effect per productId
      const newEffectMap = new Map<number, number>();
      const preparedItems: Array<{
        productId: number;
        quantity: number;
        unitPrice?: number;
        purchasePrice?: number;
        itemTag: ItemTag;
      }> = [];

      for (const reqItem of input.items) {
        const itemTag: ItemTag =
          reqItem.itemTag && allowedTags.has(reqItem.itemTag) ? reqItem.itemTag : 'normal';
        const minQty = itemTag === 'return' ? 0 : 1;
        if (reqItem.quantity < minQty) {
          throw new BusinessError('Item quantity must be at least 1.', 400);
        }
        if (
          reqItem.unitPrice !== undefined &&
          (!Number.isFinite(reqItem.unitPrice) || reqItem.unitPrice < 0)
        ) {
          throw new BusinessError('Selling price cannot be negative.', 400);
        }
        const prev = newEffectMap.get(reqItem.productId) ?? 0;
        newEffectMap.set(
          reqItem.productId,
          prev + (itemTag === 'return' ? reqItem.quantity : -reqItem.quantity)
        );
        preparedItems.push({
          productId: reqItem.productId,
          quantity: reqItem.quantity,
          unitPrice: reqItem.unitPrice,
          purchasePrice: reqItem.purchasePrice,
          itemTag,
        });
      }

      // 4. Apply net stock changes atomically and load product records
      const productMap = new Map<number, typeof products.$inferSelect>();
      const allProductIds = new Set<number>([...oldEffectMap.keys(), ...newEffectMap.keys()]);
      for (const pid of allProductIds) {
        const netDelta = (newEffectMap.get(pid) ?? 0) - (oldEffectMap.get(pid) ?? 0);
        if (netDelta > 0) {
          const updated = await tx
            .update(products)
            .set({
              quantity: sql`${products.quantity} + ${netDelta}`,
              updatedAt: new Date(),
            })
            .where(eq(products.id, pid))
            .returning();
          if (updated.length > 0) {
            productMap.set(pid, updated[0]);
          } else if (newEffectMap.has(pid)) {
            throw new BusinessError(`Product ID ${pid} not found.`, 404);
          }
        } else if (netDelta < 0) {
          const deduct = -netDelta;
          const updated = await tx
            .update(products)
            .set({
              quantity: sql`${products.quantity} - ${deduct}`,
              updatedAt: new Date(),
            })
            .where(and(eq(products.id, pid), gte(products.quantity, deduct)))
            .returning();
          if (updated.length === 0) {
            const [existingProd] = await tx
              .select()
              .from(products)
              .where(eq(products.id, pid))
              .limit(1);
            if (!existingProd) {
              if (newEffectMap.has(pid)) {
                throw new BusinessError(`Product ID ${pid} not found.`, 404);
              }
            } else if (newEffectMap.has(pid)) {
              throw new BusinessError(
                `Insufficient stock for "${existingProd.name}" (Available: ${existingProd.quantity}).`,
                409
              );
            } else {
              // Removing a previously returned item when stock already sold down: clamp at 0
              const [clamped] = await tx
                .update(products)
                .set({
                  quantity: sql`GREATEST(0, ${products.quantity} - ${deduct})`,
                  updatedAt: new Date(),
                })
                .where(eq(products.id, pid))
                .returning();
              if (clamped) productMap.set(pid, clamped);
            }
          } else {
            productMap.set(pid, updated[0]);
          }
        } else if (newEffectMap.has(pid)) {
          const [existingProd] = await tx
            .select()
            .from(products)
            .where(eq(products.id, pid))
            .limit(1);
          if (!existingProd) {
            throw new BusinessError(`Product ID ${pid} not found.`, 404);
          }
          productMap.set(pid, existingProd);
        }
      }

      const cartInputs = [];
      let totalReturnPlaceholderCost = 0;

      for (const reqItem of preparedItems) {
        const prod = productMap.get(reqItem.productId);
        if (!prod) {
          throw new BusinessError(`Product ID ${reqItem.productId} not found.`, 404);
        }
        if (reqItem.itemTag === 'return') {
          totalReturnPlaceholderCost += 0;
        }

        const effectiveUnitPrice =
          reqItem.itemTag === 'foc' || reqItem.itemTag === 'damage'
            ? 0
            : reqItem.unitPrice !== undefined && Number.isFinite(reqItem.unitPrice)
              ? reqItem.unitPrice
              : toNum(prod.sellingPrice);
        const effectiveCost =
          reqItem.purchasePrice !== undefined && Number.isFinite(reqItem.purchasePrice)
            ? Math.max(0, reqItem.purchasePrice)
            : toNum(prod.purchasePrice);

        cartInputs.push({
          productId: prod.id,
          productName: prod.name,
          barcode: prod.barcode,
          quantity: reqItem.quantity,
          unitPrice: effectiveUnitPrice,
          purchasePrice: effectiveCost,
          gstRate: input.nonGst ? 0 : toNum(prod.gstRate),
          itemTag: reqItem.itemTag,
        });
      }

      const totals = calculateCartTotals(
        cartInputs.filter((c) => c.quantity > 0),
        input.discountInput ?? 0,
        input.discountMode || 'flat',
        input.gstType || (existingInv.gstType === 'IGST' ? 'IGST' : 'CGST_SGST'),
        Boolean(input.applyRoundOff)
      );
      void totalReturnPlaceholderCost;

      const paymentMethod = input.paymentMethod || existingInv.paymentMethod || 'Cash';
      let splitCash = 0;
      let splitUpi = 0;
      let paidAmount = 0;

      if (totals.totalAmount <= 0) {
        paidAmount = 0;
      } else if (paymentMethod === 'Split') {
        splitCash = Math.max(0, Number(input.splitCashAmount ?? 0));
        splitUpi = Math.max(0, Number(input.splitUpiAmount ?? 0));
        paidAmount = Math.min(
          totals.totalAmount,
          Math.round((splitCash + splitUpi) * 100) / 100
        );
      } else if (paymentMethod === 'Credit') {
        paidAmount = Math.max(0, Math.min(totals.totalAmount, input.paidAmount ?? 0));
      } else if (paymentMethod === 'FOC' || paymentMethod === 'Damage') {
        paidAmount = 0;
      } else {
        paidAmount =
          input.paidAmount !== undefined
            ? Math.max(0, Math.min(totals.totalAmount, input.paidAmount))
            : totals.totalAmount;
      }

      const balanceDue = Math.max(
        0,
        Math.round((totals.totalAmount - paidAmount) * 100) / 100
      );

      let resolvedCustomerId =
        input.customerId !== undefined ? input.customerId : existingInv.customerId;
      let resolvedName =
        input.customerName !== undefined
          ? input.customerName.trim() || 'Walk-in Customer'
          : existingInv.customerName;
      let resolvedMobile =
        input.customerMobile !== undefined
          ? input.customerMobile.trim()
          : existingInv.customerMobile;
      const resolvedAddress =
        input.customerAddress !== undefined
          ? input.customerAddress.trim()
          : existingInv.customerAddress;
      let resolvedCustomerType =
        input.customerType === 'Gym Trainer'
          ? 'Gym Trainer'
          : input.customerType === 'Retail'
            ? 'Retail'
            : existingInv.customerType;

      if (resolvedCustomerId) {
        const [cust] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, resolvedCustomerId))
          .limit(1);
        if (cust) {
          resolvedName = cust.name;
          resolvedMobile = cust.mobile;
          resolvedCustomerType =
            input.customerType === 'Gym Trainer' || cust.customerType === 'Gym Trainer'
              ? 'Gym Trainer'
              : 'Retail';
          await tx
            .update(customers)
            .set({
              totalPurchases: toMoneyStr(
                Math.max(0, toNum(cust.totalPurchases) + totals.totalAmount)
              ),
              outstandingBalance: toMoneyStr(toNum(cust.outstandingBalance) + balanceDue),
            })
            .where(eq(customers.id, cust.id));
        } else {
          resolvedCustomerId = null;
        }
      }

      let nextCreatedAt = existingInv.createdAt;
      if (input.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate.trim())) {
        const parsedDt = new Date(`${input.invoiceDate.trim()}T14:00:00Z`);
        if (!Number.isNaN(parsedDt.getTime())) nextCreatedAt = parsedDt;
      }

      const [updatedInv] = await tx
        .update(invoices)
        .set({
          customerId: resolvedCustomerId,
          customerName: resolvedName,
          customerMobile: resolvedMobile,
          customerAddress: resolvedAddress,
          customerType: resolvedCustomerType,
          gstType: input.gstType || existingInv.gstType,
          subtotal: toMoneyStr(totals.taxableSubtotal),
          discountAmount: toMoneyStr(totals.discountAmount),
          cgstAmount: toMoneyStr(totals.cgstAmount),
          sgstAmount: toMoneyStr(totals.sgstAmount),
          igstAmount: toMoneyStr(totals.igstAmount),
          totalTax: toMoneyStr(totals.totalTax),
          roundOffAmount: toMoneyStr(totals.roundOffAmount),
          totalAmount: toMoneyStr(totals.totalAmount),
          totalCost: toMoneyStr(totals.totalCost),
          paidAmount: toMoneyStr(paidAmount),
          splitCashAmount: toMoneyStr(splitCash),
          splitUpiAmount: toMoneyStr(splitUpi),
          balanceDue: toMoneyStr(balanceDue),
          paymentMethod,
          actorName: input.actorName?.trim() || existingInv.actorName || 'Aman Sai',
          createdAt: nextCreatedAt,
        })
        .where(eq(invoices.id, id))
        .returning();

      await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, id));

      const finalItemsToInsert =
        totals.items.length > 0
          ? totals.items.map((item) => ({
              invoiceId: id,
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
              itemTag: item.itemTag || 'normal',
            }))
          : cartInputs.map((item) => ({
              invoiceId: id,
              productId: item.productId,
              productName: item.productName,
              barcode: item.barcode,
              quantity: item.quantity,
              unitPrice: '0.00',
              purchasePrice: toMoneyStr(item.purchasePrice),
              gstRate: '0.00',
              taxableAmount: '0.00',
              taxAmount: '0.00',
              lineTotal: '0.00',
              itemTag: item.itemTag || 'return',
            }));

      const insertedItems = await tx
        .insert(invoiceItems)
        .values(finalItemsToInsert)
        .returning();

      return { ...updatedInv, items: insertedItems };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to update invoice:', err);
    throw new Error('Failed to update invoice.', { cause: err });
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

export async function updateSupplier(
  id: number,
  input: {
    name?: string;
    contactPerson?: string;
    mobile?: string;
    email?: string;
    gstin?: string;
    address?: string;
  }
) {
  try {
    return await db.transaction(async (tx) => {
      const updateData: Record<string, string> = {};
      if (input.name !== undefined && input.name.trim()) updateData.name = input.name.trim();
      if (input.contactPerson !== undefined) {
        updateData.contactPerson = input.contactPerson.trim();
      }
      if (input.mobile !== undefined && input.mobile.trim()) {
        updateData.mobile = input.mobile.trim();
      }
      if (input.email !== undefined) updateData.email = input.email.trim();
      if (input.gstin !== undefined) updateData.gstin = input.gstin.trim();
      if (input.address !== undefined) updateData.address = input.address.trim();

      const [updated] = await tx
        .update(suppliers)
        .set(updateData)
        .where(eq(suppliers.id, id))
        .returning();
      if (!updated) throw new BusinessError('Supplier not found.', 404);

      if (updateData.name) {
        await tx
          .update(purchases)
          .set({ supplierName: updated.name })
          .where(eq(purchases.supplierId, id));
      }

      return updated;
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to update supplier:', err);
    throw new Error('Failed to update supplier.', { cause: err });
  }
}

export async function listPurchases() {
  try {
    const rows = await db
      .select()
      .from(purchases)
      .orderBy(desc(purchases.purchaseDate), desc(purchases.createdAt), desc(purchases.id));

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
  entryType?: PurchaseEntryType;
  notes?: string;
  actorName?: string;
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

  const entryType: PurchaseEntryType =
    input.entryType === 'opening' || input.entryType === 'free' ? input.entryType : 'paid';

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

        const effectiveUnitCost = entryType === 'free' ? 0 : item.unitCost;
        const lineTotal = item.quantity * effectiveUnitCost;
        totalAmount += lineTotal;

        let targetProd = prod;

        if (entryType === 'free') {
          // Free promotional stock: increment quantity without changing purchasePrice
          const updateFields: Record<string, unknown> = {
            quantity: sql`${products.quantity} + ${item.quantity}`,
            updatedAt: new Date(),
          };
          if (item.batchNumber?.trim()) updateFields.batchNumber = item.batchNumber.trim();
          if (item.expiryDate?.trim()) updateFields.expiryDate = item.expiryDate.trim();
          await tx.update(products).set(updateFields).where(eq(products.id, prod.id));
        } else {
          const rateDiff = Math.abs(toNum(prod.purchasePrice) - effectiveUnitCost);

          if (rateDiff > 0.01 && prod.quantity > 0) {
            // Keep old-rate stock separate from new-rate stock
            const baseName = stripRateBatchSuffix(prod.name);
            const rateBatchName = getRateBatchProductName(baseName, effectiveUnitCost);
            const candidates = await tx
              .select()
              .from(products)
              .where(or(eq(products.name, baseName), eq(products.name, rateBatchName)));

            const sameRateMatch = candidates.find(
              (c) => Math.abs(toNum(c.purchasePrice) - effectiveUnitCost) <= 0.01
            );

            if (sameRateMatch) {
              targetProd = sameRateMatch;
              const updateFields: Record<string, unknown> = {
                quantity: sql`${products.quantity} + ${item.quantity}`,
                purchasePrice: toMoneyStr(effectiveUnitCost),
                updatedAt: new Date(),
              };
              if (item.batchNumber?.trim()) updateFields.batchNumber = item.batchNumber.trim();
              if (item.expiryDate?.trim()) updateFields.expiryDate = item.expiryDate.trim();
              await tx.update(products).set(updateFields).where(eq(products.id, targetProd.id));
            } else {
              const candidateBarcode = prod.barcode
                ? `${prod.barcode}-R${formatRateTag(effectiveUnitCost)}`
                : '';
              let safeBarcode = candidateBarcode;
              if (candidateBarcode) {
                const [dupBc] = await tx
                  .select({ id: products.id })
                  .from(products)
                  .where(eq(products.barcode, candidateBarcode))
                  .limit(1);
                if (dupBc) safeBarcode = `${candidateBarcode}-${Date.now().toString().slice(-4)}`;
              }

              const [createdBatch] = await tx
                .insert(products)
                .values({
                  name: rateBatchName,
                  brand: prod.brand,
                  category: prod.category,
                  imageUrl: prod.imageUrl,
                  purchasePrice: toMoneyStr(effectiveUnitCost),
                  sellingPrice: prod.sellingPrice,
                  mrp: prod.mrp,
                  quantity: item.quantity,
                  lowStockThreshold: prod.lowStockThreshold,
                  barcode: safeBarcode,
                  expiryDate: item.expiryDate?.trim() || prod.expiryDate,
                  batchNumber: item.batchNumber?.trim() || prod.batchNumber,
                  gstRate: prod.gstRate,
                })
                .returning();
              targetProd = createdBatch;
            }
          } else {
            const updateFields: Record<string, unknown> = {
              quantity: sql`${products.quantity} + ${item.quantity}`,
              purchasePrice: toMoneyStr(effectiveUnitCost),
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
          }
        }

        lineRecords.push({
          productId: targetProd.id,
          productName: targetProd.name,
          quantity: item.quantity,
          unitCost: toMoneyStr(effectiveUnitCost),
          batchNumber: item.batchNumber?.trim() || targetProd.batchNumber,
          expiryDate: item.expiryDate?.trim() || targetProd.expiryDate,
          lineTotal: toMoneyStr(lineTotal),
        });
      }

      const paidAmount =
        entryType === 'free'
          ? 0
          : Math.max(0, Math.min(totalAmount, input.paidAmount || 0));
      const balance = Math.max(0, totalAmount - paidAmount);
      const paymentStatus =
        balance === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid';

      await tx.execute(sql`SELECT pg_advisory_xact_lock(900002)`);

      const dateTag = (input.purchaseDate || new Date().toISOString().slice(0, 10)).replace(
        /-/g,
        ''
      );
      const [{ maxPoSeq }] = await tx
        .select({
          maxPoSeq: sql<number>`COALESCE(MAX(CASE WHEN ${purchases.purchaseNumber} ~ '^PO-[0-9]{8}-[0-9]+$' THEN (SUBSTRING(${purchases.purchaseNumber} FROM '([0-9]+)$'))::bigint ELSE 0 END), 0)::int`,
        })
        .from(purchases);
      const [poCounterRow] = await tx
        .select()
        .from(storeCounters)
        .where(eq(storeCounters.key, 'purchase_seq'))
        .limit(1);

      let nextPoSeq =
        Math.max(poCounterRow ? Number(poCounterRow.value) || 0 : 0, Number(maxPoSeq) || 0) +
        1;
      let poNumber = `PO-${dateTag}-${String(nextPoSeq).padStart(4, '0')}`;

      while (true) {
        const [clash] = await tx
          .select({ id: purchases.id })
          .from(purchases)
          .where(eq(purchases.purchaseNumber, poNumber))
          .limit(1);
        if (!clash) break;
        nextPoSeq += 1;
        poNumber = `PO-${dateTag}-${String(nextPoSeq).padStart(4, '0')}`;
      }

      await tx
        .insert(storeCounters)
        .values({ key: 'purchase_seq', value: nextPoSeq })
        .onConflictDoUpdate({
          target: storeCounters.key,
          set: { value: nextPoSeq },
        });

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
          entryType,
          notes: input.notes?.trim() || '',
          actorName: input.actorName?.trim() || 'Aman Sai',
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

      if (entryType !== 'free') {
        await tx
          .update(suppliers)
          .set({
            totalPurchased: toMoneyStr(toNum(sup.totalPurchased) + totalAmount),
            totalPaid: toMoneyStr(toNum(sup.totalPaid) + paidAmount),
            balancePayable: toMoneyStr(toNum(sup.balancePayable) + balance),
          })
          .where(eq(suppliers.id, sup.id));
      }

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

export async function deletePurchase(id: number) {
  try {
    return await db.transaction(async (tx) => {
      const [po] = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.id, id))
        .limit(1);
      if (!po) {
        throw new BusinessError('Purchase record not found.', 404);
      }

      const items = await tx
        .select()
        .from(purchaseItems)
        .where(eq(purchaseItems.purchaseId, id));

      for (const item of items) {
        if (item.productId !== null) {
          await tx
            .update(products)
            .set({
              quantity: sql`GREATEST(0, ${products.quantity} - ${item.quantity})`,
              updatedAt: new Date(),
            })
            .where(eq(products.id, item.productId));
        }
      }

      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, po.supplierId))
        .limit(1);
      if (sup) {
        const nextPurchased = Math.max(
          0,
          toNum(sup.totalPurchased) - toNum(po.totalAmount)
        );
        const rawNextPaid = Math.max(
          0,
          toNum(sup.totalPaid) - toNum(po.paidAmount)
        );
        const nextPaid = Math.min(nextPurchased, rawNextPaid);
        const poUnpaid = Math.max(
          0,
          toNum(po.totalAmount) - toNum(po.paidAmount)
        );
        const nextBalance = Math.min(
          Math.max(0, nextPurchased - nextPaid),
          Math.max(0, toNum(sup.balancePayable) - poUnpaid)
        );
        await tx
          .update(suppliers)
          .set({
            totalPurchased: toMoneyStr(nextPurchased),
            totalPaid: toMoneyStr(nextPaid),
            balancePayable: toMoneyStr(nextBalance),
          })
          .where(eq(suppliers.id, sup.id));
      }

      const [deleted] = await tx
        .delete(purchases)
        .where(eq(purchases.id, id))
        .returning();

      return deleted;
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to delete purchase:', err);
    throw new Error('Failed to delete purchase.', { cause: err });
  }
}

export async function updatePurchase(
  id: number,
  input: {
    supplierId: number;
    supplierInvoiceNo?: string;
    purchaseDate: string;
    paidAmount: number;
    entryType?: PurchaseEntryType;
    notes?: string;
    actorName?: string;
    items: Array<{
      productId: number;
      quantity: number;
      unitCost: number;
      batchNumber?: string;
      expiryDate?: string;
    }>;
  }
) {
  if (!input.items || input.items.length === 0) {
    throw new BusinessError('Add at least one product to the purchase.', 400);
  }
  const entryType: PurchaseEntryType =
    input.entryType === 'opening' || input.entryType === 'free' ? input.entryType : 'paid';

  try {
    return await db.transaction(async (tx) => {
      const [oldPo] = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.id, id))
        .limit(1);
      if (!oldPo) throw new BusinessError('Purchase record not found.', 404);

      const oldItems = await tx
        .select()
        .from(purchaseItems)
        .where(eq(purchaseItems.purchaseId, id));

      // 1. Track old quantities per productId for net stock adjustment
      const oldQtyMap = new Map<number, number>();
      for (const item of oldItems) {
        if (item.productId !== null) {
          oldQtyMap.set(item.productId, (oldQtyMap.get(item.productId) ?? 0) + item.quantity);
        }
      }

      // 2. Reverse old supplier financials
      const [oldSup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, oldPo.supplierId))
        .limit(1);
      if (oldSup && oldPo.entryType !== 'free') {
        const nextPurchased = Math.max(
          0,
          toNum(oldSup.totalPurchased) - toNum(oldPo.totalAmount)
        );
        const rawNextPaid = Math.max(0, toNum(oldSup.totalPaid) - toNum(oldPo.paidAmount));
        const nextPaid = Math.min(nextPurchased, rawNextPaid);
        const poUnpaid = Math.max(0, toNum(oldPo.totalAmount) - toNum(oldPo.paidAmount));
        const nextBalance = Math.min(
          Math.max(0, nextPurchased - nextPaid),
          Math.max(0, toNum(oldSup.balancePayable) - poUnpaid)
        );
        await tx
          .update(suppliers)
          .set({
            totalPurchased: toMoneyStr(nextPurchased),
            totalPaid: toMoneyStr(nextPaid),
            balancePayable: toMoneyStr(nextBalance),
          })
          .where(eq(suppliers.id, oldSup.id));
      }

      // 3. Apply new supplier & items with net stock deltas
      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, input.supplierId))
        .limit(1);
      if (!sup) throw new BusinessError('Supplier not found.', 404);

      let totalAmount = 0;
      const lineRecords = [];
      const newQtyMap = new Map<number, number>();
      const metaUpdateMap = new Map<number, Record<string, unknown>>();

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

        const effectiveUnitCost = entryType === 'free' ? 0 : item.unitCost;
        const lineTotal = item.quantity * effectiveUnitCost;
        totalAmount += lineTotal;

        newQtyMap.set(prod.id, (newQtyMap.get(prod.id) ?? 0) + item.quantity);

        const updateFields: Record<string, unknown> = metaUpdateMap.get(prod.id) ?? {};
        if (entryType !== 'free' && effectiveUnitCost > 0) {
          updateFields.purchasePrice = toMoneyStr(effectiveUnitCost);
        }
        if (item.batchNumber?.trim()) updateFields.batchNumber = item.batchNumber.trim();
        if (item.expiryDate?.trim()) updateFields.expiryDate = item.expiryDate.trim();
        metaUpdateMap.set(prod.id, updateFields);

        lineRecords.push({
          productId: prod.id,
          productName: prod.name,
          quantity: item.quantity,
          unitCost: toMoneyStr(effectiveUnitCost),
          batchNumber: item.batchNumber?.trim() || prod.batchNumber,
          expiryDate: item.expiryDate?.trim() || prod.expiryDate,
          lineTotal: toMoneyStr(lineTotal),
        });
      }

      const allPurchaseProductIds = new Set<number>([...oldQtyMap.keys(), ...newQtyMap.keys()]);
      for (const pid of allPurchaseProductIds) {
        const netDelta = (newQtyMap.get(pid) ?? 0) - (oldQtyMap.get(pid) ?? 0);
        const updateFields: Record<string, unknown> = { ...(metaUpdateMap.get(pid) ?? {}) };
        if (netDelta > 0) {
          updateFields.quantity = sql`${products.quantity} + ${netDelta}`;
        } else if (netDelta < 0) {
          const deduct = -netDelta;
          updateFields.quantity = sql`GREATEST(0, ${products.quantity} - ${deduct})`;
        }
        if (Object.keys(updateFields).length > 0) {
          updateFields.updatedAt = new Date();
          await tx.update(products).set(updateFields).where(eq(products.id, pid));
        }
      }

      const paidAmount =
        entryType === 'free'
          ? 0
          : Math.max(0, Math.min(totalAmount, input.paidAmount || 0));
      const balance = Math.max(0, totalAmount - paidAmount);
      const paymentStatus =
        balance === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid';

      const [updatedPurchase] = await tx
        .update(purchases)
        .set({
          supplierId: sup.id,
          supplierName: sup.name,
          supplierInvoiceNo: input.supplierInvoiceNo?.trim() || '',
          purchaseDate: input.purchaseDate || oldPo.purchaseDate,
          totalAmount: toMoneyStr(totalAmount),
          paidAmount: toMoneyStr(paidAmount),
          paymentStatus,
          entryType,
          notes: input.notes?.trim() || '',
          actorName: input.actorName?.trim() || oldPo.actorName || 'Aman Sai',
        })
        .where(eq(purchases.id, id))
        .returning();

      await tx.delete(purchaseItems).where(eq(purchaseItems.purchaseId, id));
      const insertedItems = await tx
        .insert(purchaseItems)
        .values(lineRecords.map((lr) => ({ purchaseId: id, ...lr })))
        .returning();

      if (entryType !== 'free') {
        await tx
          .update(suppliers)
          .set({
            totalPurchased: toMoneyStr(toNum(sup.totalPurchased) + totalAmount),
            totalPaid: toMoneyStr(toNum(sup.totalPaid) + paidAmount),
            balancePayable: toMoneyStr(toNum(sup.balancePayable) + balance),
          })
          .where(eq(suppliers.id, sup.id));
      }

      return { ...updatedPurchase, items: insertedItems };
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to update purchase:', err);
    throw new Error('Failed to update purchase.', { cause: err });
  }
}

export async function deleteSupplier(id: number) {
  try {
    return await db.transaction(async (tx) => {
      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, id))
        .limit(1);
      if (!sup) {
        throw new BusinessError('Supplier not found.', 404);
      }

      const supPurchases = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.supplierId, id));

      for (const po of supPurchases) {
        const items = await tx
          .select()
          .from(purchaseItems)
          .where(eq(purchaseItems.purchaseId, po.id));
        for (const item of items) {
          if (item.productId !== null) {
            await tx
              .update(products)
              .set({
                quantity: sql`GREATEST(0, ${products.quantity} - ${item.quantity})`,
                updatedAt: new Date(),
              })
              .where(eq(products.id, item.productId));
          }
        }
        await tx.delete(purchases).where(eq(purchases.id, po.id));
      }

      const [deleted] = await tx
        .delete(suppliers)
        .where(eq(suppliers.id, id))
        .returning();

      return deleted;
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to delete supplier:', err);
    throw new Error('Failed to delete supplier.', { cause: err });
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
  paidBy?: string;
  notes?: string;
  createdByUid: string;
  actorName?: string;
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
        paidBy: input.paidBy?.trim() || 'Store',
        notes: input.notes?.trim() || '',
        createdByUid: input.createdByUid,
        actorName: input.actorName?.trim() || 'Aman Sai',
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

export async function updateExpense(
  id: number,
  input: {
    title?: string;
    category?: string;
    amount?: number;
    expenseDate?: string;
    paymentMethod?: string;
    paidBy?: string;
    notes?: string;
    actorName?: string;
  }
) {
  if (input.amount !== undefined && (!Number.isFinite(input.amount) || input.amount <= 0)) {
    throw new BusinessError('Expense amount must be greater than zero.', 400);
  }
  try {
    const updateData: Record<string, string> = {};
    if (input.title !== undefined && input.title.trim()) updateData.title = input.title.trim();
    if (input.category !== undefined && input.category.trim()) {
      updateData.category = input.category.trim();
    }
    if (input.amount !== undefined) updateData.amount = toMoneyStr(input.amount);
    if (input.expenseDate !== undefined && input.expenseDate.trim()) {
      updateData.expenseDate = input.expenseDate.trim();
    }
    if (input.paymentMethod !== undefined && input.paymentMethod.trim()) {
      updateData.paymentMethod = input.paymentMethod.trim();
    }
    if (input.paidBy !== undefined) updateData.paidBy = input.paidBy.trim() || 'Store';
    if (input.notes !== undefined) updateData.notes = input.notes.trim();
    if (input.actorName !== undefined && input.actorName.trim()) {
      updateData.actorName = input.actorName.trim();
    }

    const [updated] = await db
      .update(expenses)
      .set(updateData)
      .where(eq(expenses.id, id))
      .returning();
    if (!updated) throw new BusinessError('Expense record not found.', 404);
    return updated;
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to update expense:', err);
    throw new Error('Failed to update expense.', { cause: err });
  }
}

// ==========================================
// CAPITAL & PARTNER INVESTMENT
// ==========================================

export async function listCapitalEntries() {
  try {
    return await db
      .select()
      .from(capitalEntries)
      .orderBy(desc(capitalEntries.entryDate), desc(capitalEntries.id));
  } catch (err) {
    console.error('Failed to list capital entries:', err);
    throw new Error('Failed to load capital entries.', { cause: err });
  }
}

export async function createCapitalEntry(input: {
  title: string;
  partnerName?: string;
  entryType?: string;
  amount: number;
  entryDate: string;
  notes?: string;
  createdByUid: string;
  actorName?: string;
}) {
  if (!input.title || !input.title.trim()) {
    throw new BusinessError('Capital entry title is required.', 400);
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new BusinessError('Amount must be greater than zero.', 400);
  }
  const allowedTypes = new Set(['cash_in', 'withdrawal', 'setup_investment']);
  const entryType = allowedTypes.has(input.entryType || '')
    ? String(input.entryType)
    : 'cash_in';

  try {
    const [created] = await db
      .insert(capitalEntries)
      .values({
        title: input.title.trim(),
        partnerName: input.partnerName?.trim() || 'Store Capital',
        entryType,
        amount: toMoneyStr(input.amount),
        entryDate: input.entryDate || new Date().toISOString().slice(0, 10),
        notes: input.notes?.trim() || '',
        createdByUid: input.createdByUid,
        actorName: input.actorName?.trim() || 'Aman Sai',
      })
      .returning();
    return created;
  } catch (err) {
    console.error('Failed to create capital entry:', err);
    throw new Error('Failed to record capital entry.', { cause: err });
  }
}

export async function deleteCapitalEntry(id: number) {
  try {
    const [deleted] = await db
      .delete(capitalEntries)
      .where(eq(capitalEntries.id, id))
      .returning();
    if (!deleted) throw new BusinessError('Capital record not found.', 404);
    return deleted;
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to delete capital entry:', err);
    throw new Error('Failed to delete capital entry.', { cause: err });
  }
}

export async function updateCapitalEntry(
  id: number,
  input: {
    title?: string;
    partnerName?: string;
    entryType?: string;
    amount?: number;
    entryDate?: string;
    notes?: string;
    actorName?: string;
  }
) {
  if (input.title !== undefined && !input.title.trim()) {
    throw new BusinessError('Capital entry title is required.', 400);
  }
  if (input.amount !== undefined && (!Number.isFinite(input.amount) || input.amount <= 0)) {
    throw new BusinessError('Amount must be greater than zero.', 400);
  }
  const allowedTypes = new Set(['cash_in', 'withdrawal', 'setup_investment']);
  try {
    const updateData: Record<string, string> = {};
    if (input.title !== undefined) updateData.title = input.title.trim();
    if (input.partnerName !== undefined && input.partnerName.trim()) {
      updateData.partnerName = input.partnerName.trim();
    }
    if (input.entryType !== undefined && allowedTypes.has(input.entryType)) {
      updateData.entryType = input.entryType;
    }
    if (input.amount !== undefined) updateData.amount = toMoneyStr(input.amount);
    if (input.entryDate !== undefined && input.entryDate.trim()) {
      updateData.entryDate = input.entryDate.trim();
    }
    if (input.notes !== undefined) updateData.notes = input.notes.trim();
    if (input.actorName !== undefined && input.actorName.trim()) {
      updateData.actorName = input.actorName.trim();
    }

    const [updated] = await db
      .update(capitalEntries)
      .set(updateData)
      .where(eq(capitalEntries.id, id))
      .returning();
    if (!updated) throw new BusinessError('Capital record not found.', 404);
    return updated;
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to update capital entry:', err);
    throw new Error('Failed to update capital entry.', { cause: err });
  }
}

export async function listPartnerTransfers() {
  try {
    return await db
      .select()
      .from(partnerTransfers)
      .orderBy(desc(partnerTransfers.transferDate), desc(partnerTransfers.id));
  } catch (err) {
    console.error('Failed to list partner transfers:', err);
    throw new Error('Failed to load partner transfers.', { cause: err });
  }
}

export async function createPartnerTransfer(input: {
  fromPartner: string;
  toPartner: string;
  amount: number;
  transferDate: string;
  notes?: string;
  createdByUid: string;
  actorName?: string;
}) {
  const fromPartner = input.fromPartner.trim();
  const toPartner = input.toPartner.trim();
  if (!fromPartner || !toPartner) {
    throw new BusinessError('Both source and recipient partners are required.', 400);
  }
  if (fromPartner.toLowerCase() === toPartner.toLowerCase()) {
    throw new BusinessError('Source and recipient partner cannot be the same.', 400);
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new BusinessError('Transfer amount must be greater than zero.', 400);
  }

  try {
    const [created] = await db
      .insert(partnerTransfers)
      .values({
        fromPartner,
        toPartner,
        amount: toMoneyStr(input.amount),
        transferDate: input.transferDate || new Date().toISOString().slice(0, 10),
        notes: input.notes?.trim() || '',
        createdByUid: input.createdByUid,
        actorName: input.actorName?.trim() || 'Aman Sai',
      })
      .returning();
    return created;
  } catch (err) {
    console.error('Failed to record partner transfer:', err);
    throw new Error('Failed to record partner transfer.', { cause: err });
  }
}

export async function deletePartnerTransfer(id: number) {
  try {
    const [deleted] = await db
      .delete(partnerTransfers)
      .where(eq(partnerTransfers.id, id))
      .returning();
    if (!deleted) throw new BusinessError('Partner transfer record not found.', 404);
    return deleted;
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to delete partner transfer:', err);
    throw new Error('Failed to delete partner transfer.', { cause: err });
  }
}

export async function updatePartnerTransfer(
  id: number,
  input: {
    fromPartner: string;
    toPartner: string;
    amount: number;
    transferDate: string;
    notes?: string;
    actorName?: string;
  }
) {
  const fromPartner = input.fromPartner.trim();
  const toPartner = input.toPartner.trim();
  if (!fromPartner || !toPartner) {
    throw new BusinessError('Both source and recipient partners are required.', 400);
  }
  if (fromPartner.toLowerCase() === toPartner.toLowerCase()) {
    throw new BusinessError('Source and recipient partner cannot be the same.', 400);
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new BusinessError('Transfer amount must be greater than zero.', 400);
  }
  try {
    const [updated] = await db
      .update(partnerTransfers)
      .set({
        fromPartner,
        toPartner,
        amount: toMoneyStr(input.amount),
        transferDate: input.transferDate || new Date().toISOString().slice(0, 10),
        notes: input.notes?.trim() || '',
        actorName: input.actorName?.trim() || 'Aman Sai',
      })
      .where(eq(partnerTransfers.id, id))
      .returning();
    if (!updated) throw new BusinessError('Partner transfer record not found.', 404);
    return updated;
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to update partner transfer:', err);
    throw new Error('Failed to update partner transfer.', { cause: err });
  }
}

export async function getPartnerLedgerSummary() {
  try {
    const [allCapital, allTransfers] = await Promise.all([
      db
        .select()
        .from(capitalEntries)
        .orderBy(desc(capitalEntries.entryDate), desc(capitalEntries.id)),
      db
        .select()
        .from(partnerTransfers)
        .orderBy(desc(partnerTransfers.transferDate), desc(partnerTransfers.id)),
    ]);

    const { rows, totals } = calculatePartnerSummary({
      capitalEntries: allCapital,
      partnerTransfers: allTransfers,
    });

    const setupEntries = allCapital.filter((c) => c.entryType === 'setup_investment');
    const cashEntries = allCapital.filter((c) => c.entryType !== 'setup_investment');

    return {
      rows,
      totals,
      setupEntries,
      cashEntries,
      transfers: allTransfers,
    };
  } catch (err) {
    console.error('Failed to compute partner ledger summary:', err);
    throw new Error('Failed to load partner capital ledger.', { cause: err });
  }
}

// ==========================================
// DASHBOARD & ANALYTICS
// ==========================================

export async function getDashboardData() {
  try {
    const [
      allProducts,
      allInvoices,
      allInvoiceItems,
      allExpenses,
      allPurchases,
      allPurchaseItems,
      allSuppliers,
      allCustomers,
      allCapital,
      allTransfers,
    ] = await Promise.all([
      db.select().from(products),
      db.select().from(invoices).orderBy(desc(invoices.createdAt), desc(invoices.id)),
      db.select().from(invoiceItems),
      db.select().from(expenses),
      db.select().from(purchases),
      db.select().from(purchaseItems),
      db.select().from(suppliers),
      db.select().from(customers),
      db.select().from(capitalEntries),
      db.select().from(partnerTransfers),
    ]);

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    let todaySales = 0;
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

    const monthlyMap = new Map<
      string,
      { month: string; label: string; sales: number; expenses: number; profit: number }
    >();
    const ensureMonthBucket = (ym: string) => {
      let existing = monthlyMap.get(ym);
      if (!existing) {
        const parsed = new Date(`${ym}-01T00:00:00Z`);
        const label = Number.isNaN(parsed.getTime())
          ? ym
          : parsed.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
        existing = { month: ym, label, sales: 0, expenses: 0, profit: 0 };
        monthlyMap.set(ym, existing);
      }
      return existing;
    };

    for (const inv of allInvoices) {
      const amt = toNum(inv.totalAmount);
      const tax = toNum(inv.totalTax);
      const cost = toNum(inv.totalCost);
      const invDate = inv.createdAt.toISOString().slice(0, 10);
      const ym = invDate.slice(0, 7);

      allTimeSales += amt;
      allTimeTax += tax;
      allTimeCost += cost;

      if (invDate === todayStr) {
        todaySales += amt;
      }

      const bucket = dailyMap.get(invDate);
      if (bucket) {
        bucket.sales += amt;
        bucket.profit += amt - tax - cost;
      }

      const mBucket = ensureMonthBucket(ym);
      mBucket.sales = Math.round((mBucket.sales + amt) * 100) / 100;
      mBucket.profit = Math.round((mBucket.profit + (amt - tax - cost)) * 100) / 100;
    }

    let allTimeExpenses = 0;
    let totalCashExpenses = 0;
    for (const exp of allExpenses) {
      const amt = toNum(exp.amount);
      allTimeExpenses += amt;
      if (exp.paymentMethod !== 'Partner') {
        totalCashExpenses += amt;
      }
      const bucket = dailyMap.get(exp.expenseDate);
      if (bucket) {
        bucket.expenses += amt;
      }
      if (exp.expenseDate && exp.expenseDate.length >= 7) {
        const mBucket = ensureMonthBucket(exp.expenseDate.slice(0, 7));
        mBucket.expenses = Math.round((mBucket.expenses + amt) * 100) / 100;
      }
    }

    let allTimePurchases = 0;
    let purchasePaidSum = 0;
    for (const pur of allPurchases) {
      allTimePurchases += toNum(pur.totalAmount);
      purchasePaidSum += toNum(pur.paidAmount);
    }

    let totalPurchasedQty = 0;
    for (const pi of allPurchaseItems) {
      totalPurchasedQty += Number(pi.quantity) || 0;
    }

    let totalSoldQty = 0;
    const topProductMap = new Map<
      string,
      { productName: string; unitsSold: number; revenue: number; profit: number }
    >();
    for (const ii of allInvoiceItems) {
      const tag = ii.itemTag || 'normal';
      if (tag === 'return') {
        totalSoldQty -= Number(ii.quantity) || 0;
        continue;
      }
      totalSoldQty += Number(ii.quantity) || 0;
      if (tag === 'foc' || tag === 'damage') continue;
      const cleanName = stripRateBatchSuffix(ii.productName);
      const existing = topProductMap.get(cleanName) || {
        productName: cleanName,
        unitsSold: 0,
        revenue: 0,
        profit: 0,
      };
      const taxable = toNum(ii.taxableAmount);
      const cost = toNum(ii.purchasePrice) * (Number(ii.quantity) || 0);
      existing.unitsSold += Number(ii.quantity) || 0;
      existing.revenue = Math.round((existing.revenue + toNum(ii.lineTotal)) * 100) / 100;
      existing.profit = Math.round((existing.profit + (taxable - cost)) * 100) / 100;
      topProductMap.set(cleanName, existing);
    }
    totalSoldQty = Math.max(0, totalSoldQty);

    let totalPurchasesPaid = 0;
    let totalSupplierPayable = 0;
    if (allSuppliers.length > 0) {
      for (const sup of allSuppliers) {
        totalPurchasesPaid += toNum(sup.totalPaid);
        totalSupplierPayable += Math.max(0, toNum(sup.balancePayable));
      }
    } else {
      totalPurchasesPaid = purchasePaidSum;
      totalSupplierPayable = Math.max(0, allTimePurchases - purchasePaidSum);
    }

    let netCapitalCashIn = 0;
    let setupInvestmentTotal = 0;
    for (const cap of allCapital) {
      const amt = toNum(cap.amount);
      if (cap.entryType === 'cash_in') {
        netCapitalCashIn += amt;
      } else if (cap.entryType === 'withdrawal') {
        netCapitalCashIn -= amt;
      } else if (cap.entryType === 'setup_investment') {
        setupInvestmentTotal += amt;
      }
    }

    const partnerSummary = calculatePartnerSummary({
      capitalEntries: allCapital,
      partnerTransfers: allTransfers,
    });

    let totalCustomerCredit = 0;
    let udhaarCustomersCount = 0;
    for (const cust of allCustomers) {
      const bal = Math.max(0, toNum(cust.outstandingBalance));
      totalCustomerCredit += bal;
      if (bal > 0.01) udhaarCustomersCount += 1;
    }

    const overallProfitSummary = calculateProfitSummary({
      grossSales: allTimeSales,
      taxCollected: allTimeTax,
      costOfGoods: allTimeCost,
      operatingExpenses: allTimeExpenses,
    });

    const lowStockProducts = [];
    const expiryAlertProducts = [];
    const categoryTotals = new Map<string, { category: string; stockValue: number; units: number }>();
    let closingStockUnits = 0;
    let closingStockValue = 0;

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

      const itemStockVal = toNum(p.purchasePrice) * p.quantity;
      closingStockUnits += p.quantity;
      closingStockValue += itemStockVal;

      const existingCat = categoryTotals.get(p.category) || {
        category: p.category,
        stockValue: 0,
        units: 0,
      };
      existingCat.stockValue += itemStockVal;
      existingCat.units += p.quantity;
      categoryTotals.set(p.category, existingCat);
    }

    const availableBalance = calculateAvailableBalance({
      totalSales: allTimeSales,
      totalCustomerCredit,
      totalPurchasesPaid,
      totalCashExpenses,
      netCapitalCashIn,
    });
    const collectedSales = Math.round((allTimeSales - totalCustomerCredit) * 100) / 100;

    const monthlySeries = Array.from(monthlyMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-8);

    const topSellingProducts = Array.from(topProductMap.values())
      .sort((a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue)
      .slice(0, 8);

    return {
      kpis: {
        todaySales: Math.round(todaySales * 100) / 100,
        totalSales: Math.round(allTimeSales * 100) / 100,
        collectedSales,
        totalInvoices: allInvoices.length,
        totalPurchasedQty,
        totalSoldQty,
        closingStockUnits,
        closingStockValue: Math.round(closingStockValue * 100) / 100,
        totalPurchases: Math.round(allTimePurchases * 100) / 100,
        totalPurchasesPaid: Math.round(totalPurchasesPaid * 100) / 100,
        totalSupplierPayable: Math.round(totalSupplierPayable * 100) / 100,
        totalProfit: overallProfitSummary.netProfit,
        availableProfit: availableBalance,
        availablePurchase: availableBalance,
        availableBalance,
        grossProfit: overallProfitSummary.grossProfit,
        totalExpenses: Math.round(allTimeExpenses * 100) / 100,
        totalCashExpenses: Math.round(totalCashExpenses * 100) / 100,
        netCapitalCashIn: Math.round(netCapitalCashIn * 100) / 100,
        setupInvestmentTotal: Math.round(setupInvestmentTotal * 100) / 100,
        pendingPartnerCapital: partnerSummary.totals.pendingPayable,
        totalPartnerTarget: partnerSummary.totals.targetCapital,
        totalPartnerContributed: partnerSummary.totals.netContributed,
        overallNetProfit: overallProfitSummary.netProfit,
        totalProducts: allProducts.length,
        lowStockCount: lowStockProducts.length,
        expiryAlertCount: expiryAlertProducts.length,
        totalCustomers: allCustomers.length,
        totalCustomerCredit: Math.round(totalCustomerCredit * 100) / 100,
        udhaarCustomersCount,
      },
      chartSeries: Array.from(dailyMap.values()),
      monthlySeries,
      topSellingProducts,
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
          .orderBy(desc(invoices.createdAt), desc(invoices.id))
      : await db.select().from(invoices).orderBy(desc(invoices.createdAt), desc(invoices.id));

    const filteredExpenses =
      fromDate && toDate
        ? await db
            .select()
            .from(expenses)
            .where(
              and(gte(expenses.expenseDate, fromDate), lte(expenses.expenseDate, toDate))
            )
            .orderBy(desc(expenses.expenseDate), desc(expenses.id))
        : await db
            .select()
            .from(expenses)
            .orderBy(desc(expenses.expenseDate), desc(expenses.id));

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
        string,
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
        const mapKey =
          it.productId !== null
            ? String(it.productId)
            : `deleted:${it.barcode || it.productName}`;
        const cur = byProduct.get(mapKey) || {
          productId: it.productId ?? 0,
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
        byProduct.set(mapKey, cur);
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
      allCapitalEntries,
      allPartnerTransfers,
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
      db.select().from(capitalEntries),
      db.select().from(partnerTransfers),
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
        capitalEntries: allCapitalEntries,
        partnerTransfers: allPartnerTransfers,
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
        tx
          .select({
            id: products.id,
            barcode: products.barcode,
            name: products.name,
            category: products.category,
          })
          .from(products),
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

      const barcodeToId = new Map(
        existingProducts
          .filter((p) => p.barcode.trim() !== '')
          .map((p) => [p.barcode.trim(), p.id])
      );
      const productNameKeyToId = new Map(
        existingProducts.map((p) => [
          `${p.name.trim().toLowerCase()}::${p.category.trim().toLowerCase()}`,
          p.id,
        ])
      );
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
        const prodName = String(p.name || '').trim();
        const prodCategory = String(p.category || 'Other Supplements').trim();
        if (!prodName) continue;
        const nameKey = `${prodName.toLowerCase()}::${prodCategory.toLowerCase()}`;
        const existingId = barcode
          ? barcodeToId.get(barcode)
          : productNameKeyToId.get(nameKey);
        if (existingId) {
          if (typeof p.id === 'number') productMap.set(p.id, existingId);
          summary.skippedDuplicates++;
          continue;
        }
        const [inserted] = await tx
          .insert(products)
          .values({
            name: prodName,
            brand: String(p.brand || '').trim(),
            category: prodCategory,
            imageUrl: '',
            purchasePrice: toMoneyStr(toNum(p.purchasePrice)),
            sellingPrice: toMoneyStr(toNum(p.sellingPrice)),
            mrp: toMoneyStr(toNum(p.mrp)),
            quantity: Math.max(0, Math.round(Number(p.quantity) || 0)),
            lowStockThreshold: Math.max(0, Math.round(Number(p.lowStockThreshold ?? 5) || 5)),
            barcode,
            expiryDate: String(p.expiryDate || ''),
            batchNumber: String(p.batchNumber || ''),
            gstRate: toMoneyStr(toNum(p.gstRate ?? 0)),
            createdAt: parseSafeDate(p.createdAt),
            updatedAt: parseSafeDate(p.updatedAt),
          })
          .returning({ id: products.id });

        if (barcode) barcodeToId.set(barcode, inserted.id);
        productNameKeyToId.set(nameKey, inserted.id);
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
            customerType: c.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail',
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
            entryType: String(po.entryType || 'paid'),
            notes: String(po.notes || ''),
            actorName: String(po.actorName || ''),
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
        const mappedProductId =
          typeof pi.productId === 'number'
            ? (productMap.get(pi.productId) ?? null)
            : null;
        if (!mappedPurchaseId) continue;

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
      let maxRestoredSeq = 0;
      for (const inv of tables.invoices) {
        const invoiceNumber = String(inv.invoiceNumber || '').trim();
        if (!invoiceNumber) continue;
        const seqMatch = /^(?:PG-[0-9]{8}-)?([0-9]+)$/.exec(invoiceNumber);
        if (seqMatch) {
          const parsedSeq = Number(seqMatch[1]);
          if (Number.isFinite(parsedSeq) && parsedSeq > maxRestoredSeq) {
            maxRestoredSeq = Math.floor(parsedSeq);
          }
        }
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
            customerAddress: String(inv.customerAddress || ''),
            customerType: inv.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail',
            gstType: String(inv.gstType || 'CGST_SGST'),
            subtotal: toMoneyStr(toNum(inv.subtotal)),
            discountAmount: toMoneyStr(toNum(inv.discountAmount)),
            cgstAmount: toMoneyStr(toNum(inv.cgstAmount)),
            sgstAmount: toMoneyStr(toNum(inv.sgstAmount)),
            igstAmount: toMoneyStr(toNum(inv.igstAmount)),
            totalTax: toMoneyStr(toNum(inv.totalTax)),
            roundOffAmount: toMoneyStr(toNum(inv.roundOffAmount ?? 0)),
            totalAmount: toMoneyStr(toNum(inv.totalAmount)),
            totalCost: toMoneyStr(toNum(inv.totalCost)),
            paidAmount: toMoneyStr(toNum(inv.paidAmount)),
            splitCashAmount: toMoneyStr(toNum(inv.splitCashAmount ?? 0)),
            splitUpiAmount: toMoneyStr(toNum(inv.splitUpiAmount ?? 0)),
            balanceDue: toMoneyStr(toNum(inv.balanceDue)),
            paymentMethod: String(inv.paymentMethod || 'Cash'),
            createdByUid: String(inv.createdByUid || ''),
            actorName: String(inv.actorName || ''),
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

      if (maxRestoredSeq > 0) {
        const [{ maxExistingSeq }] = await tx
          .select({
            maxExistingSeq: sql<number>`COALESCE(MAX(CASE WHEN ${invoices.invoiceNumber} ~ '^(PG-[0-9]{8}-)?[0-9]+$' THEN (SUBSTRING(${invoices.invoiceNumber} FROM '([0-9]+)$'))::bigint ELSE 0 END), 0)::int`,
          })
          .from(invoices);
        const [counterRow] = await tx
          .select()
          .from(storeCounters)
          .where(eq(storeCounters.key, 'invoice_seq'))
          .limit(1);
        const syncedSeq = Math.max(
          counterRow ? Number(counterRow.value) || 0 : 0,
          Number(maxExistingSeq) || 0,
          maxRestoredSeq
        );
        if (syncedSeq > 0) {
          await tx
            .insert(storeCounters)
            .values({ key: 'invoice_seq', value: syncedSeq })
            .onConflictDoUpdate({
              target: storeCounters.key,
              set: { value: syncedSeq },
            });
        }
      }

      for (const ii of tables.invoiceItems) {
        if (!newlyRestoredInvoiceOldIds.has(ii.invoiceId)) continue;
        const mappedInvoiceId = invoiceMap.get(ii.invoiceId);
        const mappedProductId =
          typeof ii.productId === 'number'
            ? (productMap.get(ii.productId) ?? null)
            : null;
        if (!mappedInvoiceId) continue;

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
          itemTag: String(ii.itemTag || 'normal'),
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
          paidBy: String(ex.paidBy || 'Store'),
          notes: String(ex.notes || ''),
          createdByUid: String(ex.createdByUid || ''),
          actorName: String(ex.actorName || ''),
          createdAt: parseSafeDate(ex.createdAt),
        });
        expenseKeys.add(key);
        summary.expensesRestored++;
      }

      // 9. Capital Entries
      if (Array.isArray(tables.capitalEntries) && tables.capitalEntries.length > 0) {
        const existingCap = await tx.select().from(capitalEntries);
        const capKeys = new Set(
          existingCap.map(
            (c) =>
              `${c.title.trim()}::${c.partnerName.trim()}::${c.entryType}::${toMoneyStr(toNum(c.amount))}::${c.entryDate}`
          )
        );
        let capitalRestored = 0;
        for (const cap of tables.capitalEntries) {
          const title = String(cap.title || '').trim();
          if (!title) continue;
          const partnerName = String(cap.partnerName || 'Store Capital').trim();
          const entryType = String(cap.entryType || 'cash_in');
          const amountStr = toMoneyStr(toNum(cap.amount));
          const entryDate = String(cap.entryDate || new Date().toISOString().slice(0, 10));
          const key = `${title}::${partnerName}::${entryType}::${amountStr}::${entryDate}`;
          if (capKeys.has(key)) {
            summary.skippedDuplicates++;
            continue;
          }
          await tx.insert(capitalEntries).values({
            title,
            partnerName,
            entryType,
            amount: amountStr,
            entryDate,
            notes: String(cap.notes || ''),
            createdByUid: String(cap.createdByUid || ''),
            actorName: String(cap.actorName || ''),
            createdAt: parseSafeDate(cap.createdAt),
          });
          capKeys.add(key);
          capitalRestored++;
        }
        summary.capitalRestored = capitalRestored;
      }

      // 10. Partner Transfers
      if (Array.isArray(tables.partnerTransfers) && tables.partnerTransfers.length > 0) {
        const existingTr = await tx.select().from(partnerTransfers);
        const trKeys = new Set(
          existingTr.map(
            (t) =>
              `${t.fromPartner.trim()}::${t.toPartner.trim()}::${toMoneyStr(toNum(t.amount))}::${t.transferDate}`
          )
        );
        let transfersRestored = 0;
        for (const tr of tables.partnerTransfers) {
          const fromPartner = String(tr.fromPartner || '').trim();
          const toPartner = String(tr.toPartner || '').trim();
          if (!fromPartner || !toPartner) continue;
          const amountStr = toMoneyStr(toNum(tr.amount));
          const transferDate = String(tr.transferDate || new Date().toISOString().slice(0, 10));
          const key = `${fromPartner}::${toPartner}::${amountStr}::${transferDate}`;
          if (trKeys.has(key)) {
            summary.skippedDuplicates++;
            continue;
          }
          await tx.insert(partnerTransfers).values({
            fromPartner,
            toPartner,
            amount: amountStr,
            transferDate,
            notes: String(tr.notes || ''),
            createdByUid: String(tr.createdByUid || ''),
            actorName: String(tr.actorName || ''),
            createdAt: parseSafeDate(tr.createdAt),
          });
          trKeys.add(key);
          transfersRestored++;
        }
        summary.transfersRestored = transfersRestored;
      }

      return summary;
    });
  } catch (err) {
    if (err instanceof BusinessError) throw err;
    console.error('Failed to restore database backup:', err);
    throw new Error('Failed to restore database backup.', { cause: err });
  }
}

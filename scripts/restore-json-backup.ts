import fs from 'fs';
import path from 'path';
import { sql, eq } from 'drizzle-orm';
import { db, pool } from '../src/db/index.ts';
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
} from '../src/db/schema.ts';

async function main() {
  const backupPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/powergain-backup-2026-12-08_76184d48.json'
  );
  const raw = fs.readFileSync(backupPath, 'utf8');
  const backup = JSON.parse(raw);
  const t = backup.tables;

  const existingUsers = await db.select().from(users);
  console.log(
    'Existing DB users preserved:',
    existingUsers.map((u) => ({
      id: u.id,
      uid: u.uid,
      username: u.username,
      hasHash: Boolean(u.passwordHash),
    }))
  );

  await db.transaction(async (tx) => {
    // 1. Delete existing store data in FK-safe order (preserving users table & password hashes)
    await tx.delete(invoiceItems);
    await tx.delete(invoices);
    await tx.delete(customerPayments);
    await tx.delete(customers);
    await tx.delete(purchaseItems);
    await tx.delete(purchases);
    await tx.delete(supplierPayments);
    await tx.delete(suppliers);
    await tx.delete(products);
    await tx.delete(expenses);
    await tx.delete(capitalEntries);
    await tx.delete(partnerTransfers);
    await tx.delete(storeCounters);

    // 2. Ensure backup users exist without overwriting passwordHash
    for (const u of t.users || []) {
      const [found] = await tx
        .select()
        .from(users)
        .where(eq(users.uid, u.uid))
        .limit(1);
      if (!found) {
        await tx.insert(users).values({
          id: u.id,
          uid: u.uid,
          email: u.email,
          username: u.username,
          name: u.name,
          role: u.role,
          isActive: u.isActive ?? true,
          createdAt: new Date(u.createdAt),
        });
      }
    }

    // 3. Insert products
    if (t.products?.length) {
      await tx.insert(products).values(
        t.products.map((p: any) => ({
          id: p.id,
          name: p.name,
          brand: p.brand || '',
          category: p.category || 'Other Supplements',
          imageUrl: p.imageUrl || '',
          purchasePrice: String(p.purchasePrice ?? '0.00'),
          sellingPrice: String(p.sellingPrice ?? '0.00'),
          mrp: String(p.mrp ?? '0.00'),
          quantity: Number(p.quantity ?? 0),
          lowStockThreshold: Number(p.lowStockThreshold ?? 5),
          barcode: p.barcode || '',
          expiryDate: p.expiryDate || '',
          batchNumber: p.batchNumber || '',
          gstRate: String(p.gstRate ?? '0.00'),
          createdAt: new Date(p.createdAt),
          updatedAt: new Date(p.updatedAt || p.createdAt),
        }))
      );
    }

    // 4. Insert customers & customerPayments
    if (t.customers?.length) {
      await tx.insert(customers).values(
        t.customers.map((c: any) => ({
          id: c.id,
          name: c.name,
          mobile: c.mobile,
          address: c.address || '',
          customerType: c.customerType || 'Retail',
          totalPurchases: String(c.totalPurchases ?? '0.00'),
          outstandingBalance: String(c.outstandingBalance ?? '0.00'),
          createdAt: new Date(c.createdAt),
        }))
      );
    }

    if (t.customerPayments?.length) {
      await tx.insert(customerPayments).values(
        t.customerPayments.map((cp: any) => ({
          id: cp.id,
          customerId: cp.customerId,
          amount: String(cp.amount ?? '0.00'),
          paymentMethod: cp.paymentMethod || 'Cash',
          notes: cp.notes || '',
          paymentDate: cp.paymentDate,
          createdAt: new Date(cp.createdAt),
        }))
      );
    }

    // 5. Insert suppliers, purchases, purchaseItems, supplierPayments
    if (t.suppliers?.length) {
      await tx.insert(suppliers).values(
        t.suppliers.map((s: any) => ({
          id: s.id,
          name: s.name,
          contactPerson: s.contactPerson || '',
          mobile: s.mobile || '',
          email: s.email || '',
          gstin: s.gstin || '',
          address: s.address || '',
          totalPurchased: String(s.totalPurchased ?? '0.00'),
          totalPaid: String(s.totalPaid ?? '0.00'),
          balancePayable: String(s.balancePayable ?? '0.00'),
          createdAt: new Date(s.createdAt),
        }))
      );
    }

    if (t.purchases?.length) {
      await tx.insert(purchases).values(
        t.purchases.map((po: any) => ({
          id: po.id,
          purchaseNumber: po.purchaseNumber,
          supplierId: po.supplierId,
          supplierName: po.supplierName,
          supplierInvoiceNo: po.supplierInvoiceNo || '',
          purchaseDate: po.purchaseDate,
          totalAmount: String(po.totalAmount ?? '0.00'),
          paidAmount: String(po.paidAmount ?? '0.00'),
          paymentStatus: po.paymentStatus || 'Paid',
          entryType: po.entryType || 'paid',
          notes: po.notes || '',
          actorName: po.actorName || 'Aman Sai',
          createdAt: new Date(po.createdAt),
        }))
      );
    }

    if (t.purchaseItems?.length) {
      await tx.insert(purchaseItems).values(
        t.purchaseItems.map((pi: any) => ({
          id: pi.id,
          purchaseId: pi.purchaseId,
          productId: pi.productId,
          productName: pi.productName,
          quantity: Number(pi.quantity),
          unitCost: String(pi.unitCost ?? '0.00'),
          batchNumber: pi.batchNumber || '',
          expiryDate: pi.expiryDate || '',
          lineTotal: String(pi.lineTotal ?? '0.00'),
        }))
      );
    }

    if (t.supplierPayments?.length) {
      await tx.insert(supplierPayments).values(
        t.supplierPayments.map((sp: any) => ({
          id: sp.id,
          supplierId: sp.supplierId,
          purchaseId: sp.purchaseId ?? null,
          amount: String(sp.amount ?? '0.00'),
          paymentMethod: sp.paymentMethod || 'Bank Transfer',
          notes: sp.notes || '',
          paymentDate: sp.paymentDate,
          createdAt: new Date(sp.createdAt),
        }))
      );
    }

    // 6. Insert invoices & invoiceItems
    if (t.invoices?.length) {
      await tx.insert(invoices).values(
        t.invoices.map((inv: any) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          customerId: inv.customerId ?? null,
          customerName: inv.customerName,
          customerMobile: inv.customerMobile || '',
          customerAddress: inv.customerAddress || '',
          customerType: inv.customerType || 'Retail',
          gstType: inv.gstType || 'CGST_SGST',
          subtotal: String(inv.subtotal ?? '0.00'),
          discountAmount: String(inv.discountAmount ?? '0.00'),
          cgstAmount: String(inv.cgstAmount ?? '0.00'),
          sgstAmount: String(inv.sgstAmount ?? '0.00'),
          igstAmount: String(inv.igstAmount ?? '0.00'),
          totalTax: String(inv.totalTax ?? '0.00'),
          roundOffAmount: String(inv.roundOffAmount ?? '0.00'),
          totalAmount: String(inv.totalAmount ?? '0.00'),
          totalCost: String(inv.totalCost ?? '0.00'),
          paidAmount: String(inv.paidAmount ?? '0.00'),
          splitCashAmount: String(inv.splitCashAmount ?? '0.00'),
          splitUpiAmount: String(inv.splitUpiAmount ?? '0.00'),
          balanceDue: String(inv.balanceDue ?? '0.00'),
          paymentMethod: inv.paymentMethod || 'Cash',
          createdByUid: inv.createdByUid || 'seed-backup',
          actorName: inv.actorName || 'Aman Sai',
          createdAt: new Date(inv.createdAt),
        }))
      );
    }

    if (t.invoiceItems?.length) {
      await tx.insert(invoiceItems).values(
        t.invoiceItems.map((ii: any) => ({
          id: ii.id,
          invoiceId: ii.invoiceId,
          productId: ii.productId ?? null,
          productName: ii.productName,
          barcode: ii.barcode || '',
          quantity: Number(ii.quantity),
          unitPrice: String(ii.unitPrice ?? '0.00'),
          purchasePrice: String(ii.purchasePrice ?? '0.00'),
          gstRate: String(ii.gstRate ?? '0.00'),
          taxableAmount: String(ii.taxableAmount ?? '0.00'),
          taxAmount: String(ii.taxAmount ?? '0.00'),
          lineTotal: String(ii.lineTotal ?? '0.00'),
          itemTag: ii.itemTag || 'normal',
        }))
      );
    }

    // 7. Insert expenses, capitalEntries, partnerTransfers
    if (t.expenses?.length) {
      await tx.insert(expenses).values(
        t.expenses.map((e: any) => ({
          id: e.id,
          title: e.title,
          category: e.category,
          amount: String(e.amount ?? '0.00'),
          expenseDate: e.expenseDate,
          paymentMethod: e.paymentMethod || 'Cash',
          paidBy: e.paidBy || 'Store',
          notes: e.notes || '',
          createdByUid: e.createdByUid || '',
          actorName: e.actorName || 'Aman Sai',
          createdAt: new Date(e.createdAt),
        }))
      );
    }

    if (t.capitalEntries?.length) {
      await tx.insert(capitalEntries).values(
        t.capitalEntries.map((c: any) => ({
          id: c.id,
          title: c.title,
          partnerName: c.partnerName || 'Store Capital',
          entryType: c.entryType || 'cash_in',
          amount: String(c.amount ?? '0.00'),
          entryDate: c.entryDate,
          notes: c.notes || '',
          createdByUid: c.createdByUid || '',
          actorName: c.actorName || 'Aman Sai',
          createdAt: new Date(c.createdAt),
        }))
      );
    }

    if (t.partnerTransfers?.length) {
      await tx.insert(partnerTransfers).values(
        t.partnerTransfers.map((tr: any) => ({
          id: tr.id,
          fromPartner: tr.fromPartner,
          toPartner: tr.toPartner,
          amount: String(tr.amount ?? '0.00'),
          transferDate: tr.transferDate,
          notes: tr.notes || '',
          createdByUid: tr.createdByUid || '',
          actorName: tr.actorName || 'Aman Sai',
          createdAt: new Date(tr.createdAt),
        }))
      );
    }

    // 8. Reset serial sequences for every table
    const serialTables = [
      'users',
      'products',
      'customers',
      'customer_payments',
      'invoices',
      'invoice_items',
      'suppliers',
      'purchases',
      'purchase_items',
      'supplier_payments',
      'expenses',
      'capital_entries',
      'partner_transfers',
    ];
    for (const tbl of serialTables) {
      await tx.execute(
        sql.raw(
          `SELECT setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM "${tbl}"), 1), true)`
        )
      );
    }

    // 9. Update storeCounters
    const maxInvSeq = (t.invoices || []).reduce((max: number, inv: any) => {
      const m = String(inv.invoiceNumber || '').match(/(\d+)$/);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    const maxPoSeq = (t.purchases || []).reduce((max: number, po: any) => {
      const m = String(po.purchaseNumber || '').match(/(\d+)$/);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);

    await tx
      .insert(storeCounters)
      .values([
        { key: 'invoice_seq', value: maxInvSeq },
        { key: 'purchase_seq', value: maxPoSeq },
      ])
      .onConflictDoUpdate({
        target: storeCounters.key,
        set: { value: sql`EXCLUDED.value` },
      });
  });

  console.log('JSON Backup restore completed successfully.');
}

main()
  .catch((err) => {
    console.error('Restore failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });

import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { users } from './src/db/schema.ts';
import {
  BusinessError,
  bulkImportCustomers,
  bulkImportProducts,
  createCapitalEntry,
  createCustomer,
  createExpense,
  createPartnerTransfer,
  createPosInvoice,
  createProduct,
  createPurchase,
  createSupplier,
  deleteCapitalEntry,
  deleteCustomer,
  deleteExpense,
  deleteInvoice,
  deletePartnerTransfer,
  deleteProduct,
  deletePurchase,
  deleteSupplier,
  exportFullBackup,
  generateReportData,
  getCustomerLedger,
  getDashboardData,
  getInvoiceById,
  getPartnerLedgerSummary,
  listCapitalEntries,
  listCustomers,
  listExpenses,
  listInvoices,
  listProducts,
  listPurchases,
  listSuppliers,
  recordCustomerPayment,
  recordSupplierPayment,
  restoreFullBackup,
  updateCapitalEntry,
  updateCustomer,
  updateExpense,
  updateInvoice,
  updatePartnerTransfer,
  updateProduct,
  updatePurchase,
  updateSupplier,
} from './src/db/repository.ts';
import {
  type AuthRequest,
  hashPassword,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyPassword,
} from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

function handleError(res: Response, err: unknown, fallbackMessage: string) {
  if (err instanceof BusinessError) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  return res.status(500).json({ error: message || fallbackMessage });
}

const VALID_ACTORS = new Set(['Aman Sai', 'Bicky', 'Dharmendra', 'Abhinash']);

function getActorName(req: AuthRequest): string {
  const raw = req.headers['x-store-actor'];
  const actor = Array.isArray(raw) ? raw[0] : raw;
  if (typeof actor === 'string' && VALID_ACTORS.has(actor.trim())) {
    return actor.trim();
  }
  return req.authUser?.name || 'Aman Sai';
}

// ==========================================
// HEALTH & AUTHENTICATION ROUTES
// ==========================================

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'powergain-supplements-store' });
});

app.get('/api/auth/status', async (_req: Request, res: Response) => {
  try {
    const localAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), isNotNull(users.passwordHash)))
      .limit(1);

    res.json({
      hasClaimedAdmin: localAdmins.length > 0,
    });
  } catch (err) {
    handleError(res, err, 'Failed to check store setup status.');
  }
});

app.post('/api/auth/claim-admin', async (req: Request, res: Response) => {
  try {
    const { username, password, name, email } = req.body || {};
    if (
      typeof username !== 'string' ||
      username.trim().length < 3 ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      return res.status(400).json({
        error: 'Username (min 3 characters) and password (min 6 characters) are required.',
      });
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanName = typeof name === 'string' && name.trim() ? name.trim() : 'Store Admin';
    const cleanEmail =
      typeof email === 'string' && email.trim()
        ? email.trim().toLowerCase()
        : `${cleanUsername}@powergain.local`;

    const createdAdmin = await db.transaction(async (tx) => {
      const existingAdmins = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'admin'), isNotNull(users.passwordHash)))
        .limit(1);

      if (existingAdmins.length > 0) {
        throw new BusinessError(
          'Store admin account is already claimed. Please sign in with your credentials.',
          409
        );
      }

      const [inserted] = await tx
        .insert(users)
        .values({
          uid: `local:${cleanUsername}`,
          username: cleanUsername,
          email: cleanEmail,
          name: cleanName,
          role: 'admin',
          passwordHash: hashPassword(password),
          isActive: true,
        })
        .returning();

      return inserted;
    });

    const token = signSessionToken(createdAdmin.uid, createdAdmin.role);

    res.status(201).json({
      token,
      user: {
        id: createdAdmin.id,
        uid: createdAdmin.uid,
        email: createdAdmin.email,
        username: createdAdmin.username,
        name: createdAdmin.name,
        role: 'admin',
      },
    });
  } catch (err) {
    handleError(res, err, 'Failed to claim store admin account.');
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body || {};
    if (
      typeof username !== 'string' ||
      !username.trim() ||
      typeof password !== 'string' ||
      !password
    ) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const found = await db
      .select()
      .from(users)
      .where(eq(users.username, cleanUsername))
      .limit(1);

    if (found.length === 0 || !found[0].passwordHash) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const user = found[0];
    if (!verifyPassword(password, user.passwordHash!)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated by an admin.' });
    }

    const token = signSessionToken(user.uid, user.role);

    res.json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        username: user.username,
        name: user.name,
        role: user.role === 'admin' ? 'admin' : 'staff',
      },
    });
  } catch (err) {
    handleError(res, err, 'Login failed.');
  }
});

app.post('/api/auth/firebase', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json({ user: req.authUser });
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json({ user: req.authUser });
});

// ==========================================
// ADMIN STAFF & ROLE MANAGEMENT
// ==========================================

app.get('/api/users', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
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
      .from(users)
      .orderBy(desc(users.id));
    res.json(rows);
  } catch (err) {
    handleError(res, err, 'Failed to list store users.');
  }
});

app.post('/api/users', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { username, password, name, email, role } = req.body || {};
    if (
      typeof username !== 'string' ||
      username.trim().length < 3 ||
      typeof password !== 'string' ||
      password.length < 6 ||
      typeof name !== 'string' ||
      !name.trim()
    ) {
      return res.status(400).json({
        error: 'Name, username (min 3 chars), and password (min 6 chars) are required.',
      });
    }

    const cleanUsername = username.trim().toLowerCase();
    const assignedRole = role === 'admin' ? 'admin' : 'staff';
    const cleanEmail =
      typeof email === 'string' && email.trim()
        ? email.trim().toLowerCase()
        : `${cleanUsername}@powergain.local`;

    const [created] = await db
      .insert(users)
      .values({
        uid: `local:${cleanUsername}`,
        username: cleanUsername,
        email: cleanEmail,
        name: name.trim(),
        role: assignedRole,
        passwordHash: hashPassword(password),
        isActive: true,
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        username: users.username,
        name: users.name,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    res.status(201).json(created);
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      return res.status(409).json({ error: 'Username already exists.' });
    }
    handleError(res, err, 'Failed to create staff user.');
  }
});

app.patch('/api/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    const { role, isActive } = req.body || {};
    const updateData: Record<string, unknown> = {};
    if (role === 'admin' || role === 'staff') updateData.role = role;
    if (typeof isActive === 'boolean') updateData.isActive = isActive;

    const [updated] = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        username: users.username,
        name: users.name,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    if (!updated) return res.status(404).json({ error: 'User not found.' });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update user.');
  }
});

// ==========================================
// DASHBOARD
// ==========================================

app.get('/api/dashboard', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const data = await getDashboardData();
    res.json(data);
  } catch (err) {
    handleError(res, err, 'Failed to load dashboard.');
  }
});

// ==========================================
// PRODUCTS & INVENTORY
// ==========================================

app.get('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const rows = await listProducts(search, category);
    res.json(rows);
  } catch (err) {
    handleError(res, err, 'Failed to load products.');
  }
});

app.get('/api/inventory/alerts', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const all = await listProducts();
    const lowStock = all.filter((p) => p.alerts.isLowStock || p.alerts.isOutOfStock);
    const expiryAlerts = all.filter((p) => p.alerts.isExpired || p.alerts.isNearExpiry);
    res.json({ lowStock, expiryAlerts });
  } catch (err) {
    handleError(res, err, 'Failed to load inventory alerts.');
  }
});

app.post('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    const hasValidNum = (v: unknown) =>
      v !== undefined &&
      v !== null &&
      String(v).trim() !== '' &&
      Number.isFinite(Number(v)) &&
      Number(v) >= 0;

    if (!b.name || !String(b.name).trim()) {
      return res.status(400).json({ error: 'Product name is required.' });
    }
    if (!b.category || !String(b.category).trim()) {
      return res.status(400).json({ error: 'Category is required.' });
    }
    if (!hasValidNum(b.purchasePrice)) {
      return res.status(400).json({ error: 'Purchase price is required.' });
    }
    if (!hasValidNum(b.mrp)) {
      return res.status(400).json({ error: 'MRP is required.' });
    }
    if (!hasValidNum(b.quantity)) {
      return res.status(400).json({ error: 'Available quantity is required.' });
    }

    const sellingPrice =
      b.sellingPrice !== undefined && b.sellingPrice !== '' && Number.isFinite(Number(b.sellingPrice))
        ? Math.max(0, Number(b.sellingPrice))
        : 0;
    const purchasePrice = Math.max(0, Number(b.purchasePrice));
    const mrp = Math.max(0, Number(b.mrp));
    const quantity = Math.max(0, Math.floor(Number(b.quantity)));

    const created = await createProduct({
      name: String(b.name),
      brand: b.brand ? String(b.brand) : '',
      category: String(b.category).trim(),
      imageUrl: b.imageUrl ? String(b.imageUrl) : '',
      purchasePrice,
      sellingPrice,
      mrp,
      quantity,
      lowStockThreshold:
        b.lowStockThreshold !== undefined &&
        b.lowStockThreshold !== '' &&
        Number.isFinite(Number(b.lowStockThreshold))
          ? Math.max(1, Number(b.lowStockThreshold))
          : 5,
      barcode: b.barcode ? String(b.barcode) : '',
      expiryDate: b.expiryDate ? String(b.expiryDate) : '',
      batchNumber: b.batchNumber ? String(b.batchNumber) : '',
      gstRate:
        b.gstRate !== undefined && b.gstRate !== '' && Number.isFinite(Number(b.gstRate))
          ? Math.max(0, Number(b.gstRate))
          : 0,
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to create product.');
  }
});

app.post('/api/products/import', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows, mode } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'Provide at least one product row to import.' });
    }
    if (rows.length > 500) {
      return res.status(400).json({ error: 'Maximum 500 rows per import batch.' });
    }
    const cleanRows = rows.map((r: Record<string, unknown>) => {
      if (!r.name || !r.barcode) {
        throw new BusinessError('Each imported product must include name and barcode.', 400);
      }
      return {
        name: String(r.name),
        brand: String(r.brand || ''),
        category: String(r.category || 'Other Supplements'),
        purchasePrice: Number(r.purchasePrice ?? 0),
        sellingPrice: Number(r.sellingPrice ?? 0),
        mrp: Number(r.mrp ?? r.sellingPrice ?? 0),
        quantity: Number(r.quantity ?? 0),
        lowStockThreshold: Number(r.lowStockThreshold ?? 5),
        barcode: String(r.barcode),
        expiryDate: String(r.expiryDate || ''),
        batchNumber: String(r.batchNumber || ''),
        gstRate: Number(r.gstRate ?? 0),
      };
    });
    const result = await bulkImportProducts(cleanRows, mode === 'skip' ? 'skip' : 'upsert');
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err, 'Failed to import products.');
  }
});

app.put('/api/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }
    const b = req.body || {};
    const updated = await updateProduct(id, {
      name: b.name !== undefined ? String(b.name) : undefined,
      brand: b.brand !== undefined ? String(b.brand) : undefined,
      category: b.category !== undefined ? String(b.category) : undefined,
      imageUrl: b.imageUrl !== undefined ? String(b.imageUrl) : undefined,
      purchasePrice: b.purchasePrice !== undefined ? Number(b.purchasePrice) : undefined,
      sellingPrice: b.sellingPrice !== undefined ? Number(b.sellingPrice) : undefined,
      mrp: b.mrp !== undefined ? Number(b.mrp) : undefined,
      quantity: b.quantity !== undefined ? Number(b.quantity) : undefined,
      lowStockThreshold:
        b.lowStockThreshold !== undefined ? Number(b.lowStockThreshold) : undefined,
      barcode: b.barcode !== undefined ? String(b.barcode) : undefined,
      expiryDate: b.expiryDate !== undefined ? String(b.expiryDate) : undefined,
      batchNumber: b.batchNumber !== undefined ? String(b.batchNumber) : undefined,
      gstRate: b.gstRate !== undefined ? Number(b.gstRate) : undefined,
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update product.');
  }
});

app.delete(
  '/api/products/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid product ID.' });
      }
      const deleted = await deleteProduct(id);
      res.json({ deleted });
    } catch (err) {
      handleError(res, err, 'Failed to delete product.');
    }
  }
);

// ==========================================
// CUSTOMERS
// ==========================================

app.get('/api/customers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.json(await listCustomers(search));
  } catch (err) {
    handleError(res, err, 'Failed to load customers.');
  }
});

app.post('/api/customers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { name, mobile, address, customerType } = req.body || {};
    if (!name || !mobile) {
      return res.status(400).json({ error: 'Customer name and mobile number are required.' });
    }
    const created = await createCustomer({
      name: String(name),
      mobile: String(mobile),
      address: address ? String(address) : '',
      customerType: customerType ? String(customerType) : 'Retail',
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to create customer.');
  }
});

app.post('/api/customers/import', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows, mode } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'Provide at least one customer row to import.' });
    }
    if (rows.length > 500) {
      return res.status(400).json({ error: 'Maximum 500 rows per import batch.' });
    }
    const cleanRows = rows.map((r: Record<string, unknown>) => {
      if (!r.name || !r.mobile) {
        throw new BusinessError('Each imported customer must include name and mobile.', 400);
      }
      return {
        name: String(r.name),
        mobile: String(r.mobile),
        address: String(r.address || ''),
        outstandingBalance: Number(r.outstandingBalance ?? 0),
      };
    });
    const result = await bulkImportCustomers(cleanRows, mode === 'skip' ? 'skip' : 'upsert');
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err, 'Failed to import customers.');
  }
});

app.put('/api/customers/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }
    const { name, mobile, address, customerType, outstandingBalance } = req.body || {};
    const updated = await updateCustomer(id, {
      name: name !== undefined ? String(name) : undefined,
      mobile: mobile !== undefined ? String(mobile) : undefined,
      address: address !== undefined ? String(address) : undefined,
      customerType: customerType !== undefined ? String(customerType) : undefined,
      outstandingBalance:
        outstandingBalance !== undefined && outstandingBalance !== ''
          ? Number(outstandingBalance)
          : undefined,
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update customer.');
  }
});

app.delete(
  '/api/customers/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid customer ID.' });
      }
      const deleted = await deleteCustomer(id);
      res.json({ deleted });
    } catch (err) {
      handleError(res, err, 'Failed to delete customer.');
    }
  }
);

app.get('/api/customers/:id/ledger', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }
    res.json(await getCustomerLedger(id));
  } catch (err) {
    handleError(res, err, 'Failed to load customer ledger.');
  }
});

app.post('/api/customers/:id/payments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }
    const { amount, paymentMethod, notes } = req.body || {};
    const result = await recordCustomerPayment({
      customerId: id,
      amount: Number(amount),
      paymentMethod: String(paymentMethod || 'Cash'),
      notes: notes ? String(notes) : '',
    });
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err, 'Failed to record payment.');
  }
});

// ==========================================
// BILLING & SALES INVOICES
// ==========================================

app.get('/api/invoices', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const limit = req.query.limit ? Math.min(2000, Math.max(1, Number(req.query.limit))) : 50;
    res.json(await listInvoices(limit));
  } catch (err) {
    handleError(res, err, 'Failed to load invoices.');
  }
});

app.get('/api/invoices/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid invoice ID.' });
    }
    res.json(await getInvoiceById(id));
  } catch (err) {
    handleError(res, err, 'Failed to fetch invoice.');
  }
});

app.post('/api/invoices', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!Array.isArray(b.items) || b.items.length === 0) {
      return res.status(400).json({ error: 'Invoice must contain at least one item.' });
    }
    const created = await createPosInvoice({
      customerId: b.customerId ? Number(b.customerId) : null,
      customerName: String(b.customerName || 'Walk-in Customer'),
      customerMobile: b.customerMobile ? String(b.customerMobile) : '',
      customerAddress: b.customerAddress ? String(b.customerAddress) : '',
      customerType: b.customerType ? String(b.customerType) : 'Retail',
      gstType: b.gstType === 'IGST' ? 'IGST' : 'CGST_SGST',
      nonGst: Boolean(b.nonGst),
      discountInput: Number(b.discountInput ?? 0),
      discountMode: b.discountMode === 'flat' ? 'flat' : 'percent',
      applyRoundOff: Boolean(b.applyRoundOff),
      paymentMethod: String(b.paymentMethod || 'Cash'),
      paidAmount: b.paidAmount !== undefined ? Number(b.paidAmount) : undefined,
      splitCashAmount:
        b.splitCashAmount !== undefined ? Number(b.splitCashAmount) : undefined,
      splitUpiAmount:
        b.splitUpiAmount !== undefined ? Number(b.splitUpiAmount) : undefined,
      invoiceDate: typeof b.invoiceDate === 'string' ? b.invoiceDate : undefined,
      items: b.items.map(
        (it: {
          productId: number;
          quantity: number;
          unitPrice?: number;
          itemTag?: 'normal' | 'foc' | 'return' | 'damage';
        }) => ({
          productId: Number(it.productId),
          quantity: Number(it.quantity),
          unitPrice:
            it.unitPrice !== undefined && it.unitPrice !== null
              ? Number(it.unitPrice)
              : undefined,
          itemTag: it.itemTag,
        })
      ),
      createdByUid: req.authUser?.uid || 'unknown',
      actorName: getActorName(req),
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to complete billing.');
  }
});

app.put('/api/invoices/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid invoice ID.' });
    }
    const b = req.body || {};
    if (!Array.isArray(b.items) || b.items.length === 0) {
      return res.status(400).json({ error: 'Invoice must contain at least one item.' });
    }
    const updated = await updateInvoice(id, {
      customerId: b.customerId !== undefined ? (b.customerId ? Number(b.customerId) : null) : undefined,
      customerName: b.customerName !== undefined ? String(b.customerName) : undefined,
      customerMobile: b.customerMobile !== undefined ? String(b.customerMobile) : undefined,
      customerAddress: b.customerAddress !== undefined ? String(b.customerAddress) : undefined,
      customerType: b.customerType !== undefined ? String(b.customerType) : undefined,
      gstType: b.gstType === 'IGST' ? 'IGST' : b.gstType === 'CGST_SGST' ? 'CGST_SGST' : undefined,
      nonGst: b.nonGst !== undefined ? Boolean(b.nonGst) : undefined,
      discountInput: b.discountInput !== undefined ? Number(b.discountInput) : undefined,
      discountMode: b.discountMode === 'percent' ? 'percent' : 'flat',
      applyRoundOff: b.applyRoundOff !== undefined ? Boolean(b.applyRoundOff) : undefined,
      paymentMethod: b.paymentMethod !== undefined ? String(b.paymentMethod) : undefined,
      paidAmount: b.paidAmount !== undefined ? Number(b.paidAmount) : undefined,
      splitCashAmount: b.splitCashAmount !== undefined ? Number(b.splitCashAmount) : undefined,
      splitUpiAmount: b.splitUpiAmount !== undefined ? Number(b.splitUpiAmount) : undefined,
      invoiceDate: b.invoiceDate !== undefined ? String(b.invoiceDate) : undefined,
      actorName: getActorName(req),
      items: b.items.map(
        (it: {
          productId: number;
          quantity: number;
          unitPrice?: number;
          purchasePrice?: number;
          itemTag?: 'normal' | 'foc' | 'return' | 'damage';
        }) => ({
          productId: Number(it.productId),
          quantity: Number(it.quantity),
          unitPrice:
            it.unitPrice !== undefined && it.unitPrice !== null
              ? Number(it.unitPrice)
              : undefined,
          purchasePrice:
            it.purchasePrice !== undefined && it.purchasePrice !== null
              ? Number(it.purchasePrice)
              : undefined,
          itemTag: it.itemTag,
        })
      ),
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update invoice.');
  }
});

app.delete(
  '/api/invoices/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid invoice ID.' });
      }
      const deleted = await deleteInvoice(id);
      res.json({ deleted });
    } catch (err) {
      handleError(res, err, 'Failed to delete invoice.');
    }
  }
);

// ==========================================
// SUPPLIERS & PURCHASES
// ==========================================

app.get('/api/suppliers', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    res.json(await listSuppliers());
  } catch (err) {
    handleError(res, err, 'Failed to load suppliers.');
  }
});

app.post('/api/suppliers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!b.name || !b.mobile) {
      return res.status(400).json({ error: 'Supplier name and mobile are required.' });
    }
    const created = await createSupplier({
      name: String(b.name),
      contactPerson: b.contactPerson ? String(b.contactPerson) : '',
      mobile: String(b.mobile),
      email: b.email ? String(b.email) : '',
      gstin: b.gstin ? String(b.gstin) : '',
      address: b.address ? String(b.address) : '',
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to add supplier.');
  }
});

app.put('/api/suppliers/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid supplier ID.' });
    }
    const b = req.body || {};
    const updated = await updateSupplier(id, {
      name: b.name !== undefined ? String(b.name) : undefined,
      contactPerson: b.contactPerson !== undefined ? String(b.contactPerson) : undefined,
      mobile: b.mobile !== undefined ? String(b.mobile) : undefined,
      email: b.email !== undefined ? String(b.email) : undefined,
      gstin: b.gstin !== undefined ? String(b.gstin) : undefined,
      address: b.address !== undefined ? String(b.address) : undefined,
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update supplier.');
  }
});

app.post('/api/suppliers/:id/payments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid supplier ID.' });
    }
    const { amount, paymentMethod, notes } = req.body || {};
    res.status(201).json(
      await recordSupplierPayment({
        supplierId: id,
        amount: Number(amount),
        paymentMethod: String(paymentMethod || 'Bank Transfer'),
        notes: notes ? String(notes) : '',
      })
    );
  } catch (err) {
    handleError(res, err, 'Failed to record supplier payment.');
  }
});

app.get('/api/purchases', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    res.json(await listPurchases());
  } catch (err) {
    handleError(res, err, 'Failed to load purchases.');
  }
});

app.post('/api/purchases', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!b.supplierId || !Array.isArray(b.items) || b.items.length === 0) {
      return res
        .status(400)
        .json({ error: 'Supplier and at least one purchase item are required.' });
    }
    const entryType =
      b.entryType === 'opening' || b.entryType === 'free' ? b.entryType : 'paid';
    const created = await createPurchase({
      supplierId: Number(b.supplierId),
      supplierInvoiceNo: b.supplierInvoiceNo ? String(b.supplierInvoiceNo) : '',
      purchaseDate: b.purchaseDate
        ? String(b.purchaseDate)
        : new Date().toISOString().slice(0, 10),
      paidAmount: Number(b.paidAmount ?? 0),
      entryType,
      notes: b.notes ? String(b.notes) : '',
      actorName: getActorName(req),
      items: b.items.map(
        (it: {
          productId: number;
          quantity: number;
          unitCost: number;
          batchNumber?: string;
          expiryDate?: string;
        }) => ({
          productId: Number(it.productId),
          quantity: Number(it.quantity),
          unitCost: Number(it.unitCost),
          batchNumber: it.batchNumber ? String(it.batchNumber) : undefined,
          expiryDate: it.expiryDate ? String(it.expiryDate) : undefined,
        })
      ),
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to record purchase.');
  }
});

app.put('/api/purchases/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid purchase ID.' });
    }
    const b = req.body || {};
    if (!b.supplierId || !Array.isArray(b.items) || b.items.length === 0) {
      return res
        .status(400)
        .json({ error: 'Supplier and at least one purchase item are required.' });
    }
    const entryType =
      b.entryType === 'opening' || b.entryType === 'free' ? b.entryType : 'paid';
    const updated = await updatePurchase(id, {
      supplierId: Number(b.supplierId),
      supplierInvoiceNo: b.supplierInvoiceNo ? String(b.supplierInvoiceNo) : '',
      purchaseDate: b.purchaseDate
        ? String(b.purchaseDate)
        : new Date().toISOString().slice(0, 10),
      paidAmount: Number(b.paidAmount ?? 0),
      entryType,
      notes: b.notes ? String(b.notes) : '',
      actorName: getActorName(req),
      items: b.items.map(
        (it: {
          productId: number;
          quantity: number;
          unitCost: number;
          batchNumber?: string;
          expiryDate?: string;
        }) => ({
          productId: Number(it.productId),
          quantity: Number(it.quantity),
          unitCost: Number(it.unitCost),
          batchNumber: it.batchNumber ? String(it.batchNumber) : undefined,
          expiryDate: it.expiryDate ? String(it.expiryDate) : undefined,
        })
      ),
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update purchase.');
  }
});

app.delete(
  '/api/suppliers/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid supplier ID.' });
      }
      const deleted = await deleteSupplier(id);
      res.json({ deleted });
    } catch (err) {
      handleError(res, err, 'Failed to delete supplier.');
    }
  }
);

app.delete(
  '/api/purchases/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid purchase ID.' });
      }
      const deleted = await deletePurchase(id);
      res.json({ deleted });
    } catch (err) {
      handleError(res, err, 'Failed to delete purchase.');
    }
  }
);

// ==========================================
// EXPENSES
// ==========================================

app.get('/api/expenses', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    res.json(await listExpenses());
  } catch (err) {
    handleError(res, err, 'Failed to load expenses.');
  }
});

app.post('/api/expenses', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!b.title || !b.category || !b.amount) {
      return res.status(400).json({ error: 'Expense title, category, and amount are required.' });
    }
    const created = await createExpense({
      title: String(b.title),
      category: String(b.category),
      amount: Number(b.amount),
      expenseDate: b.expenseDate
        ? String(b.expenseDate)
        : new Date().toISOString().slice(0, 10),
      paymentMethod: String(b.paymentMethod || 'Cash'),
      paidBy: b.paidBy ? String(b.paidBy) : 'Store',
      notes: b.notes ? String(b.notes) : '',
      createdByUid: req.authUser?.uid || 'unknown',
      actorName: getActorName(req),
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to record expense.');
  }
});

app.put('/api/expenses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid expense ID.' });
    }
    const b = req.body || {};
    const updated = await updateExpense(id, {
      title: b.title !== undefined ? String(b.title) : undefined,
      category: b.category !== undefined ? String(b.category) : undefined,
      amount: b.amount !== undefined ? Number(b.amount) : undefined,
      expenseDate: b.expenseDate !== undefined ? String(b.expenseDate) : undefined,
      paymentMethod: b.paymentMethod !== undefined ? String(b.paymentMethod) : undefined,
      paidBy: b.paidBy !== undefined ? String(b.paidBy) : undefined,
      notes: b.notes !== undefined ? String(b.notes) : undefined,
      actorName: getActorName(req),
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update expense.');
  }
});

app.delete(
  '/api/expenses/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid expense ID.' });
      }
      res.json({ deleted: await deleteExpense(id) });
    } catch (err) {
      handleError(res, err, 'Failed to delete expense.');
    }
  }
);

// ==========================================
// CAPITAL, PARTNERS & SETUP INVESTMENT
// ==========================================

app.get('/api/capital', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    res.json(await listCapitalEntries());
  } catch (err) {
    handleError(res, err, 'Failed to load capital entries.');
  }
});

app.post('/api/capital', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!b.title || !b.amount) {
      return res.status(400).json({ error: 'Capital title and amount are required.' });
    }
    const created = await createCapitalEntry({
      title: String(b.title),
      partnerName: b.partnerName ? String(b.partnerName) : 'Store Capital',
      entryType: b.entryType ? String(b.entryType) : 'cash_in',
      amount: Number(b.amount),
      entryDate: b.entryDate
        ? String(b.entryDate)
        : new Date().toISOString().slice(0, 10),
      notes: b.notes ? String(b.notes) : '',
      createdByUid: req.authUser?.uid || 'unknown',
      actorName: getActorName(req),
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to record capital entry.');
  }
});

app.put('/api/capital/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid capital entry ID.' });
    }
    const b = req.body || {};
    const updated = await updateCapitalEntry(id, {
      title: b.title !== undefined ? String(b.title) : undefined,
      partnerName: b.partnerName !== undefined ? String(b.partnerName) : undefined,
      entryType: b.entryType !== undefined ? String(b.entryType) : undefined,
      amount: b.amount !== undefined ? Number(b.amount) : undefined,
      entryDate: b.entryDate !== undefined ? String(b.entryDate) : undefined,
      notes: b.notes !== undefined ? String(b.notes) : undefined,
      actorName: getActorName(req),
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update capital entry.');
  }
});

app.delete(
  '/api/capital/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid capital entry ID.' });
      }
      res.json({ deleted: await deleteCapitalEntry(id) });
    } catch (err) {
      handleError(res, err, 'Failed to delete capital entry.');
    }
  }
);

app.get('/api/partner-ledger', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    res.json(await getPartnerLedgerSummary());
  } catch (err) {
    handleError(res, err, 'Failed to load partner capital ledger.');
  }
});

app.post('/api/partner-transfers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!b.fromPartner || !b.toPartner || !b.amount) {
      return res.status(400).json({
        error: 'From partner, to partner, and transfer amount are required.',
      });
    }
    const created = await createPartnerTransfer({
      fromPartner: String(b.fromPartner),
      toPartner: String(b.toPartner),
      amount: Number(b.amount),
      transferDate: b.transferDate
        ? String(b.transferDate)
        : new Date().toISOString().slice(0, 10),
      notes: b.notes ? String(b.notes) : '',
      createdByUid: req.authUser?.uid || 'unknown',
      actorName: getActorName(req),
    });
    res.status(201).json(created);
  } catch (err) {
    handleError(res, err, 'Failed to record partner transfer.');
  }
});

app.put('/api/partner-transfers/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid partner transfer ID.' });
    }
    const b = req.body || {};
    if (!b.fromPartner || !b.toPartner || !b.amount) {
      return res.status(400).json({
        error: 'From partner, to partner, and transfer amount are required.',
      });
    }
    const updated = await updatePartnerTransfer(id, {
      fromPartner: String(b.fromPartner),
      toPartner: String(b.toPartner),
      amount: Number(b.amount),
      transferDate: b.transferDate
        ? String(b.transferDate)
        : new Date().toISOString().slice(0, 10),
      notes: b.notes ? String(b.notes) : '',
      actorName: getActorName(req),
    });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update partner transfer.');
  }
});

app.delete(
  '/api/partner-transfers/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid partner transfer ID.' });
      }
      res.json({ deleted: await deletePartnerTransfer(id) });
    } catch (err) {
      handleError(res, err, 'Failed to delete partner transfer.');
    }
  }
);

// ==========================================
// REPORTS & DATABASE BACKUP
// ==========================================

app.get('/api/reports', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const type = typeof req.query.type === 'string' ? req.query.type : 'daily';
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    res.json(await generateReportData(type, from, to));
  } catch (err) {
    handleError(res, err, 'Failed to generate report.');
  }
});

app.get(
  '/api/backup/export',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res: Response) => {
    try {
      const backup = await exportFullBackup();
      res.setHeader('Content-Type', 'application/json');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="powergain-backup-${new Date().toISOString().slice(0, 10)}.json"`
      );
      res.send(JSON.stringify(backup, null, 2));
    } catch (err) {
      handleError(res, err, 'Failed to export database backup.');
    }
  }
);

app.post(
  '/api/backup/restore',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    try {
      const summary = await restoreFullBackup(req.body);
      res.json(summary);
    } catch (err) {
      handleError(res, err, 'Failed to restore database backup.');
    }
  }
);

// ==========================================
// FRONTEND SERVING (VITE DEV OR PROD DIST)
// ==========================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patched = result.code.replace(
          /transport\.connect\(createHMRHandler\(handleMessage\)\);?/,
          '/* HMR WebSocket connection disabled */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(patched);
      } catch {
        return next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PowerGain Supplements Store server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

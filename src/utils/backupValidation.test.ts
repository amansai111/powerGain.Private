import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAndValidateBackup } from './backupValidation';

test('accepts valid PowerGain backup JSON with empty tables', () => {
  const result = parseAndValidateBackup({
    exportedAt: '2026-12-01T10:00:00.000Z',
    store: 'PowerGain Supplements Store',
    tables: {
      users: [],
      products: [],
      customers: [],
      customerPayments: [],
      invoices: [],
      invoiceItems: [],
      suppliers: [],
      purchases: [],
      purchaseItems: [],
      supplierPayments: [],
      expenses: [],
    },
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.totalRecords, 0);
    assert.equal(result.data.tables.invoices.length, 0);
  }
});

test('accepts JSON string backup with partial tables and counts records', () => {
  const json = JSON.stringify({
    exportedAt: '2026-12-01T10:00:00.000Z',
    tables: {
      products: [
        {
          id: 1,
          name: 'Gold Standard Whey',
          brand: 'ON',
          category: 'Whey Protein',
          purchasePrice: '4500.00',
          sellingPrice: '5800.00',
          mrp: '6500.00',
          quantity: 10,
          barcode: '890123456',
          expiryDate: '2027-06-01',
          batchNumber: 'B101',
        },
      ],
      invoices: [],
      expenses: [
        {
          title: 'Shop Rent',
          category: 'Shop Rent',
          amount: '15000.00',
          expenseDate: '2026-12-01',
        },
      ],
    },
  });

  const result = parseAndValidateBackup(json);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.totalRecords, 2);
    assert.equal(result.data.tables.products[0].barcode, '890123456');
    assert.equal(result.data.tables.customers.length, 0);
  }
});

test('rejects invalid JSON syntax and missing tables object', () => {
  const badJson = parseAndValidateBackup('{not valid json');
  assert.equal(badJson.ok, false);

  const missingTables = parseAndValidateBackup({ store: 'PowerGain' });
  assert.equal(missingTables.ok, false);

  const emptyTables = parseAndValidateBackup({ tables: {} });
  assert.equal(emptyTables.ok, false);

  const nonArrayTable = parseAndValidateBackup({
    tables: { products: 'not-an-array', invoices: [] },
  });
  assert.equal(nonArrayTable.ok, false);
});

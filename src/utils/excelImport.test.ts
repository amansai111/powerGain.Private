import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeExcelDate,
  parseCustomerExcelRows,
  parseProductExcelRows,
} from './excelImport.ts';

test('normalizeExcelDate handles ISO, DD/MM/YYYY, and Excel serial numbers', () => {
  assert.equal(normalizeExcelDate('2027-08-15'), '2027-08-15');
  assert.equal(normalizeExcelDate('15/08/2027'), '2027-08-15');
  assert.equal(normalizeExcelDate('05-01-2027'), '2027-01-05');
  // 46388 in Excel serial date is 2027-01-01
  assert.equal(normalizeExcelDate(46388), '2027-01-01');
});

test('parseProductExcelRows parses flexible column aliases and reports invalid rows', () => {
  const { validRows, errors } = parseProductExcelRows([
    {
      'Product Name': 'IsoPure Zero Carb 3lb',
      Brand: 'Nature Best',
      Category: 'whey',
      'Purchase Price': '4200',
      'Selling Price': '5499',
      MRP: '6299',
      Qty: 8,
      Barcode: '890600999001',
      'Expiry Date': '30/09/2027',
      'Batch Number': 'ISO-2610',
      'GST %': 18,
    },
    {
      'Product Name': 'No GST Item',
      'Purchase Price': 500,
      'Selling Price': 700,
      Barcode: '890600999002',
    },
    {
      'Product Name': 'Missing Barcode Item',
      'Purchase Price': 500,
      'Selling Price': 700,
      'Expiry Date': '2027-05-01',
    },
  ]);

  assert.equal(validRows.length, 2);
  assert.equal(validRows[0].category, 'Whey Protein');
  assert.equal(validRows[0].expiryDate, '2027-09-30');
  assert.equal(validRows[0].quantity, 8);
  assert.equal(validRows[0].gstRate, 18);
  assert.equal(validRows[1].gstRate, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /Missing Barcode/);
});

test('parseCustomerExcelRows parses customer spreadsheet rows and flags bad mobile numbers', () => {
  const { validRows, errors } = parseCustomerExcelRows([
    {
      'Customer Name': 'Nayan Kalita',
      'Mobile Number': '9864077889',
      Address: 'Dispur, Guwahati',
      'Outstanding Balance': '250',
    },
    {
      'Customer Name': 'Bad Phone',
      'Mobile Number': '123',
    },
  ]);

  assert.equal(validRows.length, 1);
  assert.equal(validRows[0].name, 'Nayan Kalita');
  assert.equal(validRows[0].outstandingBalance, 250);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /Invalid Mobile/);
});

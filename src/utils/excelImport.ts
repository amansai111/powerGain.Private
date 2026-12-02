import * as XLSX from 'xlsx';
import { PRODUCT_CATEGORIES } from './billingMath.ts';

export interface ParsedProductRow {
  rowNumber: number;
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
}

export interface ParsedCustomerRow {
  rowNumber: number;
  name: string;
  mobile: string;
  address: string;
  outstandingBalance: number;
}

export interface ExcelParseError {
  rowNumber: number;
  message: string;
}

function normalizeHeaderKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function buildNormalizedRow(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    out[normalizeHeaderKey(k)] = v;
  }
  return out;
}

function pickField(norm: Record<string, unknown>, aliases: string[]): unknown {
  for (const alias of aliases) {
    const k = normalizeHeaderKey(alias);
    if (norm[k] !== undefined && norm[k] !== null && String(norm[k]).trim() !== '') {
      return norm[k];
    }
  }
  return undefined;
}

function toNumber(val: unknown, fallback = NaN): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[₹,\s]/g, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

/**
 * Converts Excel serial dates, DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD into YYYY-MM-DD.
 */
export function normalizeExcelDate(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Excel epoch: 1899-12-30
    const utcMs = Date.UTC(1899, 11, 30) + Math.floor(val) * 86400000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }
  const str = String(val ?? '').trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

function resolveCategory(rawCat: unknown): string {
  const s = String(rawCat ?? '').trim().toLowerCase();
  if (!s) return 'Other Supplements';
  const match = PRODUCT_CATEGORIES.find((c) => c.toLowerCase() === s);
  if (match) return match;
  if (s.includes('whey') || s.includes('protein')) return 'Whey Protein';
  if (s.includes('gainer') || s.includes('mass')) return 'Mass Gainer';
  if (s.includes('creatine')) return 'Creatine';
  if (s.includes('pre')) return 'Pre-Workout';
  if (s.includes('bcaa') || s.includes('amino')) return 'BCAA';
  if (s.includes('bar')) return 'Protein Bars';
  if (s.includes('peanut')) return 'Peanut Butter';
  if (s.includes('oat')) return 'High Protein Oats';
  return 'Other Supplements';
}

export function parseProductExcelRows(rawRows: Array<Record<string, unknown>>): {
  validRows: ParsedProductRow[];
  errors: ExcelParseError[];
} {
  const validRows: ParsedProductRow[] = [];
  const errors: ExcelParseError[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // Excel 1-indexed + header row
    const norm = buildNormalizedRow(raw);

    const name = String(
      pickField(norm, ['Product Name', 'Name', 'Product', 'Item Name']) ?? ''
    ).trim();
    const brand = String(
      pickField(norm, ['Brand Name', 'Brand', 'Manufacturer']) ?? 'Generic'
    ).trim();
    const category = resolveCategory(pickField(norm, ['Category', 'Type']));
    const purchasePrice = toNumber(
      pickField(norm, ['Purchase Price', 'Cost Price', 'Cost', 'Buying Price'])
    );
    const sellingPrice = toNumber(
      pickField(norm, ['Selling Price', 'Sale Price', 'Price', 'Rate'])
    );
    const mrpVal = toNumber(pickField(norm, ['MRP', 'Max Retail Price']), sellingPrice);
    const quantity = Math.floor(
      toNumber(pickField(norm, ['Quantity', 'Available Quantity', 'Qty', 'Stock']), 0)
    );
    const lowStockThreshold = Math.max(
      1,
      Math.floor(
        toNumber(pickField(norm, ['Low Stock Threshold', 'Min Stock', 'Alert Qty']), 5)
      )
    );
    const barcode = String(
      pickField(norm, ['Barcode', 'SKU', 'Code', 'EAN']) ?? ''
    ).trim();
    const expiryDate = normalizeExcelDate(
      pickField(norm, ['Expiry Date', 'Expiry', 'Exp Date', 'Exp'])
    );
    const batchNumber = String(
      pickField(norm, ['Batch Number', 'Batch', 'Batch No', 'Lot']) ?? 'BATCH-01'
    ).trim();
    const gstRate = toNumber(pickField(norm, ['GST Rate', 'GST', 'Tax Rate', 'GST %']), 18);

    if (!name) {
      errors.push({ rowNumber, message: 'Missing Product Name.' });
      return;
    }
    if (!barcode) {
      errors.push({ rowNumber, message: `Missing Barcode for "${name}".` });
      return;
    }
    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
      errors.push({ rowNumber, message: `Invalid Purchase Price for "${name}".` });
      return;
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      errors.push({ rowNumber, message: `Invalid Selling Price for "${name}".` });
      return;
    }
    if (!expiryDate) {
      errors.push({
        rowNumber,
        message: `Missing or invalid Expiry Date (use YYYY-MM-DD) for "${name}".`,
      });
      return;
    }

    validRows.push({
      rowNumber,
      name,
      brand,
      category,
      purchasePrice,
      sellingPrice,
      mrp: Number.isFinite(mrpVal) && mrpVal >= 0 ? mrpVal : sellingPrice,
      quantity: Math.max(0, quantity),
      lowStockThreshold,
      barcode,
      expiryDate,
      batchNumber,
      gstRate: Number.isFinite(gstRate) && gstRate >= 0 ? gstRate : 18,
    });
  });

  return { validRows, errors };
}

export function parseCustomerExcelRows(rawRows: Array<Record<string, unknown>>): {
  validRows: ParsedCustomerRow[];
  errors: ExcelParseError[];
} {
  const validRows: ParsedCustomerRow[] = [];
  const errors: ExcelParseError[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const norm = buildNormalizedRow(raw);

    const name = String(
      pickField(norm, ['Customer Name', 'Name', 'Full Name']) ?? ''
    ).trim();
    const mobile = String(
      pickField(norm, ['Mobile', 'Mobile Number', 'Phone', 'Contact']) ?? ''
    ).trim();
    const address = String(
      pickField(norm, ['Address', 'Location', 'Area', 'City']) ?? ''
    ).trim();
    const outstandingBalance = Math.max(
      0,
      toNumber(
        pickField(norm, ['Outstanding Balance', 'Balance', 'Due', 'Opening Balance']),
        0
      )
    );

    if (!name) {
      errors.push({ rowNumber, message: 'Missing Customer Name.' });
      return;
    }
    if (!mobile || mobile.length < 8) {
      errors.push({ rowNumber, message: `Invalid Mobile Number for "${name}".` });
      return;
    }

    validRows.push({
      rowNumber,
      name,
      mobile,
      address,
      outstandingBalance,
    });
  });

  return { validRows, errors };
}

export async function readSpreadsheetFile(
  file: File
): Promise<Array<Record<string, unknown>>> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded Excel file contains no sheets.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
}

export function downloadProductImportTemplate() {
  const sample = [
    {
      'Product Name': 'Nitro-Tech Ripped Whey 4lb',
      Brand: 'MuscleTech',
      Category: 'Whey Protein',
      'Purchase Price': 4600,
      'Selling Price': 5899,
      MRP: 6999,
      Quantity: 12,
      'Low Stock Threshold': 4,
      Barcode: '890600200101',
      'Expiry Date': '2027-09-30',
      'Batch Number': 'MT-NT-2601',
      'GST Rate': 18,
    },
    {
      'Product Name': 'Raw Whey Isolate 1kg',
      Brand: 'As-It-Is Nutrition',
      Category: 'Whey Protein',
      'Purchase Price': 1450,
      'Selling Price': 1999,
      MRP: 2499,
      Quantity: 20,
      'Low Stock Threshold': 5,
      Barcode: '890600200102',
      'Expiry Date': '2027-11-15',
      'Batch Number': 'AS-RW-2604',
      'GST Rate': 18,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  XLSX.writeFile(wb, 'powergain-products-template.xlsx');
}

export function downloadCustomerImportTemplate() {
  const sample = [
    {
      'Customer Name': 'Karanjit Sharma',
      'Mobile Number': '9864055667',
      Address: 'Chandmari, Guwahati',
      'Outstanding Balance': 0,
    },
    {
      'Customer Name': 'Deepak Gogoi',
      'Mobile Number': '9435066778',
      Address: 'Maligaon, Guwahati',
      'Outstanding Balance': 500,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Customers');
  XLSX.writeFile(wb, 'powergain-customers-template.xlsx');
}

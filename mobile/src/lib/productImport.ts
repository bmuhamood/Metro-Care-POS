// Bulk product import (CSV / Excel) using the exact fields of the Add Product form.
// Shared logic with mobile/src/lib/productImport.ts — keep both files in sync.
import * as XLSX from 'xlsx';

export const IMPORT_COLUMNS = [
  'Name', 'SKU', 'Barcode', 'Category', 'Supplier',
  'Buying Price', 'Selling Price', 'VAT %', 'Min Stock',
  'Base Unit', 'Selling Units', 'Purchase Units',
  'Initial Stock', 'Branch', 'Expiry Date', 'Description', 'Active', 'Image URL',
] as const;

/** Downloadable CSV template with one example row using every product-form field. */
export const IMPORT_TEMPLATE_CSV = [
  IMPORT_COLUMNS.join(','),
  [
    'Coca-Cola 500ml',
    'SKU-1001',
    '0123456789012',
    'Beverages',
    'Main Distributor',
    '1800',
    '2500',
    '0',
    '10',
    'piece',
    'Half KG:0.5:1300;Carton of 12:12:28000',
    'Crate of 24:24',
    '25',
    'Main Branch',
    '2027-06-30',
    'Optional product description',
    'yes',
    '',
  ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','),
].join('\r\n');

export const IMPORT_UNITS_HELP =
  'Selling Units / Purchase Units format: "Label:Size in base unit[:Price];Label2:Size2" ' +
  '(e.g. Half KG:0.5:1300;Carton of 12:12). Initial Stock is added to the chosen Branch in the base unit.';

export const BASE_UNITS = ['piece', 'kg', 'g', 'l', 'ml', 'm', 'cm'];

export interface ParsedUnit { id: string; label: string; factorToBase: number; price?: number }
export interface ParsedProductRow {
  rowNumber: number;
  name: string;
  sku: string;
  barcode: string;
  categoryName: string;
  supplierName: string;
  buyingPrice: number;
  sellingPrice: number;
  vatPercent: number;
  minimumStock: number;
  baseUnit: string;
  sellingUnits: ParsedUnit[];
  purchaseUnits: ParsedUnit[];
  initialStock: number;
  branchName: string;
  expiryDate?: string;
  description: string;
  isActive: boolean;
  imageUrl?: string;
  errors: string[];
}

const keyOf = (h: string) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const ALIASES: Record<string, string[]> = {
  name: ['name', 'productname', 'product', 'item', 'itemname', 'title'],
  sku: ['sku', 'code', 'productcode', 'itemcode'],
  barcode: ['barcode', 'ean', 'upc', 'gtin', 'barcode number'],
  categoryName: ['category', 'categoryname', 'cat'],
  supplierName: ['supplier', 'suppliername', 'vendor'],
  buyingPrice: ['buyingprice', 'cost', 'costprice', 'purchaseprice'],
  sellingPrice: ['sellingprice', 'price', 'retailprice', 'saleprice', 'unitprice'],
  vatPercent: ['vat', 'vatpercent', 'tax', 'taxpercent', 'taxrate'],
  minimumStock: ['minstock', 'minimumstock', 'reorderlevel', 'lowstockthreshold'],
  baseUnit: ['baseunit', 'unit', 'stockunit', 'countedin'],
  sellingUnits: ['sellingunits', 'sellingunit', 'sellunits', 'quickbuttons'],
  purchaseUnits: ['purchaseunits', 'purchaseunit', 'buyunits'],
  initialStock: ['initialstock', 'stock', 'openingstock', 'quantity', 'qty'],
  branchName: ['branch', 'branchname', 'location'],
  expiryDate: ['expirydate', 'expiry', 'expirationdate', 'exp'],
  description: ['description', 'details', 'notes'],
  isActive: ['active', 'isactive', 'enabled'],
  imageUrl: ['imageurl', 'image', 'photo', 'picture'],
};

const FIELD_ALIASES: Record<string, string[]> = Object.fromEntries(
  Object.entries(ALIASES).map(([k, v]) => [k, v.map(keyOf)]),
);

const num = (v: unknown): number => {
  const s = String(v ?? '').replace(/[^0-9.\-]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
const str = (v: unknown): string => String(v ?? '').trim();

export function parseUnits(text: string, withPrice: boolean, prefix: string): { units: ParsedUnit[]; error?: string } {
  const units: ParsedUnit[] = [];
  const chunks = String(text || '').split(';').map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < chunks.length; i++) {
    const parts = chunks[i].split(':').map((x) => x.trim());
    const label = parts[0];
    const factor = Number(parts[1]);
    const price = withPrice && parts[2] !== undefined && parts[2] !== '' ? Number(parts[2]) : undefined;
    if (!label) return { units: [], error: `${prefix} #${i + 1}: missing label` };
    if (!Number.isFinite(factor) || factor <= 0) return { units: [], error: `${prefix} "${label}": size must be a positive number` };
    if (price !== undefined && (!Number.isFinite(price) || price < 0)) return { units: [], error: `${prefix} "${label}": invalid price` };
    units.push({
      id: `${prefix.toLowerCase()}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i}`,
      label,
      factorToBase: factor,
      ...(price !== undefined ? { price } : {}),
    });
  }
  return { units };
}

/** Reads CSV or Excel (xlsx/xls) bytes or base64 into normalized rows. */
export function readProductSheet(input: Uint8Array | string, fileName: string): { rows: Record<string, unknown>[]; error?: string } {
  try {
    const wb = typeof input === 'string'
      ? XLSX.read(input, { type: 'base64', raw: true })
      : XLSX.read(input, { type: 'array', raw: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) return { rows: [], error: 'The file has no worksheet.' };
    const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true });
    if (!raw.length) return { rows: [], error: 'No product rows found in the first sheet.' };
    return { rows: raw };
  } catch (e) {
    return { rows: [], error: `Could not read "${fileName}". Please use a .csv, .xlsx or .xls file. (${e instanceof Error ? e.message : 'invalid file'})` };
  }
}

/** Maps raw spreadsheet rows to product-form values + validation errors. */
export function parseProductRows(rawRows: Record<string, unknown>[], defaultBranchName = '', defaultVat = 0): ParsedProductRow[] {
  if (!rawRows.length) return [];
  const headerKeys = Array.from(new Set(rawRows.flatMap((r) => Object.keys(r))));
  const fieldKey: Record<string, string> = {};
  for (const field of Object.keys(FIELD_ALIASES)) {
    const found = headerKeys.find((hk) => FIELD_ALIASES[field].includes(keyOf(hk)));
    if (found) fieldKey[field] = found;
  }
  if (!fieldKey.name || !fieldKey.sellingPrice) {
    return [{
      rowNumber: 0, name: '', sku: '', barcode: '', categoryName: '', supplierName: '',
      buyingPrice: 0, sellingPrice: 0, vatPercent: 0, minimumStock: 0, baseUnit: 'piece',
      sellingUnits: [], purchaseUnits: [], initialStock: 0, branchName: '', description: '', isActive: true,
      errors: ['Missing required columns "Name" and "Selling Price". Download the template and use its headers.'],
    }];
  }

  const get = (row: Record<string, unknown>, field: string) => fieldKey[field] ? row[fieldKey[field]] : '';

  return rawRows.map((row, idx) => {
    const errors: string[] = [];
    const name = str(get(row, 'name'));
    if (!name) errors.push('Name is required');
    const sellingPrice = num(get(row, 'sellingPrice'));
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) errors.push('Selling Price must be a number ≥ 0');
    const buyingRaw = str(get(row, 'buyingPrice'));
    const buyingPrice = buyingRaw ? num(buyingRaw) : 0;
    if (!Number.isFinite(buyingPrice) || buyingPrice < 0) errors.push('Buying Price must be a number ≥ 0');
    const vatRaw = str(get(row, 'vatPercent'));
    const vatPercent = vatRaw ? num(vatRaw) : defaultVat;
    if (!Number.isFinite(vatPercent) || vatPercent < 0 || vatPercent > 100) errors.push('VAT % must be between 0 and 100');
    const minRaw = str(get(row, 'minimumStock'));
    const minimumStock = minRaw ? num(minRaw) : 0;
    if (!Number.isFinite(minimumStock) || minimumStock < 0) errors.push('Min Stock must be a number ≥ 0');
    const stockRaw = str(get(row, 'initialStock'));
    const initialStock = stockRaw ? num(stockRaw) : 0;
    if (!Number.isFinite(initialStock) || initialStock < 0) errors.push('Initial Stock must be a number ≥ 0');

    const baseUnitRaw = str(get(row, 'baseUnit')).toLowerCase();
    const baseUnit = baseUnitRaw || 'piece';
    if (!BASE_UNITS.includes(baseUnit)) errors.push(`Base Unit "${baseUnitRaw}" must be one of: ${BASE_UNITS.join(', ')}`);

    const sellParsed = parseUnits(str(get(row, 'sellingUnits')), true, 'Selling Unit');
    const buyParsed = parseUnits(str(get(row, 'purchaseUnits')), false, 'Purchase Unit');
    if (sellParsed.error) errors.push(sellParsed.error);
    if (buyParsed.error) errors.push(buyParsed.error);

    const expiryDate = str(get(row, 'expiryDate'));
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) errors.push('Expiry Date must be YYYY-MM-DD');

    const activeRaw = str(get(row, 'isActive')).toLowerCase();
    const isActive = !['no', 'false', '0', 'n', 'inactive'].includes(activeRaw);

    return {
      rowNumber: idx + 2, // spreadsheet row (header is row 1)
      name,
      sku: str(get(row, 'sku')),
      barcode: str(get(row, 'barcode')),
      categoryName: str(get(row, 'categoryName')),
      supplierName: str(get(row, 'supplierName')),
      buyingPrice: Number.isFinite(buyingPrice) ? buyingPrice : 0,
      sellingPrice: Number.isFinite(sellingPrice) ? sellingPrice : 0,
      vatPercent: Number.isFinite(vatPercent) ? vatPercent : defaultVat,
      minimumStock: Number.isFinite(minimumStock) ? minimumStock : 0,
      baseUnit,
      sellingUnits: sellParsed.units,
      purchaseUnits: buyParsed.units,
      initialStock: Number.isFinite(initialStock) ? initialStock : 0,
      branchName: str(get(row, 'branchName')) || defaultBranchName,
      expiryDate: expiryDate || undefined,
      description: str(get(row, 'description')),
      isActive,
      imageUrl: str(get(row, 'imageUrl')) || undefined,
      errors,
    };
  });
}

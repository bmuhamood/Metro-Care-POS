import { describe, it, expect } from 'vitest';
import { parseScaleBarcode, gramsToBaseQty, ean13CheckDigit } from '../scaleBarcode';
import { toBaseQuantity, fromBaseQuantity, UG_WEIGHT_PRESETS } from '../units';
import { normalizeLogin, loginEmail } from '../../services/tenant';
import { buildReceiptHtml } from '../printReceipt';

const withCheck = (d12: string) => d12 + ean13CheckDigit(d12);

describe('scale barcodes', () => {
  it('reads product code and weight from a valid label', () => {
    const code = withCheck('2' + '000123' + '01250'); // item 000123, 1250 g
    expect(parseScaleBarcode(code)).toEqual({ plu: '000123', grams: 1250 });
  });
  it('rejects a bad check digit and normal barcodes', () => {
    const code = withCheck('2' + '000123' + '01250');
    const bad = code.slice(0, 12) + String((Number(code[12]) + 1) % 10);
    expect(parseScaleBarcode(bad)).toBeNull();
    expect(parseScaleBarcode('6001234567890')).toBeNull();
    expect(parseScaleBarcode('123')).toBeNull();
  });
  it('converts grams to the base unit', () => {
    expect(gramsToBaseQty(1250, 'kg')).toBe(1.25);
    expect(gramsToBaseQty(500, 'g')).toBe(500);
    expect(gramsToBaseQty(500, 'piece')).toBeNull();
  });
});

describe('unit conversion', () => {
  it('rice example: 5 + 0.5 + 0.25 + 2 KG leaves 92.25 of 100', () => {
    const half = UG_WEIGHT_PRESETS.find((p) => p.id === 'half-kg')!;
    const quarter = UG_WEIGHT_PRESETS.find((p) => p.id === 'quarter-kg')!;
    const sold = 5 + toBaseQuantity(1, half) + toBaseQuantity(1, quarter) + 2;
    expect(100 - sold).toBe(92.25);
    expect(fromBaseQuantity(0.75, quarter)).toBe(3);
  });
});

describe('login names', () => {
  it('maps Uganda numbers to one canonical login', () => {
    expect(normalizeLogin('0771 234 567')).toBe('256771234567');
    expect(normalizeLogin('771234567')).toBe('256771234567');
    expect(normalizeLogin('+256771234567')).toBe('256771234567');
    expect(loginEmail('0771234567')).toBe('256771234567@login.metrocare.com');
    expect(normalizeLogin('Admin')).toBe('admin');
  });
});

describe('receipts follow the paper setting', () => {
  const base = { businessName: 'Shop', invoiceNumber: 'INV-1', dateTime: 'now', paymentMethod: 'cash', items: [{ name: 'Rice', quantity: 0.5, unitPrice: 1750, total: 1750, unitLabel: 'Half KG' }], subtotal: 1750, discount: 0, vat: 0, total: 1750, amountPaid: 2000, balance: 250 };
  it('58mm, 80mm and A4 use different widths and page sizes', () => {
    expect(buildReceiptHtml({ ...base, format: '58mm' })).toContain('width: 58mm');
    expect(buildReceiptHtml({ ...base, format: '58mm' })).toContain('size: 58mm auto');
    expect(buildReceiptHtml({ ...base })).toContain('size: 80mm auto');
    expect(buildReceiptHtml({ ...base, format: 'a4' })).toContain('size: A4');
  });
  it('shows the unit sold and the tax id', () => {
    const html = buildReceiptHtml({ ...base, taxId: '1000123456' });
    expect(html).toContain('Half KG');
    expect(html).toContain('TIN: 1000123456');
  });
});

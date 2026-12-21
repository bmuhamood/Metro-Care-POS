// ============================================
// SHARED HELPERS
// ============================================
export const DEFAULT_SECURITY_QUESTION = "Your mother's maiden name?";

export function generateInvoiceNumber(branchId: string): string {
  const prefix = (branchId.replace(/[^A-Za-z]/g, '').slice(0, 3) || 'INV').toUpperCase();
  const timestamp = Date.now().toString().slice(-5);
  return `INV-${prefix}-${timestamp}`;
}

export function formatCurrency(amount: number): string {
  if (!Number.isFinite(amount)) amount = 0;
  return new Intl.NumberFormat('en-UG', {
    style: 'currency',
    currency: 'UGX',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function snapQty(qty: number): number {
  return Math.round((Number(qty) || 0) * 10000) / 10000;
}

export function formatQuantity(qty: number): string {
  return String(snapQty(qty));
}

/** Calendar month key for an ISO timestamp, in local time. */
export function monthKey(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(key: string): string {
  if (!key || key === 'unknown') return 'Unknown month';
  const date = new Date(`${key}-01T12:00:00`);
  if (Number.isNaN(date.getTime())) return key;
  return date.toLocaleDateString('en-UG', { month: 'long', year: 'numeric' });
}
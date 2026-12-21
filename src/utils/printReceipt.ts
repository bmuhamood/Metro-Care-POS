// ============================================
// Receipt Printing Utility
// Generates a receipt for 58mm / 80mm thermal paper or A4, following the business setting
// and opens the browser print dialog.
// Used by both the POS and the Sales History view.
// ============================================

import { reportError } from './errorBus';

export interface ReceiptLineItem {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  unitLabel?: string;
  baseQuantity?: number;
  baseUnit?: string;
}

export interface ReceiptData {
  businessName: string;
  businessAddress?: string;
  businessPhone?: string;
  logoUrl?: string;
  branchName?: string;
  invoiceNumber: string;
  dateTime: string;
  cashierName?: string;
  customerName?: string;
  customerPhone?: string;
  paymentMethod: string;
  items: ReceiptLineItem[];
  subtotal: number;
  discount: number;
  vat: number;
  total: number;
  amountPaid: number;
  /** Positive = change due to customer, negative = balance owed (credit) */
  balance: number;
  footer?: string;
  /** Marks the printout as a duplicate when reprinted from history */
  isReprint?: boolean;
  /** Marks refunded/returned sales on receipts */
  isRefunded?: boolean;
  /** Paper size from Settings. Default 80mm. */
  format?: '58mm' | '80mm' | 'a4';
  taxId?: string;
  /** Show change row when change is due (default: true) */
  showChange?: boolean;
}

const money = (n: number) =>
  new Intl.NumberFormat('en-UG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(n));

const qty = (n: number) => (Number.isInteger(n) ? String(n) : String(n));

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const PAPER = {
  '58mm': { width: '58mm', page: '58mm auto', margin: '2mm', pad: '6px', font: 10, title: 13, logoW: 60, logoH: 36, centered: false },
  '80mm': { width: '80mm', page: '80mm auto', margin: '3mm', pad: '12px', font: 12, title: 16, logoW: 90, logoH: 48, centered: false },
  a4: { width: '190mm', page: 'A4', margin: '10mm', pad: '16px', font: 14, title: 24, logoW: 140, logoH: 80, centered: true },
} as const;

export function buildReceiptHtml(r: ReceiptData): string {
  const paper = PAPER[r.format || '80mm'] || PAPER['80mm'];
  const itemRows = r.items
    .map(
      (item) => `
      <tr class="item">
        <td colspan="2" class="name">${escapeHtml(item.name)}</td>
      </tr>
      <tr class="item">
        <td class="muted">${qty(item.quantity)} ${escapeHtml(item.unitLabel || '')} x ${money(item.unitPrice)}${item.baseQuantity && item.baseUnit && item.unitLabel ? ` (${qty(item.baseQuantity)} ${escapeHtml(item.baseUnit)})` : ''}</td>
        <td class="right">${money(item.total)}</td>
      </tr>`
    )
    .join('');

  const owed = r.balance < 0 ? Math.abs(r.balance) : 0;
  const change = r.balance > 0 ? r.balance : 0;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Receipt ${escapeHtml(r.invoiceNumber)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    font-family: "Courier New", Courier, monospace;
    color: #000;
    background: #fff;
    margin: 0;
    padding: 12px;
    width: ${paper.width};
    ${paper.centered ? 'margin: 0 auto;' : ''}
    font-size: ${paper.font}px;
    line-height: 1.45;
  }
  .center { text-align: center; }
  .right { text-align: right; }
  .muted { color: #444; }
  .business { font-size: ${paper.title}px; font-weight: bold; letter-spacing: 0.5px; }
  .logo { max-width: ${paper.logoW}px; max-height: ${paper.logoH}px; margin: 0 auto 4px auto; object-fit: contain; }
  .small { font-size: 11px; }
  .divider { border-top: 1px dashed #000; margin: 8px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; vertical-align: top; }
  .name { font-weight: bold; }
  .totals td { padding: 2px 0; }
  .grand {
    font-size: 15px;
    font-weight: bold;
    border-top: 1px solid #000;
    border-bottom: 1px solid #000;
  }
  .owed {
    margin-top: 8px;
    border: 2px solid #000;
    padding: 6px;
    text-align: center;
    font-weight: bold;
  }
  .reprint {
    text-align: center;
    border: 1px dashed #000;
    padding: 3px;
    margin-bottom: 8px;
    font-weight: bold;
    letter-spacing: 1px;
  }
  .footer { margin-top: 12px; text-align: center; font-size: 11px; }
  .toolbar { margin-bottom: 12px; text-align: center; }
  .toolbar button {
    font-family: system-ui, sans-serif;
    padding: 8px 18px;
    margin: 0 4px;
    border: none;
    border-radius: 6px;
    background: #10b981;
    color: #fff;
    font-weight: 600;
    cursor: pointer;
  }
  .toolbar button.secondary { background: #64748b; }
  @media print {
    .toolbar { display: none; }
    body { padding: 0; width: auto; }
    @page { size: ${paper.page}; margin: ${paper.margin}; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">Print</button>
    <button class="secondary" onclick="window.close()">Close</button>
  </div>

  ${r.isRefunded ? '<div class="reprint">*** REFUND ***</div>' : ''}
  ${r.isReprint ? '<div class="reprint">*** REPRINT / DUPLICATE ***</div>' : ''}

  <div class="center">
    ${r.logoUrl ? `<img src="${escapeHtml(r.logoUrl)}" alt="logo" class="logo" />` : ''}
    <div class="business">${escapeHtml(r.businessName)}</div>
    ${r.branchName ? `<div class="small">${escapeHtml(r.branchName)}</div>` : ''}
    ${r.businessAddress ? `<div class="small muted">${escapeHtml(r.businessAddress)}</div>` : ''}
    ${r.taxId ? `<div class="small muted">TIN: ${escapeHtml(r.taxId)}</div>` : ''}
    ${r.businessPhone ? `<div class="small muted">${escapeHtml(r.businessPhone)}</div>` : ''}
  </div>

  <div class="divider"></div>

  <table>
    <tr><td class="muted">Invoice:</td><td class="right"><strong>${escapeHtml(r.invoiceNumber)}</strong></td></tr>
    <tr><td class="muted">Date:</td><td class="right">${escapeHtml(r.dateTime)}</td></tr>
    ${r.cashierName ? `<tr><td class="muted">Served by:</td><td class="right">${escapeHtml(r.cashierName)}</td></tr>` : ''}
    ${r.customerName ? `<tr><td class="muted">Customer:</td><td class="right">${escapeHtml(r.customerName)}</td></tr>` : ''}
    ${r.customerPhone ? `<tr><td class="muted">Phone:</td><td class="right">${escapeHtml(r.customerPhone)}</td></tr>` : ''}
    <tr><td class="muted">Payment:</td><td class="right">${escapeHtml(r.paymentMethod.replace('_', ' ').toUpperCase())}</td></tr>
  </table>

  <div class="divider"></div>

  <table>${itemRows}</table>

  <div class="divider"></div>

  <table class="totals">
    <tr><td class="muted">Subtotal</td><td class="right">${money(r.subtotal)}</td></tr>
    ${r.discount > 0 ? `<tr><td class="muted">Discount</td><td class="right">-${money(r.discount)}</td></tr>` : ''}
    ${r.vat > 0 ? `<tr><td class="muted">VAT</td><td class="right">${money(r.vat)}</td></tr>` : ''}
    <tr class="grand"><td>TOTAL</td><td class="right">UGX ${money(r.total)}</td></tr>
    <tr><td class="muted">Amount received</td><td class="right">${money(r.amountPaid)}</td></tr>
    ${change > 0 && r.showChange !== false ? `<tr class="grand"><td>CHANGE TO GIVE CUSTOMER</td><td class="right">${money(change)}</td></tr>` : ''}
  </table>

  ${
    owed > 0
      ? `<div class="owed">
           BALANCE OWED: UGX ${money(owed)}<br />
           <span class="small">*** CREDIT SALE - PAYMENT PENDING ***</span>
         </div>`
      : ''
  }

  <div class="footer">
    <div>${escapeHtml(r.footer || 'Thank you for your business!')}</div>
    <div class="muted small">Printed: ${escapeHtml(new Date().toLocaleString())}</div>
  </div>

  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 350);
    });
  </script>
</body>
</html>`;
}

/**
 * Opens a print window for the given receipt.
 * Falls back to an inline hidden iframe if popups are blocked.
 */
export function printReceipt(data: ReceiptData): void {
  const html = buildReceiptHtml(data);
  const win = window.open('', '_blank', 'width=380,height=640');

  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }

  // Popup blocked — print via a hidden iframe instead
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    const frame = iframe.contentWindow;
    if (!frame) return;
    try {
      frame.focus();
      frame.print();
    } catch (e) {
      if (e instanceof Error) {
        reportError(e, 'Print receipt');
      }
    }
  }, 400);

  setTimeout(() => {
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
  }, 1500);
}

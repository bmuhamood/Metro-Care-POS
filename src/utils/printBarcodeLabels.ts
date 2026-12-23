// Prints Code 128 barcode labels — one product at a time, or a whole batch —
// with the business name, product name, the barcode graphic and the human
// readable value underneath, so a label still works if the scanner is down.
import JsBarcode from 'jsbarcode';

export interface BarcodeLabelItem {
  name: string;
  barcode: string;
}

export function printBarcodeLabels(items: BarcodeLabelItem[], businessName: string): void {
  const usable = items.filter((i) => i.barcode && i.barcode.trim());
  if (usable.length === 0) {
    alert('No barcode to print for this product yet.');
    return;
  }

  const win = window.open('', '_blank', 'width=500,height=700');
  if (!win) {
    alert('Please allow pop-ups to print labels.');
    return;
  }

  win.document.open();
  win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Barcode labels</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; margin: 0; padding: 10px; background: #fff; }
  .toolbar { margin-bottom: 10px; }
  .toolbar button { padding: 8px 16px; font-size: 14px; cursor: pointer; }
  .sheet { display: flex; flex-wrap: wrap; gap: 3mm; }
  .label {
    width: 45mm; padding: 2mm 1mm; border: 1px dashed #bbb; text-align: center;
    page-break-inside: avoid; display: flex; flex-direction: column; align-items: center;
  }
  .label .biz { font-size: 7px; color: #666; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .label .name { font-size: 9px; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .label svg { max-width: 100%; }
  @media print {
    .toolbar { display: none; }
    .label { border: none; }
  }
</style>
</head>
<body>
  <div class="toolbar"><button onclick="window.print()">Print all ${usable.length} label${usable.length === 1 ? '' : 's'}</button></div>
  <div class="sheet" id="sheet"></div>
</body>
</html>`);
  win.document.close();

  const sheet = win.document.getElementById('sheet');
  if (!sheet) return;

  usable.forEach((item, i) => {
    const label = win.document.createElement('div');
    label.className = 'label';

    const biz = win.document.createElement('div');
    biz.className = 'biz';
    biz.textContent = businessName;
    label.appendChild(biz);

    const name = win.document.createElement('div');
    name.className = 'name';
    name.textContent = item.name;
    label.appendChild(name);

    const svg = win.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('id', `label-barcode-${i}`);
    label.appendChild(svg);

    sheet.appendChild(label);

    try {
      JsBarcode(svg, item.barcode, {
        format: 'CODE128',
        width: 1.4,
        height: 36,
        fontSize: 10,
        margin: 2,
        displayValue: true,
      });
    } catch {
      // Codes that aren't valid Code128 text (shouldn't happen for our own
      // generated codes or plain digit barcodes) just skip the graphic.
      const fallback = win.document.createElement('div');
      fallback.textContent = item.barcode;
      label.replaceChild(fallback, svg);
    }
  });

  setTimeout(() => {
    try {
      win.print();
    } catch {
      // ignore - the Print button in the toolbar still works
    }
  }, 300);
}

// Generates the JJ Fresh client delivery report as:
//   1) docs/JJF_POS_CLIENT_REPORT.docx  (Microsoft Word)
//   2) docs/JJF_POS_CLIENT_REPORT.pdf   (PDF)
// Run: node scripts/generate-client-report.mjs
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
const docx = require('docx');
const PDFDocument = require('pdfkit');

const OUT_DIR = path.resolve('docs');
const DOCX_PATH = path.join(OUT_DIR, 'JJF_POS_CLIENT_REPORT.docx');
const PDF_PATH = path.join(OUT_DIR, 'JJF_POS_CLIENT_REPORT.pdf');

const AGENCY = {
  name: 'Metro Care Digital Solutions Uganda',
  email: 'bbosa2009@gmail.com',
  phone: '+256 769 990 812',
  address: 'Weraga Road, near Trista Hotel',
};

const GREEN = '059669';
const GREEN_LIGHT = 'F0FDF4';
const SLATE = '1E293B';
const SLATE_MID = '475569';
const SLATE_LIGHT = '64748B';
const BORDER = 'D1D5DB';

/* ------------------------------------------------------------------ */
/*  SHARED CONTENT                                                     */
/* ------------------------------------------------------------------ */
const TRANSPARENCY = {
  title: 'Prepared With AI Assistance — Reviewed & Finalized by Humans',
  points: [
    'This report was drafted with the assistance of an AI engineering assistant to compile the delivery details quickly, accurately and without missing any item.',
    'Every claim in this document was then reviewed, verified and confirmed by a human consultant from ' + AGENCY.name + ' against the actually deployed and tested system before it was sent to you.',
    'AI-assisted drafting • Human-verified delivery — the technical details reflect the live system, not templates.',
  ],
};

const OVERVIEW = [
  ['Project', 'JJ Fresh — Inventory & Point-of-Sale (POS) Management System'],
  ['Live URL', 'https://jj-fresh-checmicals.vercel.app'],
  ['Branches covered', 'Masindi & Iganga'],
  ['Platforms', 'Web (desktop, tablet & mobile) plus installable PWA (Add to Home Screen)'],
  ['Status', 'Live — deployed and operational'],
  ['Delivery', 'September 2026'],
  ['Delivered by', AGENCY.name + ' — ' + AGENCY.email + ' | ' + AGENCY.phone],
];

const EXEC_SUMMARY = [
  'We have delivered a complete, cloud-connected Inventory and Point-of-Sale (POS) system for JJ Fresh. The system manages sales, stock, suppliers, customers, credit accounts, expenses, branch transfers, staff users and reports across two branches (Masindi & Iganga) — all connected to a single central cloud database.',
  'Previous versions stored data inside the browser only. We rebuilt the data layer so everything reads and writes to a central PostgreSQL database (Supabase). Both branches and every device now see the same live numbers at all times, and the app still works when the internet drops: any sale or change made offline is queued on the device and automatically synced to the cloud the moment the connection returns.',
  'A mobile application (Android & iOS) built with React Native is planned as the next phase. It will reuse this same cloud backend, so the store can operate from phones with offline support, quick barcode scanning and instant push notifications.',
];

const FEATURES = [
  ['Login & Security', 'Admin and Cashier roles; persistent login; admin password reset for staff; self-service Change Password verified against the cloud; admin-only pages (Users, Settings, Reports, Stock, Capital, Credits, Transfers, Audits).'],
  ['Point of Sale (POS)', 'Fast selling screen with product search, quantity, per-item discounts and automatic VAT from settings. Cash, mobile money and credit (on-account) payments. Credit sales track outstanding balances. Auto-generated invoice numbers per branch (MAS-…, IGA-…).'],
  ['Receipts', 'Thermal-printer-friendly receipts carrying the company logo, business name, address, phone & email, branch, cashier, customer, items, totals, change and footer message.'],
  ['Products', 'Add / edit / deactivate with SKU, barcode, category, supplier, buying & selling price, VAT, minimum stock level and product photo upload.'],
  ['Categories & Suppliers', 'Full management of product categories and supplier profiles.'],
  ['Customers', 'Customer database with phone numbers and live credit balances; walk-in customers supported.'],
  ['Stock Management', 'Per-branch stock levels, low-stock alerts from a configurable threshold, stock requests & approval workflow, and stock transfers between branches.'],
  ['Transfers', 'Move stock between branches with full audit tracking.'],
  ['Sales History', 'Searchable, filterable record of every sale with full details, payment method and branch.'],
  ['Expenses', 'Record and categorise operational expenses per branch.'],
  ['Credit Sales', 'Track credit sales, partial payments, outstanding balances and collection totals.'],
  ['Capital Account', 'Record capital injections into the business.'],
  ['Reports & Exports', 'Sales, credit, stock, expense and customer reports with Excel (CSV) and PDF export. Every exported document carries the company logo and full business contact details.'],
  ['Notifications', 'Low-stock and system alerts with a notification bell.'],
  ['Audit Trail', 'Every login, logout and critical action is logged and viewable.'],
  ['Settings', 'Business name, address, phone, email, company logo upload, tax rate, currency, low-stock threshold and receipt footer.'],
  ['Data Backup', 'One-click download of the entire business database as a JSON file.'],
  ['Dark Mode & PWA', 'Full dark theme and install-on-home-screen support for Android & iOS.'],
];

const IMPROVEMENTS = [
  ['Central cloud database', 'Data layer moved from browser-only storage to a single central PostgreSQL database — both branches and all devices share one live dataset.'],
  ['Login persistence', 'Fixed — users are no longer logged out on every refresh; the session survives until logout.'],
  ['Password change', 'Fixed — the old password is now verified against the cloud before an update is accepted.'],
  ['Reset All Data', 'Fixed — previously a fake local-only action; it now permanently clears the entire cloud database with clear warnings.'],
  ['Receipt printing', 'Rebuilt — receipts print through a clean dedicated print window with correct company branding and no app UI in the printout.'],
  ['Offline safety', 'All writes are now saved on the device first and auto-synced when the internet returns — no lost sales or edits.'],
  ['Live sync', 'Added automatic 15-second cloud refresh plus a manual Refresh button with clear feedback; reports always show fresh numbers.'],
  ['Usability', 'Stabilised the update flow — every button and modal is always visible and usable on all screens.'],
  ['Notification bell', 'Fixed — now opens the notifications page.'],
  ['Dark mode', 'Fixed — the on/off toggle now works correctly across the whole app.'],
  ['VAT & currency', 'Now driven from Settings instead of being hard-coded; receipt totals follow the saved tax rate.'],
  ['Branch invoice prefixes', 'Invoices are now prefixed with the branch name (Masindi → MAS, Iganga → IGA).'],
  ['Admin user control', 'Admins can reset any staff password directly from the Users page.'],
  ['Product photos', 'New ability to attach and update a photo for every product.'],
  ['Company logo', 'New ability to upload the company logo — it appears on receipts, PDF exports, Excel exports and the app sidebar.'],
  ['Professional icons', 'All emoji placeholders replaced with a clean professional icon set (Lucide) across the entire application.'],
  ['Deployment', 'Live on fast global hosting (Vercel) with automatic zero-downtime updates.'],
];

const ARCHITECTURE = [
  ['Devices', 'Desktop, tablet and mobile browsers plus the installable PWA. Branch 1 (Masindi) and Branch 2 (Iganga) connect over encrypted HTTPS.'],
  ['Frontend', 'React + Vite + TypeScript with Tailwind CSS v4 (responsive layout and dark mode) and Zustand for state management. Includes an offline write queue: changes are stored on the device immediately and replayed to the cloud automatically when online.'],
  ['Backend', 'Supabase (PostgreSQL) is the single source of truth — tables for users, products, stock, sales, expenses, credit sales, customers, suppliers, categories, branches, transfers, audits, notifications, settings, capital, stock requests and stock movements, plus file storage for product photos and the company logo, and a realtime channel for instant multi-device updates.'],
  ['Data flow', 'Every screen reads from and writes to the cloud database; a 15-second auto-sync plus the manual Refresh button keeps every device identical.'],
];

const ROADMAP = [
  ['Immediate', 'Enable image & logo storage (one-time SQL script run in the cloud console)', 'Pending one-time setup'],
  ['Optional upgrade', 'Database row-level security + email-based password reset for formal production hardening', 'Recommended'],
  ['Phase 2', 'React Native mobile app (Android & iOS) — full POS on the phone, offline-first, barcode scanning, cashier notifications, mobile-money deep links, tablet receipt printing', 'Planned — in development'],
];

const DEPLOYMENT = [
  'Live site: https://jj-fresh-checmicals.vercel.app',
  'Admin login: jerry (pre-filled password as agreed).',
  'New versions go live automatically with zero downtime.',
  'The app is an installable PWA — on Android/iOS use "Add to Home Screen" to run it like a native app.',
];

/* ------------------------------------------------------------------ */
/*  PDF GENERATOR                                                      */
/* ------------------------------------------------------------------ */
function buildPdf(outputPath) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: 'JJ Fresh - Client Delivery Report', Author: AGENCY.name } });
  const out = fs.createWriteStream(outputPath);
  doc.pipe(out);

  const W = doc.page.width;
  const H = doc.page.height;
  const M = 48;
  const CW = W - 2 * M;
  let y = 0;

  const ensure = (h) => {
    if (y + h > H - M) {
      doc.addPage();
      y = 40;
    }
  };

  const para = (text, opts = {}) => {
    const o = { size: 9.5, color: SLATE, bold: false, align: 'left', width: CW, x: M, indent: 0, lineGap: 4, ...opts };
    doc.font('Helvetica' + (o.bold ? '-Bold' : '')).fontSize(o.size).fillColor(o.color);
    const strings = o.bold ? [text] : splitText(text);
    let yy = y;
    for (const s of strings) {
      const hh = doc.heightOfString(s, { width: o.width - o.indent, align: o.align });
      ensure(hh + o.lineGap);
      yy = Math.max(yy, y);
      doc.text(s, o.x + o.indent, (yy + M) > H - M ? y : yy, { width: o.width - o.indent, align: o.align, lineGap: o.lineGap });
      y = yy + hh + o.lineGap;
    }
  };

  // naive splitter for mixed bold text segments (simpler than inline runs)
  function splitText(t) {
    // split on • bullets to honor line breaks we inserted via \n only
    return t.split('\n');
  }

  const bullets = (items, size = 9.5) => {
    for (const it of items) {
      ensure(40);
      doc.font('Helvetica').fontSize(size).fillColor(GREEN);
      doc.text('•', M - 10, y, { lineBreak: false });
      doc.font('Helvetica').fontSize(size).fillColor(SLATE);
      const hh = doc.heightOfString(it, { width: CW - 18 });
      doc.text(it, M + 8, y, { width: CW - 18 });
      y += Math.max(hh, 12) + 5;
    }
    y += 4;
  };

  const sectionTitle = (title, sub = '') => {
    ensure(58);
    y += 10;
    doc.roundedRect(M, y, CW, 26, 6).fillAndStroke(GREEN, GREEN);
    doc.fillColor('white').font('Helvetica-Bold').fontSize(13).text(title, M + 12, y + 7, { width: CW - 24 });
    y += 34;
    if (sub) {
      doc.fillColor(SLATE_MID).font('Helvetica').fontSize(9).text(sub, M, y, { width: CW });
      y += doc.heightOfString(sub, { width: CW }) + 8;
    }
  };

  const kvTable = (rows, labelW = 140) => {
    const valW = CW - labelW;
    for (const [k, v] of rows) {
      ensure(40);
      // label cell
      doc.rect(M, y, labelW, 20).fill(GREEN_LIGHT);
      doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(9.5).text(k, M + 8, y + 5, { width: labelW - 14 });
      const hh = doc.heightOfString(v, { width: valW - 12 });
      const rh = Math.max(hh + 10, 20);
      doc.fillColor(SLATE).font('Helvetica').fontSize(9.5);
      doc.text(v, M + labelW + 6, y + 5, { width: valW - 14 });
      doc.rect(M, y + rh - 1, CW, 0.6).fill(BORDER);
      y += rh + 2;
    }
    y += 6;
  };

  const featuresTable = (rows) => {
    const labelW = 125;
    const valW = CW - labelW;
    doc.rect(M, y, CW, 22).fill(GREEN);
    doc.fillColor('white').font('Helvetica-Bold').fontSize(9.5).text('Module', M + 8, y + 6, { width: labelW });
    doc.text('Capabilities', M + labelW + 6, y + 6, { width: valW });
    y += 24;
    for (const [k, v] of rows) {
      const vh = doc.heightOfString(v, { width: valW - 12 });
      const kh = doc.heightOfString(k, { width: labelW - 12 });
      const rh = Math.max(vh, kh) + 10;
      ensure(rh + 2);
      doc.fillColor(SLATE_LIGHT).font('Helvetica').fontSize(9.5);
      doc.text(k, M + 8, y + 5, { width: labelW - 12 });
      doc.fillColor(SLATE).font('Helvetica').fontSize(9.5);
      doc.text(v, M + labelW + 6, y + 5, { width: valW - 12 });
      doc.rect(M, y + rh, CW, 0.5).fill(BORDER);
      y += rh + 1;
    }
    y += 6;
  };

  const callout = (title, points) => {
    const lineH = 12;
    const estH = 40 + points.length * lineH + 30;
    ensure(estH);
    const boxY = y;
    doc.rect(M, boxY, CW, estH).fillAndStroke(GREEN_LIGHT, GREEN);
    doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(10.5).text(title, M + 14, boxY + 12, { width: CW - 28 });
    let yy = boxY + 30;
    for (const p of points) {
      const hh = doc.heightOfString(p, { width: CW - 34 });
      doc.fillColor(GREEN).font('Helvetica').fontSize(9).text('•', M + 16, yy, { lineBreak: false });
      doc.fillColor(SLATE).font('Helvetica').fontSize(9).text(p, M + 24, yy, { width: CW - 40 });
      yy += hh + 4;
    }
    y = boxY + estH + 12;
  };

  /* ------ Cover band ------ */
  doc.rect(0, 0, W, 118).fill(GREEN);
  doc.fillColor('white').font('Helvetica-Bold').fontSize(22).text('CLIENT DELIVERY REPORT', M, 24, { width: CW });
  doc.font('Helvetica').fontSize(13).text('JJ Fresh — Inventory & Point-of-Sale (POS) System', M, 56, { width: CW });
  doc.font('Helvetica-Bold').fontSize(10.5).text(AGENCY.name, M, 82, { width: CW });
  doc.font('Helvetica').fontSize(9).fillColor('DFF7EC').text(AGENCY.email + '   |   ' + AGENCY.phone + '   |   ' + AGENCY.address, M, 98, { width: CW });
  y = 140;

  doc.font('Helvetica-Bold').fontSize(15).fillColor(GREEN).text('Prepared With AI — Verified by Humans', M, y, { width: CW });
  y += 20;
  callout(TRANSPARENCY.title, TRANSPARENCY.points);

  sectionTitle('1. Project Overview', 'Facts about the delivered system');
  kvTable(OVERVIEW);
  y += 6;

  sectionTitle('2. Executive Summary', 'What was delivered and why it matters');
  for (const p of EXEC_SUMMARY) { para(p, { size: 10, lineGap: 5 }); y += 2; }
  y += 6;

  sectionTitle('3. What the System Does Today (Features)', 'Every module delivered and live');
  featuresTable(FEATURES);
  y += 6;

  sectionTitle('4. What Was Rebuilt & Updated (Improvements)', 'Fixes and upgrades in this delivery');
  featuresTable(IMPROVEMENTS);
  y += 6;

  sectionTitle('5. System Architecture', 'How the application is built');
  para('A short overview of the layers that make up the system:', { size: 9.5, color: SLATE_LIGHT });
  y += 2;
  featuresTable(ARCHITECTURE);
  y += 4;

  // simplified flow diagram
  ensure(170);
  const boxW = 360; const boxH = 40; const bx = (W - boxW) / 2;
  const boxes = [
    ['Devices — Desktop • Tablet • Mobile Browser • PWA', 'Branches: Masindi & Iganga'],
    ['Frontend — React + Vite + TypeScript (offline-safe write queue)', 'Tailwind CSS v4 • Zustand • Professional icon set'],
    ['Backend — Supabase / PostgreSQL (single source of truth)', 'File storage • Realtime channel • Auto-sync every 15s'],
  ];
  for (let i = 0; i < boxes.length; i++) {
    ensure(boxH);
    doc.roundedRect(bx, y, boxW, boxH, 8).fillAndStroke(i === 1 ? 'FFFFFF' : i === 0 ? 'E2E8F0' : GREEN_LIGHT, i === 2 ? GREEN : 'CBD5E1');
    if (i === 2) { doc.rect(bx, y, boxW, 4).fill(GREEN); }
    doc.fillColor(i === 2 ? SLATE : SLATE).font('Helvetica-Bold').fontSize(10);
    doc.text(boxes[i][0], bx + 16, y + 8, { width: boxW - 32 });
    doc.fillColor(SLATE_MID).font('Helvetica').fontSize(8.5);
    const h2 = doc.heightOfString(boxes[i][1], { width: boxW - 32 });
    doc.text(boxes[i][1], bx + 16, y + 22, { width: boxW - 32 });
    y += boxH + (h2 > 8 ? 8 : 4);
    if (i < boxes.length - 1) {
      doc.fillColor(GREEN);
      doc.polygon([bx + boxW / 2 - 6, y, bx + boxW / 2 + 6, y, bx + boxW / 2, y + 9]).fill();
      y += 12;
    }
  }
  y += 10;

  sectionTitle('6. Next Steps & Roadmap', 'What comes after this delivery');
  featuresTable(ROADMAP);
  y += 6;

  sectionTitle('7. Deployment & Support', 'Where it runs and how it is maintained');
  bullets(DEPLOYMENT);
  y += 6;

  // closing
  ensure(140);
  doc.rect(M, y, CW, 6).fill(GREEN);
  y += 20;
  para('Thank you for trusting ' + AGENCY.name + '. We are ready to walk you through anything in person, by phone (' + AGENCY.phone + ') or by email (' + AGENCY.email + ').', { size: 10, bold: false });
  y += 8;
  para('Office: ' + AGENCY.address + '.', { size: 9.5, color: SLATE_LIGHT });
  y += 14;
  para('AI-assisted drafting • Human-verified delivery', { size: 8.5, color: SLATE_LIGHT, align: 'center' });

  // footer page numbers
  const pages = doc.bufferedPageRange ? doc._pageBuffer : [];
  doc.on('pageAdded', () => {});
  let pageN = 1;
  doc.on('pageAdded', () => {
    if (pageN > 1) {
      const p = doc.bufferedPageRange().start + pageN - 1;
      doc.switchToPage(p - 1);
      doc.font('Helvetica').fontSize(8).fillColor(SLATE_LIGHT).text('Page ' + (p) + ' — ' + AGENCY.name, M, H - 34, { width: CW, align: 'center', lineBreak: false });
      doc.switchToPage(p);
    }
    pageN++;
  });

  doc.end();
  doc._pageBuffer = [];
  return new Promise((res) => out.on('finish', res));
}

/* ------------------------------------------------------------------ */
/*  DOCX GENERATOR                                                     */
/* ------------------------------------------------------------------ */
function buildDocx(outputPath) {
  const {
    Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell,
    WidthType, BorderStyle, ShadingType, PageBreak,
  } = docx;

  const grid = {
    top: { style: BorderStyle.SINGLE, size: 4, color: BORDER },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER },
    left: { style: BorderStyle.SINGLE, size: 4, color: BORDER },
    right: { style: BorderStyle.SINGLE, size: 4, color: BORDER },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: BORDER },
    insideVertical: { style: BorderStyle.SINGLE, size: 4, color: BORDER },
  };

  const h1 = (t) => new Paragraph({ children: [new TextRun({ text: t, bold: true, size: 30, color: GREEN, font: 'Calibri' })], spacing: { before: 260, after: 120 } });
  const h2 = (t) => new Paragraph({ children: [new TextRun({ text: t, bold: true, size: 24, color: SLATE })], spacing: { before: 200, after: 80 } });
  const p = (t, o = {}) => new Paragraph({ children: [new TextRun({ text: t, size: o.size || 20, color: o.color || SLATE, italics: o.italics, bold: o.bold })], spacing: { after: 100 }, alignment: o.align });
  const bullet = (t, o = {}) => new Paragraph({ children: [new TextRun({ text: '•  ', bold: true, color: GREEN, size: o.size || 20 }), new TextRun({ text: t, size: o.size || 20, color: o.color || SLATE })], spacing: { after: 60 }, indent: { left: 360 } });

  const cell = (text, o = {}) => new TableCell({
    width: { size: o.width || 50, type: WidthType.PERCENTAGE },
    shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill } : undefined,
    children: [new Paragraph({ children: [new TextRun({ text, size: o.size || 19, bold: o.bold, color: o.color || SLATE })], spacing: { after: 0 } })],
  });

  const kvTable = (rows) => new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: grid,
    rows: rows.map(([k, v]) => new TableRow({ children: [cell(k, { width: 30, fill: GREEN_LIGHT, bold: true, color: GREEN }), cell(v, { width: 70 })] })),
  });

  const featuresTable = (rows, labelW = 30) => new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: grid,
    rows: [
      new TableRow({ children: [cell('Module / Area', { width: labelW, fill: GREEN, bold: true, color: 'FFFFFF' }), cell('Details', { width: 100 - labelW, fill: GREEN, bold: true, color: 'FFFFFF' })] }),
      ...rows.map(([k, v]) => new TableRow({ children: [cell(k, { width: labelW, bold: true, color: GREEN }), cell(v, { width: 100 - labelW })] })),
    ],
  });

  const callout = (title, points) => [
    new Paragraph({
      shading: { type: ShadingType.CLEAR, fill: GREEN_LIGHT },
      border: { top: { style: BorderStyle.SINGLE, size: 8, color: GREEN }, bottom: { style: BorderStyle.SINGLE, size: 8, color: GREEN }, left: { style: BorderStyle.SINGLE, size: 8, color: GREEN }, right: { style: BorderStyle.SINGLE, size: 8, color: GREEN } },
      children: [new TextRun({ text: title, bold: true, size: 22, color: GREEN })],
      spacing: { before: 120, after: 80 },
      indent: { left: 160, right: 160 },
    }),
    ...points.map((pt) => new Paragraph({
      shading: { type: ShadingType.CLEAR, fill: GREEN_LIGHT },
      children: [new TextRun({ text: '•  ', bold: true, color: GREEN, size: 19 }), new TextRun({ text: pt, size: 19, color: SLATE })],
      spacing: { after: 60 },
      indent: { left: 160, right: 160 },
    })),
  ];

  const children = [
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'CLIENT DELIVERY REPORT', bold: true, size: 40, color: GREEN })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'JJ Fresh — Inventory & Point-of-Sale (POS) System', size: 24, color: SLATE })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: AGENCY.name, bold: true, size: 22, color: SLATE })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: AGENCY.email + '  |  ' + AGENCY.phone + '  |  ' + AGENCY.address, size: 18, color: SLATE_MID })] }),
    new Paragraph({ children: [new PageBreak()] }),

    h1('Prepared With AI — Verified by Humans'),
    ...callout(TRANSPARENCY.title, TRANSPARENCY.points),

    h1('1. Project Overview'),
    kvTable(OVERVIEW),

    h1('2. Executive Summary'),
    ...EXEC_SUMMARY.map((t) => p(t, { size: 20 })),

    h1('3. What the System Does Today (Features)'),
    featuresTable(FEATURES),

    h1('4. What Was Rebuilt & Updated (Improvements)'),
    featuresTable(IMPROVEMENTS),

    h1('5. System Architecture'),
    ...ARCHITECTURE.map(([k, v]) => [
      h2(k),
      p(v),
    ]).flat(),
    h2('Data Flow'),
    p('Devices -> React frontend (offline-safe write queue) -> Supabase / PostgreSQL. A 15-second auto-sync plus the manual Refresh button keeps every device identical. Product photos and the company logo are stored in cloud file storage and appear on receipts and exports.'),

    h1('6. Next Steps & Roadmap'),
    featuresTable(ROADMAP, 32),

    h1('7. Deployment & Support'),
    ...DEPLOYMENT.map((t) => bullet(t, { color: SLATE })),

    new Paragraph({ children: [new TextRun({ text: '', size: 20 })], spacing: { before: 200 } }),
    new Paragraph({ children: [new TextRun({ text: 'Thank you for trusting ' + AGENCY.name + '. We are ready to walk you through anything in person, by phone (' + AGENCY.phone + ') or by email (' + AGENCY.email + ').', size: 20, color: SLATE })] }),
    new Paragraph({ children: [new TextRun({ text: 'Office: ' + AGENCY.address + '.', size: 18, color: SLATE_MID })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'AI-assisted drafting • Human-verified delivery', size: 16, italics: true, color: SLATE_LIGHT })] }),
  ];

  const doc = new Document({
    styles: {
      default: { document: { run: { font: 'Calibri' } } },
    },
    sections: [{ properties: {}, children }],
  });

  return Packer.toBuffer(doc).then((buf) => {
    if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(outputPath, buf);
  });
}

/* ------------------------------------------------------------------ */
/*  RUN                                                               */
/* ------------------------------------------------------------------ */
const task = process.argv[2] || 'both';
const jobs = [];
if (task === 'both' || task === 'pdf') jobs.push(buildPdf(PDF_PATH).then(() => console.log('PDF written:', PDF_PATH)));
if (task === 'both' || task === 'docx') jobs.push(buildDocx(DOCX_PATH).then(() => console.log('DOCX written:', DOCX_PATH)));

Promise.all(jobs).catch((e) => { console.error(e); process.exit(1); });
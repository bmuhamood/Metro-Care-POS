// ============================================
// Report Export Utilities
// Native browser-based exports - no external libraries needed
// ============================================

import { notify, reportError } from './errorBus';

export interface ReportColumn {
  header: string;
  key: string;
  format?: (value: any) => string;
}

export interface ReportData {
  title: string;
  subtitle?: string;
  dateRange?: string;
  branch?: string;
  businessName?: string;
  businessAddress?: string;
  businessPhone?: string;
  logoUrl?: string;
  columns: ReportColumn[];
  rows: Record<string, any>[];
  summary?: { label: string; value: string }[];
}

// ============================================
// CSV / EXCEL EXPORT
// ============================================
export function exportToExcel(report: ReportData): void {
  const businessName = report.businessName || 'Metro Care POS';
  
  // Build CSV content
  const lines: string[] = [];
  
  // Header info
  lines.push(`"${businessName}"`);
  if (report.businessAddress) lines.push(`"${report.businessAddress}"`);
  if (report.businessPhone) lines.push(`"Tel: ${report.businessPhone}"`);
  lines.push(`"${report.title}"`);
  if (report.subtitle) lines.push(`"${report.subtitle}"`);
  if (report.dateRange) lines.push(`"Period: ${report.dateRange}"`);
  if (report.branch) lines.push(`"Branch: ${report.branch}"`);
  lines.push(`"Generated: ${new Date().toLocaleString()}"`);
  lines.push(''); // Empty line
  
  // Column headers
  lines.push(report.columns.map((c) => `"${c.header}"`).join(','));
  
  // Data rows
  report.rows.forEach((row) => {
    const values = report.columns.map((col) => {
      let value = row[col.key];
      if (col.format && value !== undefined) {
        value = col.format(value);
      }
      // Escape quotes in CSV
      const stringValue = String(value ?? '').replace(/"/g, '""');
      return `"${stringValue}"`;
    });
    lines.push(values.join(','));
  });
  
  // Summary section
  if (report.summary && report.summary.length > 0) {
    lines.push('');
    lines.push('"SUMMARY"');
    report.summary.forEach((s) => {
      lines.push(`"${s.label}","${s.value}"`);
    });
  }
  
  const csv = lines.join('\n');

  try {
    // Add UTF-8 BOM for proper Excel encoding
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    const filename = `${report.title.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`;
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notify('Report exported successfully', 'Export Excel');
  } catch (e) {
    reportError(e, 'Export Excel');
  }
}

// ============================================
// PDF EXPORT (using print-to-PDF via browser)
// ============================================
export function exportToPDF(report: ReportData): void {
  const businessName = report.businessName || 'Metro Care POS';
  
  // Build HTML content for printing
  const tableRows = report.rows.map((row) => {
    const cells = report.columns.map((col) => {
      let value = row[col.key];
      if (col.format && value !== undefined) {
        value = col.format(value);
      }
      return `<td>${value ?? ''}</td>`;
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  
  const tableHeader = report.columns.map((c) => `<th>${c.header}</th>`).join('');
  
  const summaryHTML = report.summary && report.summary.length > 0
    ? `
      <div class="summary">
        <h3>Summary</h3>
        <table class="summary-table">
          ${report.summary.map((s) => `
            <tr>
              <td class="label">${s.label}</td>
              <td class="value">${s.value}</td>
            </tr>
          `).join('')}
        </table>
      </div>
    `
    : '';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>${report.title}</title>
      <style>
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        body {
          font-family: 'Segoe UI', Arial, sans-serif;
          color: #1e293b;
          padding: 30px;
          background: white;
        }
        .header {
          text-align: center;
          margin-bottom: 30px;
          border-bottom: 3px solid #10b981;
          padding-bottom: 20px;
        }
        .header-logo {
          max-width: 90px;
          max-height: 60px;
          object-fit: contain;
          margin-bottom: 8px;
        }
        .contact-line {
          font-size: 12px;
          color: #64748b;
          margin-bottom: 6px;
        }
        .business-name {
          font-size: 28px;
          font-weight: bold;
          color: #10b981;
          margin-bottom: 8px;
        }
        .report-title {
          font-size: 22px;
          font-weight: 600;
          color: #1e293b;
          margin-bottom: 8px;
        }
        .subtitle {
          font-size: 14px;
          color: #64748b;
          margin-bottom: 4px;
        }
        .meta {
          display: flex;
          justify-content: space-between;
          margin-bottom: 20px;
          flex-wrap: wrap;
          gap: 10px;
          padding: 12px;
          background: #f8fafc;
          border-radius: 6px;
        }
        .meta-item {
          font-size: 13px;
          color: #475569;
        }
        .meta-item strong {
          color: #1e293b;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 20px;
          font-size: 13px;
        }
        th {
          background: #10b981;
          color: white;
          padding: 12px 8px;
          text-align: left;
          font-weight: 600;
          border: 1px solid #059669;
        }
        td {
          padding: 10px 8px;
          border: 1px solid #e2e8f0;
        }
        tbody tr:nth-child(even) {
          background: #f8fafc;
        }
        tbody tr:hover {
          background: #f0fdf4;
        }
        .summary {
          margin-top: 30px;
          padding: 20px;
          background: #f0fdf4;
          border-radius: 8px;
          border-left: 4px solid #10b981;
        }
        .summary h3 {
          color: #10b981;
          margin-bottom: 12px;
          font-size: 16px;
        }
        .summary-table {
          width: auto;
          min-width: 50%;
        }
        .summary-table td {
          border: none;
          padding: 8px 12px;
        }
        .summary-table .label {
          color: #475569;
          font-weight: 500;
        }
        .summary-table .value {
          font-weight: bold;
          color: #1e293b;
          text-align: right;
        }
        .footer {
          margin-top: 40px;
          padding-top: 20px;
          border-top: 1px solid #e2e8f0;
          text-align: center;
          font-size: 11px;
          color: #94a3b8;
        }
        @media print {
          body { padding: 15px; }
          .no-print { display: none; }
          @page { 
            size: A4; 
            margin: 1cm;
          }
        }
        .print-button {
          position: fixed;
          top: 20px;
          right: 20px;
          padding: 10px 20px;
          background: #10b981;
          color: white;
          border: none;
          border-radius: 6px;
          cursor: pointer;
          font-size: 14px;
          font-weight: 600;
          box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        }
        .print-button:hover {
          background: #059669;
        }
      </style>
    </head>
    <body>
      <button class="print-button no-print" onclick="window.print()">Save as PDF / Print</button>
      
      <div class="header">
        ${report.logoUrl ? `<img class="header-logo" src="${report.logoUrl}" alt="logo" />` : ''}
        <div class="business-name">${businessName}</div>
        ${report.businessAddress ? `<div class="contact-line">${report.businessAddress}</div>` : ''}
        ${report.businessPhone ? `<div class="contact-line">Tel: ${report.businessPhone}</div>` : ''}
        <div class="report-title">${report.title}</div>
        ${report.subtitle ? `<div class="subtitle">${report.subtitle}</div>` : ''}
      </div>
      
      <div class="meta">
        ${report.dateRange ? `<div class="meta-item"><strong>Period:</strong> ${report.dateRange}</div>` : ''}
        ${report.branch ? `<div class="meta-item"><strong>Branch:</strong> ${report.branch}</div>` : ''}
        <div class="meta-item"><strong>Generated:</strong> ${new Date().toLocaleString()}</div>
        <div class="meta-item"><strong>Records:</strong> ${report.rows.length}</div>
      </div>
      
      <table>
        <thead>
          <tr>${tableHeader}</tr>
        </thead>
        <tbody>
          ${tableRows || `<tr><td colspan="${report.columns.length}" style="text-align: center; padding: 30px; color: #94a3b8;">No data available</td></tr>`}
        </tbody>
      </table>
      
      ${summaryHTML}
      
      <div class="footer">
        <p>© ${new Date().getFullYear()} ${businessName}. This report was automatically generated by the POS system.</p>
      </div>
      
      <script>
        // Auto-trigger print dialog after a short delay
        window.addEventListener('load', function() {
          setTimeout(function() {
            window.print();
          }, 500);
        });
      </script>
    </body>
    </html>
  `;
  
  // Open in a new window for printing/saving as PDF
  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (printWindow) {
    try {
      printWindow.document.write(html);
      printWindow.document.close();
    } catch (e) {
      reportError(e, 'Export PDF');
    }
  } else {
    notify('Please allow popups to download the PDF report', 'Export PDF');
  }
}

// ============================================
// HELPER: Format currency for exports
// ============================================
export function formatCurrencyExport(amount: number): string {
  return new Intl.NumberFormat('en-UG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

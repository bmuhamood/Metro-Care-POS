import React, { useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { api } from '../../services/api';
import { useStore } from '../../store/useStore';
import { notifySuccess, reportError } from '../../utils/errorBus';
import { Product, Category, Supplier } from '../../types';
import { generateUniqueSku } from '../../utils/sku';
import {
  IMPORT_COLUMNS, IMPORT_TEMPLATE_CSV, IMPORT_UNITS_HELP,
  ParsedProductRow, parseProductRows, readProductSheet,
} from '../../utils/productImport';

export const ProductBulkImport: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { products, categories, suppliers, branches, currentUser, settings } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ParsedProductRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: number; failed: string[]; warnings: string[] } | null>(null);

  const validRows = useMemo(() => rows.filter((r) => r.rowNumber > 0 && r.errors.length === 0), [rows]);
  const errorRows = useMemo(() => rows.filter((r) => r.errors.length > 0), [rows]);

  const downloadTemplate = () => {
    const blob = new Blob(['\uFEFF' + IMPORT_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'metro-care-products-template.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const pickFile = async (file?: File) => {
    if (!file) return;
    setFileError(''); setResult(null); setRows([]); setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const sheet = readProductSheet(new Uint8Array(buf), file.name);
      if (sheet.error) { setFileError(sheet.error); return; }
      const defaultBranch = branches.find((b) => b.id === currentUser?.branchId)?.name || branches[0]?.name || '';
      setRows(parseProductRows(sheet.rows, defaultBranch, settings.taxRate));
    } catch (e) {
      setFileError(e instanceof Error ? e.message : 'Could not read the file.');
    }
  };

  const runImport = async () => {
    if (!validRows.length) return;
    setBusy(true);
    const failed: string[] = [];
    const warnings: string[] = [];
    let ok = 0;
    const catMap = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c]));
    const supMap = new Map(suppliers.map((s) => [s.name.trim().toLowerCase(), s]));
    const branchMap = new Map(branches.map((b) => [b.name.trim().toLowerCase(), b]));
    const seenSku = new Set(products.map((p) => p.sku.trim().toLowerCase()));
    const seenName = new Set(products.map((p) => p.name.trim().toLowerCase()));

    for (const r of validRows) {
      let productSaved = false;
      try {
        const sku = r.sku || generateUniqueSku(seenSku);
        if (seenSku.has(sku.toLowerCase()) || seenName.has(r.name.toLowerCase())) {
          failed.push(`Row ${r.rowNumber}: "${r.name}" skipped — duplicate SKU or product name`);
          continue;
        }
        let categoryId = '';
        if (r.categoryName) {
          const key = r.categoryName.toLowerCase();
          let cat: Category | undefined = catMap.get(key);
          if (!cat) {
            cat = { id: crypto.randomUUID(), name: r.categoryName, description: '', isActive: true };
            await api.saveCategory(cat);
            catMap.set(key, cat);
          }
          categoryId = cat.id;
        }
        let supplierId = '';
        if (r.supplierName) {
          const key = r.supplierName.toLowerCase();
          let sup: Supplier | undefined = supMap.get(key);
          if (!sup) {
            sup = {
              id: crypto.randomUUID(), name: r.supplierName, contactPerson: '', phone: '',
              email: '', address: '', isActive: true, createdAt: new Date().toISOString(),
            };
            await api.saveSupplier(sup);
            supMap.set(key, sup);
          }
          supplierId = sup.id;
        }
        const product: Product = {
          id: crypto.randomUUID(),
          name: r.name, sku, barcode: r.barcode,
          categoryId, supplierId, description: r.description,
          buyingPrice: r.buyingPrice, sellingPrice: r.sellingPrice,
          vatPercent: r.vatPercent, minimumStock: r.minimumStock,
          expiryDate: r.expiryDate, imageUrl: r.imageUrl, isActive: r.isActive,
          createdAt: new Date().toISOString(),
          baseUnit: r.baseUnit,
          sellingUnits: r.sellingUnits,
          purchaseUnits: r.purchaseUnits,
        };
        const costWarning = await api.saveProduct(product);
        productSaved = true;
        if (costWarning) warnings.push(`Row ${r.rowNumber} (${r.name}): ${costWarning}`);
        if (r.initialStock > 0) {
          const branch = branchMap.get(r.branchName.toLowerCase()) || branches.find((b) => b.id === currentUser?.branchId) || branches[0];
          if (!branch) throw new Error('No branch available for initial stock');
          await api.adjustStock({
            branchId: branch.id, productId: product.id, mode: 'opening',
            qty: r.initialStock, reason: 'Initial stock on bulk product import',
          });
        }
        seenSku.add(sku.toLowerCase());
        seenName.add(r.name.toLowerCase());
        ok++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Import failed';
        if (productSaved) {
          warnings.push(`Row ${r.rowNumber} (${r.name}): product was saved, but initial stock could not be added (${msg}). Add stock from the product list.`);
          ok++;
        } else {
          failed.push(`Row ${r.rowNumber}: ${msg}`);
        }
      }
    }

    try {
      await useStore.getState().refresh([
        'products', 'categories', 'suppliers', 'branch_stock', 'stock_movements',
      ]);
    } catch (e) {
      reportError(e, 'Refresh after bulk import');
    }
    setBusy(false);
    setResult({ ok, failed, warnings });
    if (ok > 0) notifySuccess(`Imported ${ok} product${ok === 1 ? '' : 's'}.`, 'Products');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={20} className="text-emerald-500" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Bulk import products</h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 text-sm text-emerald-900 dark:text-emerald-200 space-y-2">
            <p className="font-semibold">Uses the same fields as Add Product:</p>
            <p className="text-xs leading-relaxed">{IMPORT_COLUMNS.join(' · ')}</p>
            <p className="text-xs leading-relaxed">{IMPORT_UNITS_HELP}</p>
            <button onClick={downloadTemplate}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs">
              <Download size={14} /> Download CSV template
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls,text/csv" className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0])} />
            <button onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-sm font-semibold">
              <Upload size={16} /> Choose CSV / Excel file
            </button>
            {fileName ? <span className="text-sm text-slate-600 dark:text-slate-300">{fileName}</span> : null}
          </div>

          {fileError ? (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-sm">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" /> {fileError}
            </div>
          ) : null}

          {rows.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{rows.length} row(s) found</span>
                <span className="text-emerald-600 dark:text-emerald-400">{validRows.length} ready</span>
                {errorRows.length > 0 ? <span className="text-red-600 dark:text-red-400">{errorRows.length} need fixing</span> : null}
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="p-2">Row</th><th className="p-2">Name *</th><th className="p-2">SKU</th>
                      <th className="p-2">Barcode</th><th className="p-2">Category</th>
                      <th className="p-2">Selling *</th><th className="p-2">Initial stock</th><th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {rows.slice(0, 12).map((r) => (
                      <tr key={r.rowNumber} className={r.errors.length ? 'bg-red-50/60 dark:bg-red-900/10' : ''}>
                        <td className="p-2">{r.rowNumber}</td>
                        <td className="p-2 font-medium">{r.name || '—'}</td>
                        <td className="p-2">{r.sku || 'auto'}</td>
                        <td className="p-2">{r.barcode || '—'}</td>
                        <td className="p-2">{r.categoryName || '—'}</td>
                        <td className="p-2">{r.sellingPrice}</td>
                        <td className="p-2">{r.initialStock}</td>
                        <td className="p-2">
                          {r.errors.length ? (
                            <span className="text-red-600 dark:text-red-400">{r.errors.join('; ')}</span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">Ready</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 12 ? <p className="p-2 text-xs text-slate-500">Showing first 12 rows…</p> : null}
              </div>
            </>
          ) : null}

          {result ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2 text-sm">
              <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 size={18} /> {result.ok} product{result.ok === 1 ? '' : 's'} imported
              </div>
              {result.failed.length ? (
                <div className="text-red-600 dark:text-red-400 space-y-1">
                  <p className="font-semibold">{result.failed.length} row(s) skipped:</p>
                  <ul className="list-disc pl-5 text-xs max-h-40 overflow-y-auto">
                    {result.failed.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
              ) : null}
              {result.warnings.length ? (
                <div className="text-amber-700 dark:text-amber-300 space-y-1">
                  <p className="font-semibold">Saved with notes:</p>
                  <ul className="list-disc pl-5 text-xs max-h-40 overflow-y-auto">
                    {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-3 px-5 py-4 border-t border-slate-200 dark:border-slate-700">
          <button onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-sm">
            Close
          </button>
          <button onClick={runImport} disabled={!validRows.length || busy}
            className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold">
            {busy ? 'Importing…' : `Import ${validRows.length} product${validRows.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};

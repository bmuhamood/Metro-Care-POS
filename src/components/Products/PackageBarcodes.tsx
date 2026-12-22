import React, { useEffect, useState, lazy, Suspense } from 'react';
import { Barcode, Camera, Plus, Trash2, AlertCircle } from 'lucide-react';
import { Product, ProductBarcode } from '../../types';
import { api } from '../../services/api';
import { reportError } from '../../utils/errorBus';

const BarcodeScannerModal = lazy(() => import('../POS/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal })));

interface Props {
  product: Product;
}

/** Manage multiple package barcodes per product (e.g. 500ml bottle vs carton), each mapped to a selling unit. */
export const PackageBarcodes: React.FC<Props> = ({ product }) => {
  const [rows, setRows] = useState<ProductBarcode[]>([]);
  const [code, setCode] = useState('');
  const [unitId, setUnitId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  const units = (product.sellingUnits || []).length
    ? product.sellingUnits || []
    : [{ id: 'base', label: (product.baseUnit || 'piece').toUpperCase(), factorToBase: 1, isDefault: true }];

  const refresh = async () => {
    try {
      const all = await api.listProductBarcodes();
      setRows(all.filter((r) => r.productId === product.id));
    } catch (e) {
      reportError(e, 'Load package barcodes');
    }
  };

  useEffect(() => { refresh(); }, [product.id]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = code.trim();
    if (!value) return;
    setError('');
    if (value === product.barcode) {
      setError('This is already the product’s primary barcode. Enter an additional package barcode.');
      return;
    }
    if (rows.some((r) => r.barcode === value)) {
      setError(`Barcode "${value}" is already assigned to a package of this product.`);
      return;
    }
    const unit = units.find((u) => u.id === unitId) || units.find((u) => u.isDefault) || units[0];
    setBusy(true);
    try {
      await api.addProductBarcode({
        productId: product.id,
        barcode: value,
        unitId: unit.id === 'base' ? undefined : unit.id,
        unitLabel: unit.label,
      });
      setCode('');
      await refresh();
    } catch (err: any) {
      const msg = /duplicate|unique/i.test(err?.message || '')
        ? `Barcode "${value}" is already used by another product in this business.`
        : err?.message || 'Could not save barcode.';
      setError(msg);
      reportError(err, 'Add package barcode');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError('');
    try {
      await api.deleteProductBarcode(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete barcode.');
      reportError(err, 'Delete package barcode');
    }
  };

  return (
    <div className="mt-6 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60">
      <div className="flex items-center gap-2 mb-2">
        <Barcode size={18} className="text-emerald-600" />
        <h3 className="font-semibold text-slate-800 dark:text-white">Package Barcodes</h3>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Give each sellable pack its own scannable barcode (e.g. 500ml bottle, 1L, carton of 12) and map it to a selling unit.
        Stock is deducted using that unit’s base conversion.
      </p>

      <div className="space-y-1.5 mb-3 text-sm">
        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
          <span className="font-medium">{product.barcode || '—'}</span>
          <span className="text-xs text-slate-500">Primary barcode · base unit</span>
        </div>
        {rows.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            <div className="min-w-0">
              <span className="font-medium">{r.barcode}</span>
              <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                {r.unitLabel || 'Base unit'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => remove(r.id)}
              aria-label={`Delete barcode ${r.barcode}`}
              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>

      <form onSubmit={add} className="space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Scan or type package barcode…"
            className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:border-emerald-500"
          />
          <button
            type="button"
            onClick={() => setShowScanner(true)}
            title="Scan barcode with camera"
            aria-label="Scan package barcode with camera"
            className="px-2.5 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 text-xs font-semibold"
          >
            <Camera size={15} /> Scan
          </button>
        </div>
        <div className="flex gap-2">
          <select
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="">Selling unit (default: base)</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.label}</option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy || !code.trim()}
            className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-emerald-600 dark:hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-semibold flex items-center gap-1"
          >
            <Plus size={15} /> Add
          </button>
        </div>
      </form>
      {error && (
        <p className="mt-2 text-xs text-red-600 flex items-center gap-1">
          <AlertCircle size={13} /> {error}
        </p>
      )}

      {showScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            onDetected={(value) => { setCode(value.trim()); setShowScanner(false); }}
            onClose={() => setShowScanner(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

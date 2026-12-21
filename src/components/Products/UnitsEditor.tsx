import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ProductSellingUnit, ProductPurchaseUnit } from '../../types';
import { UG_WEIGHT_PRESETS } from '../../utils/units';

const BASE_UNITS = ['piece', 'kg', 'g', 'l', 'ml', 'm', 'cm'];
const input =
  'w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `u-${Date.now()}`;

interface Props {
  baseUnit: string;
  sellingUnits: ProductSellingUnit[];
  purchaseUnits: ProductPurchaseUnit[];
  basePrice: number;
  onChange: (v: { baseUnit: string; sellingUnits: ProductSellingUnit[]; purchaseUnits: ProductPurchaseUnit[] }) => void;
}

/** Base unit + the ways this product is sold and bought. Stock is always kept in the base unit. */
export const UnitsEditor: React.FC<Props> = ({ baseUnit, sellingUnits, purchaseUnits, basePrice, onChange }) => {
  const set = (patch: Partial<{ baseUnit: string; sellingUnits: ProductSellingUnit[]; purchaseUnits: ProductPurchaseUnit[] }>) =>
    onChange({ baseUnit, sellingUnits, purchaseUnits, ...patch });
  const BU = baseUnit.toUpperCase();

  const addPresets = () => {
    const have = new Set(sellingUnits.map((u) => u.id));
    const add = UG_WEIGHT_PRESETS.filter((p) => !have.has(p.id)).map((p) => ({ id: p.id, label: p.label, factorToBase: p.factorToBase }));
    set({ sellingUnits: [...sellingUnits, ...add] });
  };

  const upSell = (i: number, patch: Partial<ProductSellingUnit>) =>
    set({ sellingUnits: sellingUnits.map((u, idx) => (idx === i ? { ...u, ...patch } : u)) });
  const upBuy = (i: number, patch: Partial<ProductPurchaseUnit>) =>
    set({ purchaseUnits: purchaseUnits.map((u, idx) => (idx === i ? { ...u, ...patch } : u)) });

  return (
    <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-600 p-4 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Stock is counted in</label>
          <select value={baseUnit} onChange={(e) => set({ baseUnit: e.target.value })} className={input}>
            {BASE_UNITS.map((u) => (
              <option key={u} value={u}>{u === 'piece' ? 'Pieces' : u.toUpperCase()}</option>
            ))}
          </select>
        </div>
        <p className="text-xs text-slate-500 flex-1 min-w-48">
          Example: rice counted in KG. A 100 KG bag adds 100; selling 0.25 KG takes off 0.25. Stock never needs converting by hand.
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Selling units (buttons at the till)</p>
          <div className="flex gap-2">
            {baseUnit === 'kg' && (
              <button type="button" onClick={addPresets} className="text-xs font-bold text-emerald-700 border border-emerald-300 rounded-lg px-2 py-1 hover:bg-emerald-50">
                + Quarter, Half, 1 KG … 10 KG
              </button>
            )}
            <button
              type="button"
              onClick={() => set({ sellingUnits: [...sellingUnits, { id: `u-${Date.now()}`, label: '', factorToBase: 1 }] })}
              className="text-xs font-bold text-emerald-700 border border-emerald-300 rounded-lg px-2 py-1 hover:bg-emerald-50 inline-flex items-center gap-1"
            >
              <Plus size={12} /> Add unit
            </button>
          </div>
        </div>
        {sellingUnits.length === 0 ? (
          <p className="text-xs text-slate-500">Only 1 {BU === 'PIECE' ? 'piece' : BU} will be offered. Add units to sell in parts or packs.</p>
        ) : (
          <div className="space-y-2">
            <div className="hidden sm:grid grid-cols-12 gap-2 text-xs font-semibold text-slate-500">
              <span className="col-span-4">Button label</span><span className="col-span-3">Size in {BU}</span><span className="col-span-4">Price (blank = automatic)</span>
            </div>
            {sellingUnits.map((u, i) => (
              <div key={u.id + i} className="grid grid-cols-12 gap-2 items-center">
                <input className={`${input} col-span-12 sm:col-span-4`} placeholder="e.g. Half KG" value={u.label}
                  onChange={(e) => upSell(i, { label: e.target.value, id: u.id.startsWith('u-') ? slug(e.target.value) || u.id : u.id })} />
                <input className={`${input} col-span-5 sm:col-span-3`} type="number" min="0.0001" step="any" value={u.factorToBase}
                  onChange={(e) => upSell(i, { factorToBase: Number(e.target.value) })} />
                <input className={`${input} col-span-5 sm:col-span-4`} type="number" min="0" placeholder={String(Math.round(basePrice * (u.factorToBase || 0)))}
                  value={u.price ?? ''} onChange={(e) => upSell(i, { price: e.target.value === '' ? undefined : Number(e.target.value) })} />
                <button type="button" className="col-span-2 sm:col-span-1 text-red-500 flex justify-center" aria-label="Remove unit"
                  onClick={() => set({ sellingUnits: sellingUnits.filter((_, idx) => idx !== i) })}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Buying units (when stock arrives)</p>
          <button
            type="button"
            onClick={() => set({ purchaseUnits: [...purchaseUnits, { id: `p-${Date.now()}`, label: '', factorToBase: 1 }] })}
            className="text-xs font-bold text-emerald-700 border border-emerald-300 rounded-lg px-2 py-1 hover:bg-emerald-50 inline-flex items-center gap-1"
          >
            <Plus size={12} /> Add unit
          </button>
        </div>
        {purchaseUnits.map((u, i) => (
          <div key={u.id + i} className="grid grid-cols-12 gap-2 items-center mb-2">
            <input className={`${input} col-span-6`} placeholder="e.g. Full bag" value={u.label}
              onChange={(e) => upBuy(i, { label: e.target.value, id: u.id.startsWith('p-') ? slug(e.target.value) || u.id : u.id })} />
            <input className={`${input} col-span-4`} type="number" min="0.0001" step="any" value={u.factorToBase}
              onChange={(e) => upBuy(i, { factorToBase: Number(e.target.value) })} />
            <span className="col-span-1 text-xs text-slate-500">{BU}</span>
            <button type="button" className="col-span-1 text-red-500 flex justify-center" aria-label="Remove unit"
              onClick={() => set({ purchaseUnits: purchaseUnits.filter((_, idx) => idx !== i) })}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
    </div>
  );
};

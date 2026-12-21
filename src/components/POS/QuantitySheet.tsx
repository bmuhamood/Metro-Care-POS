import React, { useState } from 'react';
import { X, Minus, Plus, ShoppingCart } from 'lucide-react';
import type { Product } from '../../types';
import { formatCurrency, formatQuantity } from '../../data/seedData';

export interface SheetUnit { id: string; label: string; factor: number }

interface Props {
  product: Product;
  units: SheetUnit[];
  /** price of ONE selling unit */
  priceOf: (u: SheetUnit) => number;
  /** how much of the base unit can still be sold (Infinity when negative stock is allowed) */
  freeBase: number;
  onAdd: (unit: SheetUnit, qty: number) => void;
  onClose: () => void;
}

const MONEY = [500, 1000, 2000, 5000, 10000, 20000];
const WEIGHT_UNITS = ['kg', 'g', 'l', 'ml', 'm', 'cm'];

/**
 * "How much?" screen. Big buttons with the price printed on them, so anyone can use it without typing.
 * Three ways to choose: a ready-made size, "customer pays this much money", or any other quantity.
 */
export const QuantitySheet: React.FC<Props> = ({ product, units, priceOf, freeBase, onAdd, onClose }) => {
  const base = units.find((u) => u.factor === 1) || units[0];
  const baseName = (product.baseUnit || 'piece').toUpperCase();
  const sellsByMeasure = WEIGHT_UNITS.includes((product.baseUnit || '').toLowerCase());
  const [count, setCount] = useState(1);
  const [money, setMoney] = useState('');
  const [other, setOther] = useState('');
  const basePrice = base ? priceOf(base) / (base.factor || 1) : 0;

  const fits = (u: SheetUnit, n: number) => n * u.factor <= freeBase + 1e-9;
  const moneyNum = Math.max(0, Math.round(Number(money) || 0));
  const moneyQty = basePrice > 0 ? Math.floor((moneyNum / basePrice) * 1000) / 1000 : 0;
  const moneyTotal = Math.round(moneyQty * basePrice);
  const otherNum = Number(other);
  const otherOk = Number.isFinite(otherNum) && otherNum > 0;

  const big = 'rounded-2xl border-2 font-extrabold transition-all active:scale-95 outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/60';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={`How much ${product.name}?`}>
      <div className="bg-white dark:bg-slate-800 w-full sm:max-w-3xl max-h-[96vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl shadow-2xl">
        <div className="sticky top-0 bg-white dark:bg-slate-800 z-10 flex items-center gap-4 p-4 border-b border-slate-200 dark:border-slate-700">
          <div className="w-20 h-20 rounded-2xl bg-slate-100 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
            {product.imageUrl ? <img src={product.imageUrl} alt="" className="w-full h-full object-cover" /> : <ShoppingCart size={36} className="text-slate-400" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-tight">{product.name}</p>
            <p className="text-lg text-slate-600 dark:text-slate-300">
              {Number.isFinite(freeBase) ? <>In stock: <strong>{formatQuantity(Math.max(0, freeBase))} {baseName}</strong></> : 'Selling'}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center"><X size={28} /></button>
        </div>

        <div className="p-4 space-y-6">
          {/* 1. How many? */}
          <div>
            <p className="text-xl font-extrabold text-slate-800 dark:text-slate-100 mb-2">1. How many?</p>
            <div className="flex items-center justify-center gap-4">
              <button onClick={() => setCount(Math.max(1, count - 1))} aria-label="One less" className={`${big} w-16 h-16 flex items-center justify-center bg-slate-100 dark:bg-slate-700 border-slate-300 dark:border-slate-600`}><Minus size={30} /></button>
              <span className="text-5xl font-black tabular-nums w-24 text-center text-slate-900 dark:text-white">{count}</span>
              <button onClick={() => setCount(count + 1)} aria-label="One more" className={`${big} w-16 h-16 flex items-center justify-center bg-slate-100 dark:bg-slate-700 border-slate-300 dark:border-slate-600`}><Plus size={30} /></button>
            </div>
          </div>

          {/* 2. Pick the size */}
          <div>
            <p className="text-xl font-extrabold text-slate-800 dark:text-slate-100 mb-2">2. Tap the size the customer wants</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {units.map((u) => {
                const ok = fits(u, count);
                return (
                  <button
                    key={u.id}
                    disabled={!ok}
                    onClick={() => onAdd(u, count)}
                    className={`${big} min-h-24 px-2 py-3 flex flex-col items-center justify-center ${
                      ok ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-500 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100'
                         : 'bg-slate-100 dark:bg-slate-700 border-slate-200 dark:border-slate-600 text-slate-400'
                    }`}
                  >
                    <span className="text-2xl leading-tight">{u.label}</span>
                    <span className="text-xl font-black mt-1">{formatCurrency(priceOf(u) * count)}</span>
                    {!ok && <span className="text-xs font-bold mt-1">Not enough stock</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Sell by money */}
          {sellsByMeasure && basePrice > 0 && (
            <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 dark:bg-amber-900/20 p-4">
              <p className="text-xl font-extrabold text-amber-900 dark:text-amber-200 mb-2">Customer says “give me UGX …”</p>
              <div className="flex flex-wrap gap-2 mb-3">
                {MONEY.map((m) => (
                  <button key={m} onClick={() => setMoney(String(m))} className={`${big} h-14 px-4 text-xl ${moneyNum === m ? 'bg-amber-500 border-amber-600 text-white' : 'bg-white dark:bg-slate-700 border-amber-300 text-amber-900 dark:text-amber-100'}`}>
                    {m.toLocaleString()}
                  </button>
                ))}
              </div>
              <input
                inputMode="numeric"
                value={money}
                onChange={(e) => setMoney(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="or type the money"
                className="w-full h-14 px-4 text-2xl font-bold rounded-2xl border-2 border-amber-300 bg-white dark:bg-slate-700 text-center outline-none focus:ring-4 focus:ring-amber-300/60"
              />
              {moneyQty > 0 && (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-xl font-bold text-amber-900 dark:text-amber-100">
                    Give <span className="text-3xl font-black">{formatQuantity(moneyQty)} {baseName}</span>
                    <span className="block text-base font-semibold">= {formatCurrency(moneyTotal)}</span>
                  </p>
                  <button
                    disabled={!fits(base, moneyQty)}
                    onClick={() => onAdd(base, moneyQty)}
                    className={`${big} h-16 px-6 text-xl bg-amber-500 border-amber-600 text-white disabled:bg-slate-300 disabled:border-slate-300`}
                  >
                    ADD
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 4. Any other quantity */}
          <div>
            <p className="text-xl font-extrabold text-slate-800 dark:text-slate-100 mb-2">Another amount ({sellsByMeasure ? baseName : 'pieces'})</p>
            <div className="flex gap-3">
              <input
                inputMode="decimal"
                value={other}
                onChange={(e) => setOther(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder={sellsByMeasure ? 'e.g. 0.35' : 'e.g. 12'}
                className="flex-1 h-16 px-4 text-3xl font-bold rounded-2xl border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-center outline-none focus:ring-4 focus:ring-emerald-300/60"
              />
              <button
                disabled={!otherOk || !fits(base, otherNum)}
                onClick={() => onAdd(base, otherNum)}
                className={`${big} h-16 px-6 text-xl bg-emerald-600 border-emerald-700 text-white disabled:bg-slate-300 disabled:border-slate-300`}
              >
                ADD
              </button>
            </div>
            {otherOk && <p className="mt-2 text-lg font-semibold text-slate-600 dark:text-slate-300">= {formatCurrency(Math.round(otherNum * basePrice))}</p>}
          </div>
        </div>
      </div>
    </div>
  );
};

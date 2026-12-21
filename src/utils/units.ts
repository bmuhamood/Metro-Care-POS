// Uganda-friendly unit presets for POS (display labels) with exact base-unit conversion.
// Store quantities in base units (e.g. KG) using NUMERIC/DECIMAL in DB; keep these as UI helpers.
export type BaseUnit = 'kg' | 'g' | 'l' | 'ml' | 'piece' | 'm' | 'cm';

export interface SellingUnitPreset {
  id: string;
  label: string; // familiar label shown to cashier
  baseUnit: BaseUnit;
  factorToBase: number; // multiply qty in this unit by factorToBase to get base qty
  isQuickButton?: boolean;
}

export const UG_WEIGHT_PRESETS: SellingUnitPreset[] = [
  { id: 'quarter-kg', label: 'Quarter KG', baseUnit: 'kg', factorToBase: 0.25, isQuickButton: true },
  { id: 'half-kg', label: 'Half KG', baseUnit: 'kg', factorToBase: 0.5, isQuickButton: true },
  { id: 'three-quarter-kg', label: 'Three-quarter KG', baseUnit: 'kg', factorToBase: 0.75, isQuickButton: true },
  { id: '1-kg', label: '1 KG', baseUnit: 'kg', factorToBase: 1, isQuickButton: true },
  { id: '1-5-kg', label: '1½ KG', baseUnit: 'kg', factorToBase: 1.5, isQuickButton: true },
  { id: '2-kg', label: '2 KG', baseUnit: 'kg', factorToBase: 2, isQuickButton: true },
  { id: '5-kg', label: '5 KG', baseUnit: 'kg', factorToBase: 5, isQuickButton: true },
  { id: '10-kg', label: '10 KG', baseUnit: 'kg', factorToBase: 10, isQuickButton: true },
];

export function toBaseQuantity(qty: number, preset: Pick<SellingUnitPreset, 'factorToBase'>): number {
  return Number((qty * preset.factorToBase).toFixed(4));
}

export function fromBaseQuantity(baseQty: number, preset: Pick<SellingUnitPreset, 'factorToBase'>): number {
  if (!preset.factorToBase) return 0;
  return Number((baseQty / preset.factorToBase).toFixed(4));
}

export function formatUgQty(baseQty: number): string {
  const n = Number(baseQty);
  if (!Number.isFinite(n)) return '0';
  // show up to 4 decimals but trim trailing zeros
  return n.toFixed(4).replace(/\.0+$/, '').replace(/(\.[0-9]*?)0+$/, '');
}

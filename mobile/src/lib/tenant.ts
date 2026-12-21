// Business (tenant) context for the signed-in user. Mirrors src/services/tenant.ts of the web app.
// SECURITY: the active business id is only a UI selector. Row-Level Security in Postgres decides
// what the signed-in user may read or write, whatever id is sent.
import { supabase } from './supabase';

export interface MyBusiness {
  business_id: string; name: string; slug: string; logo_url: string | null; currency: string; timezone: string;
  role: string; branch_ids: string[]; permissions: string[]; is_default: boolean;
  plan_id: string | null; subscription_status: string | null; period_end: string | null; writable: boolean;
}

let active: string | null = null;
export const getActiveTenantId = () => active;
export const setActiveTenantId = (id: string | null) => { active = id; };

/** Mirrors SQL app.normalize_login(): Uganda mobile 07xx -> 2567xx, other text lower-cased. */
export const normalizeLogin = (input: string): string => {
  const d = (input || '').replace(/[^0-9A-Za-z]/g, '');
  if (/^[0-9]+$/.test(d)) {
    if (d.startsWith('0') && d.length === 10) return '256' + d.slice(1);
    if (d.length === 9) return '256' + d;
    return d;
  }
  return d.toLowerCase();
};
export const loginEmail = (input: string) => `${normalizeLogin(input)}@login.metrocare.com`;

export const resolveActiveBusiness = async (): Promise<MyBusiness | null> => {
  const { data, error } = await supabase.rpc('my_businesses');
  if (error) throw error;
  const list = (Array.isArray(data) ? data : []) as MyBusiness[];
  if (!list.length) { active = null; return null; }
  const chosen = list.find((b) => b.business_id === active) || list.find((b) => b.is_default) || list[0];
  active = chosen.business_id;
  return chosen;
};

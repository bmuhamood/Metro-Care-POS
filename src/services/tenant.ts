// Tenant (business) context for the signed-in user.
//
// SECURITY NOTE: the active business id kept here is only a *selector* telling the UI which of the
// user's businesses to show. It is never trusted: every table is protected by PostgreSQL RLS that
// checks business_memberships for auth.uid(), so a tampered value simply returns/permits nothing.

import { supabase } from './supabase';

export interface MyBusiness {
  business_id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  currency: string;
  timezone: string;
  role: string;
  branch_ids: string[];
  permissions: string[];
  is_default: boolean;
  plan_id: string | null;
  subscription_status: string | null;
  period_end: string | null;
  writable: boolean;
}

const KEY = 'mcpos-active-business';
let active: string | null = null;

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

/** Mirrors SQL app.login_email(): synthetic, pre-confirmed address; no email is ever sent. */
export const loginEmail = (input: string): string => `${normalizeLogin(input)}@login.metrocare.pos`;

export const getActiveTenantId = (): string | null => {
  if (active) return active;
  try {
    active = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(KEY) : null;
  } catch {
    active = null;
  }
  return active;
};

export const setActiveTenantId = (id: string | null) => {
  active = id;
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* non-fatal */
  }
};

export const listMyBusinesses = async (): Promise<MyBusiness[]> => {
  const { data, error } = await supabase.rpc('my_businesses');
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as MyBusiness[];
};

/** Picks (and remembers) the active business; the stored choice wins only if the user still belongs to it. */
export const resolveActiveBusiness = async (): Promise<MyBusiness | null> => {
  const list = await listMyBusinesses();
  if (list.length === 0) {
    setActiveTenantId(null);
    return null;
  }
  const stored = getActiveTenantId();
  const chosen = list.find((b) => b.business_id === stored) || list.find((b) => b.is_default) || list[0];
  setActiveTenantId(chosen.business_id);
  return chosen;
};

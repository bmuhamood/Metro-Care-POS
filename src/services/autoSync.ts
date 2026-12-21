import { supabase, isSupabaseConfigured } from './supabase';
import { useStore } from '../store/useStore';
import { REALTIME_TABLES } from './api';
import { getActiveTenantId } from './tenant';

let channel: any = null;
let timer: ReturnType<typeof setInterval> | null = null;
let debounce: ReturnType<typeof setTimeout> | null = null;
let busy = false;

const changed = new Set<string>();

const doSync = async () => {
  const { isAuthenticated, isBootSyncing } = useStore.getState();
  if (!isAuthenticated || isBootSyncing || busy) return;
  busy = true;
  try {
    // Live events tell us exactly which tables changed: reload only those. The slow poll reloads everything.
    const tables = [...changed];
    changed.clear();
    if (tables.length) await useStore.getState().refresh(tables);
    else await useStore.getState().syncNow();
  } catch {
    // Keep the last good dataset when a live sync fails (e.g. offline).
  } finally {
    busy = false;
  }
};

const queuedRefresh = (table?: string) => {
  if (table) changed.add(table);
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => {
    debounce = null;
    void doSync();
  }, 1500);
};

const onVisible = () => { if (!document.hidden) queuedRefresh(); };

export const startAutoSync = () => {
  if (timer) return;
  // Safety-net poll only; real changes arrive through realtime. Skipped while the tab is hidden.
  timer = setInterval(() => { if (!document.hidden) void doSync(); }, 60000);
  document.addEventListener('visibilitychange', onVisible);

  if (isSupabaseConfigured && !channel) {
    channel = supabase.channel('auto-sync');
    // Only this business's changes (RLS also stops other tenants' rows from being delivered).
    const tenantId = getActiveTenantId();
    for (const table of REALTIME_TABLES) {
      channel.on(
        'postgres_changes',
        tenantId ? { event: '*', schema: 'public', table, filter: `tenant_id=eq.${tenantId}` } : { event: '*', schema: 'public', table },
        () => queuedRefresh(table)
      );
    }
    channel.subscribe();
  }
};

export const stopAutoSync = () => {
  document.removeEventListener('visibilitychange', onVisible);
  if (timer) { clearInterval(timer); timer = null; }
  if (debounce) { clearTimeout(debounce); debounce = null; }
  if (isSupabaseConfigured && channel) {
    supabase.removeChannel(channel);
    channel = null;
  }
};
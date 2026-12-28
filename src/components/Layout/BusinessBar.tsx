import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { api } from '../../services/api';
import { listMyBusinesses, getActiveTenantId, setActiveTenantId, MyBusiness } from '../../services/tenant';

/** Business switcher (only if you belong to several) and a plain-language subscription warning. */
export const BusinessBar: React.FC<{ onNavigate: (p: string) => void; canManage: boolean }> = ({ onNavigate, canManage }) => {
  const [list, setList] = useState<MyBusiness[]>([]);
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  useEffect(() => { void listMyBusinesses().then(setList).catch(() => setList([])); }, []);
  const active = list.find((b) => b.business_id === getActiveTenantId());
  const status = active?.subscription_status || '';
  const end = active?.period_end ? Math.ceil((new Date(active.period_end).getTime() - Date.now()) / 86400000) : null;

  let warning = '';
  if (status === 'trial' && end !== null && end <= 5) warning = `Your free trial ends in ${Math.max(0, end)} day(s).`;
  else if (status === 'active' && end !== null && end <= 5 && end >= 0) warning = `Your subscription renews in ${end} day(s).`;
  else if (status === 'past_due') warning = 'Your subscription payment is overdue. Pay now to avoid being locked out.';
  else if (['expired', 'suspended', 'cancelled'].includes(status)) warning = 'Your subscription is not active. You can view data but not sell or edit.';

  const dismissKey = `mcpos-sub-dismiss:${new Date().toISOString().slice(0, 10)}:${warning}`;
  const isDismissed = (() => {
    if (!warning) return false;
    if (dismissed[dismissKey]) return true;
    try { return sessionStorage.getItem(dismissKey) === '1'; } catch { return false; }
  })();
  const dismissWarning = () => {
    try { sessionStorage.setItem(dismissKey, '1'); } catch { /* ignore */ }
    setDismissed((d) => ({ ...d, [dismissKey]: true }));
  };
  const showWarning = !!warning && !isDismissed;

  if (list.length < 2 && !showWarning) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-2 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-sm">
      {list.length > 1 && (
        <label className="flex items-center gap-2">
          <span className="text-slate-500">Business</span>
          <select
            value={getActiveTenantId() || ''}
            onChange={(e) => { setActiveTenantId(e.target.value); window.location.reload(); }}
            className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 font-semibold"
          >
            {list.map((b) => <option key={b.business_id} value={b.business_id}>{b.name}</option>)}
          </select>
        </label>
      )}
      {showWarning && (
        <span className="flex flex-wrap items-center gap-2 text-orange-700 dark:text-orange-300 font-medium bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg px-2.5 py-1">
          <AlertTriangle size={16} /> {warning}
          {canManage && <button onClick={() => onNavigate('subscription')} className="underline font-bold">Open subscription</button>}
          <button
            type="button"
            onClick={dismissWarning}
            aria-label="Dismiss subscription warning"
            title="Dismiss for today"
            className="ml-1 p-0.5 rounded hover:bg-orange-100 dark:hover:bg-orange-900/40"
          >
            <X size={15} />
          </button>
        </span>
      )}
      {list.length > 0 && canManage && list.length < 5 && (
        <button
          className="ml-auto text-emerald-700 dark:text-emerald-300 font-semibold"
          onClick={async () => {
            const name = prompt('Name of the new business?');
            if (!name?.trim()) return;
            try { const r = await api.createMyBusiness({ businessName: name.trim() }); setActiveTenantId(r.business_id); window.location.reload(); }
            catch (e) { alert(e instanceof Error ? e.message : 'Could not create business'); }
          }}
        >+ Add business</button>
      )}
    </div>
  );
};

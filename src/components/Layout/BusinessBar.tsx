import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api } from '../../services/api';
import { listMyBusinesses, getActiveTenantId, setActiveTenantId, MyBusiness } from '../../services/tenant';

/** Business switcher (only if you belong to several) and a plain-language subscription warning. */
export const BusinessBar: React.FC<{ onNavigate: (p: string) => void; canManage: boolean }> = ({ onNavigate, canManage }) => {
  const [list, setList] = useState<MyBusiness[]>([]);
  useEffect(() => { void listMyBusinesses().then(setList).catch(() => setList([])); }, []);
  const active = list.find((b) => b.business_id === getActiveTenantId());
  const status = active?.subscription_status || '';
  const end = active?.period_end ? Math.ceil((new Date(active.period_end).getTime() - Date.now()) / 86400000) : null;

  let warning = '';
  if (status === 'trial' && end !== null && end <= 5) warning = `Your free trial ends in ${Math.max(0, end)} day(s).`;
  else if (status === 'active' && end !== null && end <= 5 && end >= 0) warning = `Your subscription renews in ${end} day(s).`;
  else if (status === 'past_due') warning = 'Your subscription payment is overdue. Pay now to avoid being locked out.';
  else if (['expired', 'suspended', 'cancelled'].includes(status)) warning = 'Your subscription is not active. You can view data but not sell or edit.';

  if (list.length < 2 && !warning) return null;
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
      {warning && (
        <span className="flex items-center gap-2 text-orange-700 dark:text-orange-300 font-medium">
          <AlertTriangle size={16} /> {warning}
          {canManage && <button onClick={() => onNavigate('subscription')} className="underline font-bold">Open subscription</button>}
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

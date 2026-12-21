import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../../services/api';
import { formatCurrency } from '../../data/seedData';

type Tab = 'overview' | 'businesses' | 'payments' | 'requests' | 'plans' | 'settings' | 'new';
const box = 'bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700';
const input = 'w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500';
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const badge: Record<string, string> = {
  trial: 'bg-blue-100 text-blue-700', active: 'bg-emerald-100 text-emerald-700', past_due: 'bg-orange-100 text-orange-700',
  expired: 'bg-red-100 text-red-700', suspended: 'bg-red-100 text-red-700', cancelled: 'bg-slate-200 text-slate-600',
  pending: 'bg-orange-100 text-orange-700', verified: 'bg-emerald-100 text-emerald-700', rejected: 'bg-red-100 text-red-700',
};
const Pill = ({ v }: { v: string }) => <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${badge[v] || 'bg-slate-100'}`}>{v.replace('_', ' ')}</span>;

/** Platform owner console. Everything here is metadata (contact, plan, status, counts); never a tenant's sales or customers. */
export const PlatformAdmin: React.FC = () => {
  const [tab, setTab] = useState<Tab>('overview');
  const [ov, setOv] = useState<any>(null);
  const [biz, setBiz] = useState<any[]>([]);
  const [pay, setPay] = useState<any[]>([]);
  const [reqs, setReqs] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setErr('');
    try {
      const [o, b, p, r, pl, st] = await Promise.all([api.platform.overview(), api.platform.businesses(), api.platform.payments(), api.platform.requests(), api.platform.plans(), api.platform.settings()]);
      setOv(o); setBiz(b); setPay(p); setReqs(r); setPlans(pl); setSettings(st);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load platform data.'); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(''); setInfo('');
    try { await fn(); setInfo(ok); await load(); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed'); }
  };

  const shown = useMemo(() => biz.filter((b) => !q || `${b.name} ${b.phone || ''} ${b.owner?.login || ''} ${b.owner?.name || ''}`.toLowerCase().includes(q.toLowerCase())), [biz, q]);
  if (loading) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-emerald-500" /></div>;

  const tabs: [Tab, string][] = [['overview', 'Overview'], ['businesses', `Businesses (${biz.length})`], ['payments', `Payments${ov?.pendingPayments ? ` (${ov.pendingPayments})` : ''}`], ['requests', `Requests${ov?.openRequests ? ` (${ov.openRequests})` : ''}`], ['plans', 'Plans'], ['settings', 'Settings'], ['new', '+ New business']];

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap ${tab === id ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'}`}>{label}</button>
        ))}
      </div>
      {err && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-3">{err}</p>}
      {info && <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">{info}</p>}

      {tab === 'overview' && ov && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[['MRR', formatCurrency(ov.mrr)], ['ARR', formatCurrency(ov.arr)], ['Paying businesses', ov.payingBusinesses], ['ARPU', formatCurrency(ov.arpu)],
              ['Businesses', ov.businesses], ['New (30 days)', ov.newLast30Days], ['Churn (30 days)', `${ov.churnRate}%`], ['Renewal rate', ov.renewalRate == null ? '—' : `${ov.renewalRate}%`],
              ['Pending payments', `${ov.pendingPayments} · ${formatCurrency(ov.pendingAmount)}`], ['Overdue', ov.overdue], ['Open requests', ov.openRequests]].map(([k, v]) => (
              <div key={String(k)} className={box}><p className="text-xs text-slate-500">{k}</p><p className="text-xl font-bold">{v as any}</p></div>
            ))}
          </div>
          <div className={box}>
            <p className="font-semibold mb-2">Status</p>
            <div className="flex flex-wrap gap-3">{Object.entries(ov.byStatus || {}).map(([k, v]) => <span key={k} className="flex items-center gap-2"><Pill v={k} /> <strong>{v as number}</strong></span>)}</div>
          </div>
          <div className={box}>
            <p className="font-semibold mb-2">Subscription money collected (confirmed payments)</p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">{(ov.monthlyRevenue || []).map((m: any) => <div key={m.month}><p className="text-xs text-slate-500">{m.month}</p><p className="font-bold text-sm">{formatCurrency(m.collected)}</p></div>)}</div>
          </div>
          <p className="text-xs text-slate-500">MRR counts only active subscriptions that have at least one confirmed payment. Trials and unpaid accounts are not revenue.</p>
        </>
      )}

      {tab === 'businesses' && (
        <div className={box}>
          <input className={`${input} mb-3`} placeholder="Search name, phone, owner…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-500"><th className="py-2">Business</th><th>Owner</th><th>Plan</th><th>Status</th><th>Ends</th><th>Usage</th><th /></tr></thead>
              <tbody>
                {shown.map((b) => (
                  <tr key={b.id} className="border-t border-slate-100 dark:border-slate-700 align-top">
                    <td className="py-2 font-semibold">{b.name}<br /><span className="font-normal text-slate-500 text-xs">{b.type || ''} · since {fmt(b.registeredAt)}</span></td>
                    <td>{b.owner?.name || '—'}<br /><span className="text-xs text-slate-500">{b.owner?.login}</span></td>
                    <td>{b.planName || '—'}</td>
                    <td><Pill v={b.status || 'trial'} />{!b.paid && b.status === 'active' ? <span className="text-xs text-slate-500 block">unpaid/grandfathered</span> : null}</td>
                    <td>{fmt(b.status === 'trial' ? b.trialEndsAt : b.periodEnd)}</td>
                    <td className="text-xs text-slate-500">{b.usage?.branches} br · {b.usage?.users} users · {b.usage?.products} prod · {b.usage?.sales30d} sales/30d</td>
                    <td className="space-x-1 whitespace-nowrap">
                      {b.status === 'suspended' || b.status === 'cancelled'
                        ? <button className="text-emerald-700 font-semibold" onClick={() => act(() => api.platform.setSubscription(b.id, { status: 'active', note: 'Reactivated' }), 'Reactivated.')}>Reactivate</button>
                        : <button className="text-red-600 font-semibold" onClick={() => { const n = prompt(`Suspend ${b.name}? Reason:`); if (n) void act(() => api.platform.setSubscription(b.id, { status: 'suspended', note: n }), 'Suspended.'); }}>Suspend</button>}
                      <button className="text-slate-700 dark:text-slate-200 font-semibold" onClick={() => { const d = prompt('Extend until (YYYY-MM-DD):', ''); if (d) void act(() => api.platform.setSubscription(b.id, { periodEnd: new Date(d).toISOString(), note: 'Manual extension' }), 'Extended.'); }}>Extend</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className={box}>
          {pay.length === 0 ? <p className="text-sm text-slate-500">No payments yet.</p> : pay.map((p) => (
            <div key={p.id} className="py-3 border-t first:border-0 border-slate-100 dark:border-slate-700 flex flex-wrap justify-between gap-3 text-sm">
              <div>
                <p className="font-semibold">{p.business} · {formatCurrency(p.amount)} <span className="text-slate-500 font-normal">for {p.months} month(s) {p.planId}</span></p>
                <p className="text-slate-500">{p.method} · ref <strong>{p.reference}</strong> · {fmt(p.createdAt)}{p.amount !== p.expected ? ` · expected ${formatCurrency(p.expected)}` : ''}</p>
                {p.note && <p className="text-slate-500">Note: {p.note}</p>}
              </div>
              <div className="flex items-center gap-2"><Pill v={p.status} />
                {p.status === 'pending' && <>
                  <button className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-semibold" onClick={() => act(() => api.platform.verifyPayment(p.id, true), 'Payment confirmed and subscription extended.')}>Confirm</button>
                  <button className="px-3 py-1.5 border border-red-300 text-red-600 rounded-lg font-semibold" onClick={() => { const n = prompt('Reason for rejecting?'); if (n) void act(() => api.platform.verifyPayment(p.id, false, n), 'Payment rejected.'); }}>Reject</button>
                </>}
              </div>
            </div>
          ))}
          <p className="text-xs text-slate-500 mt-3">Only confirm after you have seen the money in your MTN, Airtel or bank statement. The app never verifies mobile money by itself.</p>
        </div>
      )}

      {tab === 'requests' && (
        <div className={box}>
          {reqs.length === 0 ? <p className="text-sm text-slate-500">No requests.</p> : reqs.map((r) => (
            <div key={r.id} className="py-3 border-t first:border-0 border-slate-100 dark:border-slate-700 flex flex-wrap justify-between gap-3 text-sm">
              <div><p className="font-semibold">{r.business} · {r.kind.replace('_', ' ')} {r.planId ? `→ ${r.planId}` : ''}</p><p className="text-slate-500">{r.note} · {fmt(r.createdAt)}</p></div>
              <div className="flex items-center gap-2"><Pill v={r.status === 'open' ? 'pending' : 'verified'} />
                {r.status === 'open' && <>
                  <button className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-semibold" onClick={() => act(() => api.platform.handleRequest(r.id, true), 'Marked done.')}>Done</button>
                  <button className="px-3 py-1.5 border rounded-lg font-semibold" onClick={() => act(() => api.platform.handleRequest(r.id, false), 'Dismissed.')}>Dismiss</button>
                </>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'plans' && <PlansEditor plans={plans} onSave={(p) => act(() => api.platform.savePlan(p), 'Plan saved.')} />}

      {tab === 'settings' && (
        <div className={`${box} space-y-3 max-w-xl`}>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.allow_registration === true} onChange={(e) => act(() => api.platform.setSetting('allow_registration', e.target.checked), 'Saved.')} /> Allow new businesses to register themselves</label>
          <label className="text-sm block">Free trial length (days)
            <input className={input} type="number" min={0} defaultValue={Number(settings.trial_days ?? 14)} onBlur={(e) => act(() => api.platform.setSetting('trial_days', Number(e.target.value)), 'Saved.')} /></label>
          <label className="text-sm block">Max sign-ups per hour (abuse limit)
            <input className={input} type="number" min={1} defaultValue={Number(settings.max_registrations_per_hour ?? 30)} onBlur={(e) => act(() => api.platform.setSetting('max_registrations_per_hour', Number(e.target.value)), 'Saved.')} /></label>
          <label className="text-sm block">Payment instructions shown to customers
            <textarea className={input} rows={4} defaultValue={typeof settings.payment_instructions === 'string' ? settings.payment_instructions : ''} onBlur={(e) => act(() => api.platform.setSetting('payment_instructions', e.target.value), 'Saved.')} placeholder="e.g. Send to MTN MoMo 0771 234 567 (Metro Care). Use your business name as reference." /></label>
          <label className="text-sm block">Support contact
            <input className={input} defaultValue={typeof settings.support_contact === 'string' ? settings.support_contact : ''} onBlur={(e) => act(() => api.platform.setSetting('support_contact', e.target.value), 'Saved.')} placeholder="WhatsApp / phone" /></label>
        </div>
      )}

      {tab === 'new' && <NewBusiness onCreate={(f) => act(() => api.platform.createBusiness(f), 'Business created. Give the owner their mobile number and password.')} />}
    </div>
  );
};

const PlansEditor: React.FC<{ plans: any[]; onSave: (p: Record<string, unknown>) => void }> = ({ plans, onSave }) => {
  const [rows, setRows] = useState<any[]>(plans);
  useEffect(() => setRows(plans), [plans]);
  const up = (i: number, k: string, v: unknown) => setRows(rows.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  return (
    <div className={`${box} space-y-3`}>
      {rows.map((r, i) => (
        <div key={r.id} className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-end text-sm">
          <label>Name<input className={input} value={r.name} onChange={(e) => up(i, 'name', e.target.value)} /></label>
          <label>Price (UGX/mo)<input className={input} type="number" value={r.price_ugx} onChange={(e) => up(i, 'price_ugx', Number(e.target.value))} /></label>
          <label>Branches<input className={input} type="number" placeholder="∞" value={r.max_branches ?? ''} onChange={(e) => up(i, 'max_branches', e.target.value === '' ? null : Number(e.target.value))} /></label>
          <label>Users<input className={input} type="number" placeholder="∞" value={r.max_users ?? ''} onChange={(e) => up(i, 'max_users', e.target.value === '' ? null : Number(e.target.value))} /></label>
          <label>Grace days<input className={input} type="number" value={r.grace_days ?? 7} onChange={(e) => up(i, 'grace_days', Number(e.target.value))} /></label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={r.is_active} onChange={(e) => up(i, 'is_active', e.target.checked)} /> Offered</label>
          <button className="px-3 py-2 bg-emerald-600 text-white rounded-lg font-semibold" onClick={() => onSave(r)}>Save</button>
        </div>
      ))}
    </div>
  );
};

const NewBusiness: React.FC<{ onCreate: (f: Record<string, unknown>) => void }> = ({ onCreate }) => {
  const [f, setF] = useState({ business_name: '', owner_first: '', owner_last: '', owner_phone: '', password: '', plan_id: 'small' });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className={`${box} space-y-3 max-w-xl`} onSubmit={(e) => { e.preventDefault(); onCreate(f); }}>
      <input className={input} placeholder="Business name *" value={f.business_name} onChange={set('business_name')} required />
      <div className="grid grid-cols-2 gap-3"><input className={input} placeholder="Owner first name *" value={f.owner_first} onChange={set('owner_first')} required /><input className={input} placeholder="Last name" value={f.owner_last} onChange={set('owner_last')} /></div>
      <input className={input} placeholder="Owner mobile number * (login)" value={f.owner_phone} onChange={set('owner_phone')} required />
      <input className={input} placeholder="Password * (min 4)" value={f.password} onChange={set('password')} required minLength={4} />
      <input className={input} placeholder="Plan id (small / medium / large)" value={f.plan_id} onChange={set('plan_id')} />
      <button className="px-5 py-2.5 bg-emerald-600 text-white rounded-lg font-semibold">Create business</button>
    </form>
  );
};

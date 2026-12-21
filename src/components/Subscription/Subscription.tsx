import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { formatCurrency } from '../../data/seedData';

const STATUS_LABEL: Record<string, string> = {
  trial: 'Free trial', active: 'Active', past_due: 'Payment overdue (grace period)',
  expired: 'Expired — read-only', suspended: 'Suspended — read-only', cancelled: 'Cancelled — read-only',
};
const METHODS = [
  { id: 'mtn_momo', label: 'MTN MoMo' }, { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'bank_transfer', label: 'Bank transfer' }, { id: 'cash', label: 'Cash' }, { id: 'other', label: 'Other' },
];
const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const daysLeft = (d?: string | null) => (d ? Math.ceil((new Date(d).getTime() - Date.now()) / 86400000) : null);
const box = 'bg-white dark:bg-slate-800 rounded-xl p-5 shadow-sm border border-slate-200 dark:border-slate-700';
const input = 'w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500';

/** Owner-facing subscription page. Payments are only RECORDED here; the platform team confirms them. */
export const Subscription: React.FC = () => {
  const [sub, setSub] = useState<any>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ planId: '', months: 1, method: 'mtn_momo', reference: '', amount: '' });

  const load = useCallback(async () => {
    try {
      const s = await api.mySubscription();
      setSub(s);
      setForm((f) => ({ ...f, planId: f.planId || s.planId || s.plans?.[0]?.id || '' }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load subscription.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!sub) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-emerald-500" /></div>;

  const plan = (sub.plans || []).find((p: any) => p.id === form.planId);
  const expected = (plan?.price_ugx || 0) * form.months;
  const end = sub.status === 'trial' ? sub.trialEndsAt : sub.periodEnd;
  const left = daysLeft(end);
  const usage = sub.usage || {};

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(''); setError('');
    if (!form.reference.trim()) return setError('Enter the transaction ID or reference so we can find your payment.');
    setBusy(true);
    try {
      await api.submitSubscriptionPayment({ planId: form.planId, months: form.months, method: form.method, reference: form.reference.trim(), amount: form.amount ? Number(form.amount) : undefined });
      setMsg('Payment submitted. It shows as “Waiting for confirmation” until our team checks it — usually within a few hours.');
      setForm({ ...form, reference: '', amount: '' });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not submit payment.'); }
    setBusy(false);
  };

  const limitRow = (label: string, used: number, max: number | null) => (
    <div>
      <div className="flex justify-between text-sm"><span>{label}</span><span className="font-semibold">{used} / {max ?? 'Unlimited'}</span></div>
      <div className="h-2 bg-slate-100 dark:bg-slate-700 rounded mt-1"><div className="h-2 bg-emerald-500 rounded" style={{ width: `${max ? Math.min(100, (used / max) * 100) : 8}%` }} /></div>
    </div>
  );

  return (
    <div className="space-y-5 max-w-4xl">
      <div className={box}>
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            <p className="text-sm text-slate-500">Current plan</p>
            <p className="text-2xl font-bold text-slate-800 dark:text-white">{sub.planName} <span className="text-base font-medium text-slate-500">· {formatCurrency(sub.price)}/month</span></p>
            <p className="mt-1 font-semibold text-emerald-600">{STATUS_LABEL[sub.status] || sub.status}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-slate-500">{sub.status === 'trial' ? 'Trial ends' : 'Paid until'}</p>
            <p className="text-lg font-bold">{fmtDate(end)}</p>
            {left !== null && <p className={`text-sm ${left < 0 ? 'text-red-600' : left <= 5 ? 'text-orange-600' : 'text-slate-500'}`}>{left >= 0 ? `${left} day${left === 1 ? '' : 's'} left` : `${-left} day${left === -1 ? '' : 's'} ago`}</p>}
          </div>
        </div>
        {!sub.writable && <p className="mt-3 text-sm bg-red-50 text-red-700 rounded-lg p-3">Your data is safe and you can still view everything, but selling and editing are paused until a payment is confirmed.</p>}
      </div>

      <div className={`${box} grid sm:grid-cols-3 gap-4`}>
        {limitRow('Branches', usage.branches || 0, sub.maxBranches)}
        {limitRow('Users', usage.users || 0, sub.maxUsers)}
        {limitRow('Products', usage.products || 0, null)}
      </div>

      <form onSubmit={pay} className={`${box} space-y-3`}>
        <h3 className="text-lg font-semibold">Pay or renew</h3>
        {sub.instructions && <div className="text-sm bg-emerald-50 dark:bg-emerald-900/20 text-emerald-900 dark:text-emerald-200 rounded-lg p-3 whitespace-pre-line">{typeof sub.instructions === 'string' ? sub.instructions : JSON.stringify(sub.instructions)}</div>}
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm">Plan
            <select className={input} value={form.planId} onChange={(e) => setForm({ ...form, planId: e.target.value })}>
              {(sub.plans || []).map((p: any) => <option key={p.id} value={p.id}>{p.name} — {formatCurrency(p.price_ugx)}/month</option>)}
            </select></label>
          <label className="text-sm">Months
            <select className={input} value={form.months} onChange={(e) => setForm({ ...form, months: Number(e.target.value) })}>
              {[1, 2, 3, 6, 12].map((m) => <option key={m} value={m}>{m}</option>)}
            </select></label>
          <label className="text-sm">Paid with
            <select className={input} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
              {METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select></label>
          <label className="text-sm">Transaction ID / reference *
            <input className={input} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="e.g. MP240101.1234.A12345" /></label>
          <label className="text-sm">Amount paid (UGX)
            <input className={input} inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={String(expected)} /></label>
        </div>
        <p className="text-sm text-slate-500">Amount due: <strong>{formatCurrency(expected)}</strong></p>
        {msg && <p className="text-sm text-emerald-700">{msg}</p>}
        <button disabled={busy} className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-lg font-semibold">{busy ? 'Submitting…' : 'I have paid — submit'}</button>
        {sub.support && <p className="text-xs text-slate-500">Need help? {typeof sub.support === 'string' ? sub.support : JSON.stringify(sub.support)}</p>}
      </form>

      <div className={box}>
        <h3 className="text-lg font-semibold mb-3">Payment history</h3>
        {(sub.payments || []).length === 0 ? <p className="text-sm text-slate-500">No payments yet.</p> : (
          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {sub.payments.map((p: any) => (
              <div key={p.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-semibold">{formatCurrency(p.amount)} · {METHODS.find((m) => m.id === p.method)?.label || p.method}</p>
                  <p className="text-slate-500">{p.reference} · {fmtDate(p.createdAt)}{p.status === 'verified' ? ` · covers ${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}` : ''}</p>
                  {p.note && <p className="text-slate-500">{p.note}</p>}
                </div>
                <span className={`inline-flex items-center gap-1 font-semibold ${p.status === 'verified' ? 'text-emerald-600' : p.status === 'rejected' ? 'text-red-600' : 'text-orange-600'}`}>
                  {p.status === 'verified' ? <CheckCircle2 size={16} /> : p.status === 'rejected' ? <XCircle size={16} /> : <Clock size={16} />}
                  {p.status === 'verified' ? 'Confirmed' : p.status === 'rejected' ? 'Rejected' : 'Waiting for confirmation'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={`${box} flex flex-wrap gap-3 items-center`}>
        <span className="text-sm text-slate-500 flex-1">Want a different plan or to cancel? Send a request and we will follow up.</span>
        <button type="button" onClick={async () => { try { await api.requestPlanChange(form.planId, 'Plan change requested', 'plan_change'); setMsg('Request sent.'); } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); } }} className="px-4 py-2 border rounded-lg text-sm font-semibold">Request plan change</button>
        <button type="button" onClick={async () => { if (!confirm('Request cancellation of your subscription?')) return; try { await api.requestPlanChange(null, 'Cancellation requested', 'cancel'); setMsg('Cancellation request sent.'); } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); } }} className="px-4 py-2 border border-red-300 text-red-600 rounded-lg text-sm font-semibold">Cancel subscription</button>
      </div>
    </div>
  );
};

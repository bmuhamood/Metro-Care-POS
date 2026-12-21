import React, { useState } from 'react';
import { X, AlertCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useStore } from '../../store/useStore';

const BUSINESS_TYPES = ['Supermarket / Shop', 'Pharmacy', 'Hardware', 'Restaurant / Café', 'Wholesale', 'Salon / Services', 'Other'];
const field =
  'w-full px-4 py-3 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none text-slate-800 dark:text-white';

/** Self-service sign-up: creates the business, its owner login, a main branch and a free trial, then signs in. */
export const RegisterBusiness: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const login = useStore((s) => s.login);
  const [f, setF] = useState({ businessName: '', businessType: BUSINESS_TYPES[0], ownerFirst: '', ownerLast: '', ownerPhone: '', password: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!f.businessName.trim() || !f.ownerFirst.trim()) return setError('Enter your business name and your name.');
    if (f.ownerPhone.replace(/\D/g, '').length < 9) return setError('Enter a valid mobile number, e.g. 0771234567.');
    if (f.password.length < 4) return setError('Choose a password of at least 4 characters.');
    setBusy(true);
    try {
      await api.registerBusiness({ ...f, businessName: f.businessName.trim(), ownerFirst: f.ownerFirst.trim(), ownerLast: f.ownerLast.trim() });
      await login(f.ownerPhone, f.password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your business. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50 overflow-y-auto" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-3 my-8">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-semibold text-slate-800 dark:text-white">Start your free trial</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-slate-400 hover:text-slate-600"><X size={20} /></button>
        </div>
        <p className="text-sm text-slate-500">No card needed. You sign in with your mobile number and password.</p>
        {error && (
          <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 rounded-lg flex items-start gap-2 text-red-600 text-sm"><AlertCircle size={16} className="mt-0.5" />{error}</div>
        )}
        <input className={field} placeholder="Business name *" value={f.businessName} onChange={set('businessName')} required />
        <select className={field} value={f.businessType} onChange={set('businessType')} aria-label="Business type">
          {BUSINESS_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-3">
          <input className={field} placeholder="Your first name *" value={f.ownerFirst} onChange={set('ownerFirst')} required />
          <input className={field} placeholder="Last name" value={f.ownerLast} onChange={set('ownerLast')} />
        </div>
        <input className={field} placeholder="Mobile number * (your login)" inputMode="tel" value={f.ownerPhone} onChange={set('ownerPhone')} required />
        <input className={field} type="password" placeholder="Password * (min 4 characters)" value={f.password} onChange={set('password')} required autoComplete="new-password" />
        <input className={field} placeholder="Address / town (optional)" value={f.address} onChange={set('address')} />
        <button disabled={busy} className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-300 text-white font-semibold rounded-lg">
          {busy ? 'Creating your business…' : 'Create my business'}
        </button>
      </form>
    </div>
  );
};

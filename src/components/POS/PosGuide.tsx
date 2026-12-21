import React from 'react';
import { X } from 'lucide-react';

const STEPS = [
  { icon: '👆', title: 'Tap the product', text: 'Tap the picture of what the customer wants, for example Rice.' },
  { icon: '⚖️', title: 'Tap the size', text: 'Big buttons show every size and its price: Quarter KG, Half KG, 1 KG… One tap adds it. No typing.' },
  { icon: '💰', title: 'Tap PAY', text: 'Check the total on the left, press the green PAY button, choose Cash or Mobile Money, and finish.' },
];

/** Three-step picture guide shown the first time the till opens (and from the ? button). */
export const PosGuide: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="How to use the till">
    <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl w-full max-w-xl p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-2xl font-black text-slate-900 dark:text-white">How to sell</h2>
        <button onClick={onClose} aria-label="Close" className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center"><X size={24} /></button>
      </div>
      <ol className="space-y-3">
        {STEPS.map((st, i) => (
          <li key={st.title} className="flex gap-4 items-center rounded-2xl bg-emerald-50 dark:bg-emerald-900/20 border-2 border-emerald-200 dark:border-emerald-800 p-3">
            <span className="w-14 h-14 rounded-full bg-emerald-600 text-white text-2xl font-black flex items-center justify-center shrink-0">{i + 1}</span>
            <span className="text-4xl shrink-0" aria-hidden>{st.icon}</span>
            <span>
              <span className="block text-xl font-extrabold text-slate-900 dark:text-white">{st.title}</span>
              <span className="block text-base text-slate-700 dark:text-slate-300">{st.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-slate-500">Made a mistake? Press <strong>Remove</strong> on the line, or <strong>Clear</strong> to start again. You can open this guide any time with the <strong>?</strong> button.</p>
      <button onClick={onClose} className="mt-4 w-full h-14 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xl font-extrabold">Got it, start selling</button>
    </div>
  </div>
);

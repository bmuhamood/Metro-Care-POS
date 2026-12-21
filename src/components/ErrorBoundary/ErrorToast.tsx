import React, { useEffect, useState } from 'react';
import { AlertTriangle, Info, CheckCircle2, X } from 'lucide-react';
import { subscribeErrors, reportError, ErrorEntry } from '../../utils/errorBus';

const MAX_TOASTS = 3;
const AUTO_DISMISS_MS = 6000;

const TOAST_STYLES: Record<ErrorEntry['severity'], { icon: React.ReactNode; box: string; sourceText: string }> = {
  error: {
    icon: <AlertTriangle size={18} className="mt-0.5 shrink-0" />,
    box: 'border-red-200 dark:border-red-800 text-red-700 dark:text-red-200',
    sourceText: 'text-red-400 dark:text-red-300/70',
  },
  info: {
    icon: <Info size={18} className="mt-0.5 shrink-0" />,
    box: 'border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-200',
    sourceText: 'text-sky-400 dark:text-sky-300/70',
  },
  success: {
    icon: <CheckCircle2 size={18} className="mt-0.5 shrink-0" />,
    box: 'border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200',
    sourceText: 'text-emerald-400 dark:text-emerald-300/70',
  },
};

const TOAST_BG: Record<ErrorEntry['severity'], string> = {
  error: 'bg-red-50 dark:bg-red-900/40',
  info: 'bg-sky-50 dark:bg-sky-900/40',
  success: 'bg-emerald-50 dark:bg-emerald-900/40',
};

export const ErrorToast: React.FC = () => {
  const [toasts, setToasts] = useState<ErrorEntry[]>([]);

  useEffect(() => {
    const handleGlobalError = (event: ErrorEvent) => {
      reportError(event.error || event.message, 'Unexpected error');
    };
    const handleRejection = (event: PromiseRejectionEvent) => {
      reportError(event.reason, 'Background task');
    };
    window.addEventListener('error', handleGlobalError);
    window.addEventListener('unhandledrejection', handleRejection);
    const unsubscribe = subscribeErrors((entry) => {
      setToasts((prev) => [...prev, entry].slice(-MAX_TOASTS));
    });
    return () => {
      window.removeEventListener('error', handleGlobalError);
      window.removeEventListener('unhandledrejection', handleRejection);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = setTimeout(() => {
      setToasts((prev) => prev.slice(1));
    }, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [toasts]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-[100] w-full max-w-md px-4 space-y-2 pointer-events-none">
      {toasts.map((toast) => {
        const style = TOAST_STYLES[toast.severity] || TOAST_STYLES.error;
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 ${TOAST_BG[toast.severity] || TOAST_BG.error} border ${style.box} rounded-xl p-3 shadow-lg`}
          >
            {style.icon}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium break-words">{toast.message}</p>
              <p className={`text-xs ${style.sourceText} mt-0.5 capitalize`}>
                {toast.source}
              </p>
            </div>
            <button
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="shrink-0 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
              title="Dismiss"
            >
              <X size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
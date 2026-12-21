import { Settings } from './api';

export function formatCurrency(amount: number | string | undefined | null, settings?: Settings) {
  const n = Number(amount || 0);
  const symbol = settings?.currency || 'UGX';
  return `${symbol} ${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
}

export function formatDateTime(iso: string) {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function todayISO() {
  return new Date().toISOString();
}

export function isToday(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString();
}
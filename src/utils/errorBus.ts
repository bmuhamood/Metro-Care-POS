export interface ErrorEntry {
  id: number;
  message: string;
  source: string;
  timestamp: number;
  /** 'error' | 'success' | 'info' — controls the toast styling. */
  severity: 'error' | 'success' | 'info';
}

type ErrorListener = (entry: ErrorEntry) => void;

let nextId = 0;
const listeners = new Set<ErrorListener>();
const recentMessages: Record<string, number> = {};
const DEDUPE_MS = 10000;

function normalizeMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return 'An unexpected error occurred.';
}

function emit(message: string, source: string, severity: ErrorEntry['severity']): void {
  const now = Date.now();
  if (recentMessages[message] && now - recentMessages[message] < DEDUPE_MS) {
    return;
  }
  recentMessages[message] = now;
  const entry: ErrorEntry = { id: ++nextId, message, source, timestamp: now, severity };
  listeners.forEach((listener) => listener(entry));
}

/** Report an error so subscribed UI (toasts/boundary) can surface it. */
export function reportError(error: unknown, source = 'App'): void {
  emit(normalizeMessage(error), source, 'error');
}

/** Surface a non-error notice (e.g. "Please allow popups"). */
export function notify(message: string, source = 'App'): void {
  emit(message, source, 'info');
}

/** Surface a success toast (e.g. "Product saved"). */
export function notifySuccess(message: string, source = 'App'): void {
  emit(message, source, 'success');
}

export function subscribeErrors(listener: ErrorListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
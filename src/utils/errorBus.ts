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
  const raw = (() => {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string') return error;
    if (error && typeof error === 'object' && 'message' in error) {
      return String((error as { message: unknown }).message);
    }
    return 'An unexpected error occurred.';
  })();
  // Never expose SQL function, table, column or permission names in user-facing errors.
  if (/permission denied|not allowed|\b42501\b/i.test(raw)) {
    console.warn('[Metro Care POS] Permission check failed:', raw);
    return 'Your sign-in may have expired, or you do not have permission for this action. Please sign in again; if it still fails, ask the business owner to check your role or renew the subscription.';
  }
  if (/function\s+(?:public|app)\.[a-z_0-9]+\s*\([^)]*\)\s+(?:does not exist|is not unique)|relation\s+"[^"]+"\s+does not exist/i.test(raw)) {
    console.warn('[Metro Care POS] Database operation failed:', raw);
    return 'This action is temporarily unavailable. Please try again or contact support.';
  }
  return raw;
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
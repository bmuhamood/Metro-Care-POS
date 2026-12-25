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

/** Single place that turns database/network/API failures into simple, clear messages. */
export function normalizeMessage(error: unknown): string {
  const raw = (() => {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string') return error;
    if (error && typeof error === 'object' && 'message' in error) {
      return String((error as { message: unknown }).message);
    }
    return 'Something went wrong. Please try again.';
  })();

  // Never expose SQL function, table, column or permission names in user-facing errors.
  if (/permission denied|not allowed|\b42501\b/i.test(raw)) {
    console.warn('[Metro Care POS] Permission check failed:', raw);
    return 'Your sign-in may have expired, or you do not have permission for this action. Please sign in again; if it still fails, ask the business owner to check your role or renew the subscription.';
  }
  if (/duplicate key|unique constraint|\b23505\b/i.test(raw)) {
    console.warn('[Metro Care POS] Duplicate/conflict:', raw);
    if (/system.?settings|settings/i.test(raw)) return 'Settings were already saved. Please refresh and try again.';
    if (/barcode/i.test(raw)) return 'This barcode is already used by another product. Please use a different barcode.';
    if (/sku/i.test(raw)) return 'This SKU is already used. Please try again.';
    if (/phone|username|email/i.test(raw)) return 'This phone number or account already exists.';
    return 'This item already exists. Please refresh and try again.';
  }
  if (/violates foreign key|\b23503\b/i.test(raw)) {
    console.warn('[Metro Care POS] Missing reference:', raw);
    return 'This item is linked to missing information. Please refresh the page and try again.';
  }
  if (/violates check|\b23514\b/i.test(raw)) {
    console.warn('[Metro Care POS] Invalid value:', raw);
    return 'Some information is not valid. Please check the values and try again.';
  }
  if (/row-level security|\brls\b/i.test(raw)) {
    console.warn('[Metro Care POS] RLS blocked:', raw);
    return 'You do not have permission for this action. Please sign in again or ask the owner for access.';
  }
  if (/failed to fetch|networkerror|network request failed|timeout|load failed/i.test(raw)) {
    console.warn('[Metro Care POS] Network error:', raw);
    return 'Network problem. Check your internet connection and try again.';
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

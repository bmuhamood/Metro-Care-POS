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

/**
 * Single place that turns database/network/API failures into simple, clear messages.
 * Rules are ordered most-specific first, and outputs never contain raw SQL trigger phrases
 * (so normalizing an already-friendly message again returns the same text).
 */
export function normalizeMessage(error: unknown): string {
  const raw = (() => {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string') return error;
    if (error && typeof error === 'object' && 'message' in error) {
      return String((error as { message: unknown }).message);
    }
    return 'Something went wrong. Please try again.';
  })();
  const extra = error && typeof error === 'object'
    ? ` ${String((error as any).code || '')} ${String((error as any).details || '')}`
    : '';
  const text = `${raw} ${extra}`;

  // 1. Authentication token expiry (distinct from role permission failures).
  if (/jwt expired|jwt is expired|invalid jwt|invalid claim|token is expired|token has expired|\bpgrst30[23]\b|refresh_token_not_found|invalid refresh token/i.test(text)) {
    return 'Your sign-in has expired. Please sign in again, then try once more.';
  }

  // 2. Subscription expiry / tenant not writable.
  if (/subscription is not active|subscription (?:has )?expired|tenant_writable|subscription[\s\S]{0,60}renew|renew[\s\S]{0,40}subscription/i.test(text)) {
    return "This business's subscription is not active. Ask the business owner to renew the subscription on the Subscription page, then try again.";
  }

  // 3. Branch scoping (e.g. branch_manager restricted to their own branch).
  if (/you do not have access to this branch|access to (?:that|this) branch is (?:not allowed|denied)|branch.{0,20}(?:not assigned|outside your)/i.test(text)) {
    return 'Your account only has access to your assigned branch. Choose your branch from the list, or ask the owner for access to this branch.';
  }

  // 4. Specific RPC permission guards (`raise exception 'not allowed: %', perm`).
  if (/not allowed:\s*stock\.manage/i.test(text)) {
    return 'Your role cannot add or adjust stock. You can still save the product details (use Save without stock), or ask the owner to allow Stock for your role.';
  }
  if (/not allowed:\s*products\.manage/i.test(text)) {
    return 'Your role cannot update branch prices or this product setting. Save the product details without branch prices, or ask the owner to grant Products permission.';
  }
  if (/product_costs/i.test(text) && /permission denied|not allowed|\b42501\b|row-level security|\brls\b/i.test(text)) {
    return 'Your role cannot save buying prices. Save the product without buying price, or ask the owner to grant Buying Costs permission.';
  }

  // 5. General permission / RLS failures — NEVER tell the user to just sign in again.
  if (/permission denied|not allowed|\b42501\b|row-level security|\brls\b/i.test(text)) {
    console.warn('[Metro Care POS] Permission check failed:', raw);
    return 'Your user role does not have permission for this action. Ask the business owner to grant your role permission, or use an account that has permission.';
  }

  // 6. Duplicate keys.
  if (/duplicate key|unique constraint|\b23505\b/i.test(text)) {
    console.warn('[Metro Care POS] Duplicate/conflict:', raw);
    if (/system.?settings|settings/i.test(text)) return 'Settings were already saved. Please refresh and try again.';
    if (/barcode|product_barcodes/i.test(text)) return 'This barcode is already used by another product. Open that product to edit it, or scan/type a different barcode.';
    if (/sku/i.test(text)) return 'This SKU is already used by another product. Leave SKU blank to auto-generate a new one, or type a different SKU.';
    if (/phone|username|email/i.test(text)) return 'This phone number or account already exists.';
    return 'This record already exists. Refresh the list and try again.';
  }

  // 7. Foreign key violations (e.g. empty-string category_id sent instead of null).
  if (/violates foreign key|\b23503\b|fk_products_/i.test(text)) {
    console.warn('[Metro Care POS] Missing reference:', raw);
    if (/categor/i.test(text)) return 'The selected category is no longer available. Choose a category from the dropdown (or "No category") and save again.';
    if (/supplier/i.test(text)) return 'The selected supplier is no longer available. Choose a supplier from the dropdown (or "No supplier") and save again.';
    if (/branch/i.test(text)) return 'The selected branch is not available. Choose a branch from the dropdown and save again.';
    return 'A selected item (like category, supplier, or branch) is no longer available. Refresh and choose it again from the dropdown list.';
  }

  if (/violates check|\b23514\b/i.test(text)) {
    console.warn('[Metro Care POS] Invalid value:', raw);
    return 'Some information is not valid (for example a negative price or quantity). Check the numbers and try again.';
  }

  // 8. Real network failures (narrow patterns — never plain words like "fetch" inside function names).
  if (/failed to fetch|network request failed|networkerror|network error|load failed|timed out|\btimeout\b|econnrefused|enotfound|eai_again|socket hang up/i.test(text)) {
    console.warn('[Metro Care POS] Network error:', raw);
    return 'Network problem. Check your internet connection and try again.';
  }

  if (/function\s+(?:public|app)\.[a-z_0-9]+\s*\([^)]*\)\s+(?:does not exist|is not unique)|relation\s+"[^"]+"\s+does not exist/i.test(text)) {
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

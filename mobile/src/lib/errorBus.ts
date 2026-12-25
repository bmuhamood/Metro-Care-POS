/** Single place that turns database/network/API failures into simple, clear messages. */
export function normalizeMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw = (() => {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string') return error;
    if (error && typeof error === 'object') {
      const any = error as any;
      return String(any.message || any.error_description || any.error || any.details || any.hint || '');
    }
    return '';
  })();

  if (/fetch|network|internet|connection|timeout|offline|unreachable/i.test(raw)) {
    return "You're offline or the server is unreachable. Please check your connection and try again.";
  }
  // Never expose SQL function, table, column or permission names to the user.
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
    return 'This item is linked to missing information. Please refresh and try again.';
  }
  if (/violates check|\b23514\b/i.test(raw)) {
    console.warn('[Metro Care POS] Invalid value:', raw);
    return 'Some information is not valid. Please check the values and try again.';
  }
  if (/row-level security|\brls\b/i.test(raw)) {
    console.warn('[Metro Care POS] RLS blocked:', raw);
    return 'You do not have permission for this action. Please sign in again or ask the owner for access.';
  }
  if (/function\s+(?:public|app)\.[a-z_0-9]+\s*\([^)]*\)\s+(?:does not exist|is not unique)|relation\s+"[^"]+"\s+does not exist/i.test(raw)) {
    console.warn('[Metro Care POS] Database operation failed:', raw);
    return 'This action is temporarily unavailable. Please try again or contact support.';
  }
  return raw || fallback;
}

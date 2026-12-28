export type FlashKind = 'success' | 'error' | 'warning';
export interface FlashPayload { type: FlashKind; text: string }
export interface FlashItem extends FlashPayload { key: number }

let current: FlashItem | null = null;
const listeners = new Set<(item: FlashItem | null) => void>();

/** Publish a flash message to every mounted FlashToast (root + open RN Modals). */
export function publishFlash(msg: FlashPayload | null): void {
  current = msg ? { type: msg.type, text: msg.text, key: Date.now() + Math.random() } : null;
  listeners.forEach((l) => l(current));
}

export function subscribeFlash(fn: (item: FlashItem | null) => void): () => void {
  listeners.add(fn);
  fn(current);
  return () => { listeners.delete(fn); };
}

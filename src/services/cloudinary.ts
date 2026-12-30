// Client-side Cloudinary helper. The API secret lives ONLY on the server (api/cloudinary-signature.mjs).
import { supabase } from './supabase';
import { getActiveTenantId } from './tenant';

export type UploadCategory = 'products' | 'logos' | 'media';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);

const endpoint = (path: string) => `${API_BASE}/api/${path}`;

const cleanSegment = (value: string) =>
  String(value || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';

/** Compress and resize large images in the browser before uploading. */
async function optimizeImage(file: File): Promise<{ blob: Blob; contentType: string; name: string }> {
  if (file.type === 'image/gif' || file.size <= 350 * 1024) {
    return { blob: file, contentType: file.type, name: file.name };
  }
  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not read image'));
        el.src = objectUrl;
      });
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1200, img.naturalHeight || 1200));
      const width = Math.max(1, Math.round((img.naturalWidth || 1200) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 1200) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { blob: file, contentType: file.type, name: file.name };
      ctx.drawImage(img, 0, 0, width, height);
      // Preserve transparency for PNG/WebP; otherwise use compact JPEG.
      const keepAlpha = file.type === 'image/png' || file.type === 'image/webp';
      const contentType = keepAlpha ? 'image/webp' : 'image/jpeg';
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, contentType, 0.84));
      if (!blob || blob.size >= file.size) return { blob: file, contentType: file.type, name: file.name };
      const ext = contentType === 'image/webp' ? 'webp' : 'jpg';
      const name = `${(file.name.split('.')[0] || 'image').slice(0, 40)}.${ext}`;
      return { blob, contentType, name };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return { blob: file, contentType: file.type, name: file.name };
  }
}

/** Stable, tenant-owned publicId so replacing an image never leaves duplicates behind. */
export function buildMediaPublicId(key: string, category: UploadCategory, tenantId: string, bytes: Uint8Array): string {
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i += 97) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36);
  return `${tenantId}/${cleanSegment(category)}/${cleanSegment(key)}-${suffix}`;
}

/** Extract Cloudinary public_id (including folder) from a secure URL. */
export function publicIdFromCloudinaryUrl(url: string, tenantId?: string | null): string | null {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)cloudinary\.com$/i.test(parsed.hostname)) return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    const uploadIdx = parts.indexOf('upload');
    if (uploadIdx < 0) return null;
    const rest = parts.slice(uploadIdx + 1);
    const versionIdx = rest.findIndex((p) => /^v\d+$/.test(p));
    let idParts = versionIdx >= 0 ? rest.slice(versionIdx + 1) : rest;
    // If there is no version segment, skip leading transformation segments (comma-separated key_value pairs).
    if (versionIdx < 0) {
      while (idParts.length && /^[a-z]_[a-z0-9,._-]+$/i.test(idParts[0]) && idParts[0].includes(',')) idParts = idParts.slice(1);
    }
    if (tenantId) {
      const tenantIdx = idParts.indexOf(tenantId);
      if (tenantIdx >= 0) idParts = idParts.slice(tenantIdx);
    }
    if (!idParts.length) return null;
    const publicId = idParts.join('/').replace(/\.[a-zA-Z0-9]+$/, '');
    return publicId || null;
  } catch {
    return null;
  }
}

async function getAccessToken(forceRefresh = false): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const s = data.session;
  const expMs = s?.expires_at ? s.expires_at * 1000 : 0;
  const expiredOrSoon = !s || !expMs || expMs < Date.now() + 30_000;
  if (!forceRefresh && s?.access_token && !expiredOrSoon) return s.access_token;
  const { data: refreshed } = await supabase.auth.refreshSession().catch(() => ({ data: { session: null } }));
  if (refreshed.session?.access_token) return refreshed.session.access_token;
  if (!forceRefresh && s?.access_token) return s.access_token;
  throw new Error('Your sign-in has expired. Please sign in again.');
}

async function postApiWithTimeout(
  path: string,
  payload: Record<string, unknown>,
  token: string,
  timeoutMs = 25_000,
): Promise<{ status: number; ok: boolean; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await response.text().catch(() => '');
    return { status: response.status, ok: response.ok, text };
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      throw new Error('The image server took too long to respond. Check your internet connection and try again.');
    }
    throw new Error('Could not reach the image server. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
}

async function signedRequest<T>(path: string, payload: Record<string, unknown>): Promise<T> {
  const token = await getAccessToken(false);
  let res = await postApiWithTimeout(path, payload, token);
  if (res.status === 401) {
    // Token may have just expired (or server clock skew): refresh once and retry once.
    const fresh = await getAccessToken(true);
    res = await postApiWithTimeout(path, payload, fresh);
  }
  let data: any = {};
  try { data = res.text ? JSON.parse(res.text) : {}; } catch { /* non-JSON response (e.g. Vercel error page) */ }
  if (!res.ok) {
    const serverMsg = typeof data?.error === 'string' ? data.error : (data?.error?.message || '');
    if (res.status === 404) {
      throw new Error('Image server is not deployed yet. Ask the administrator to deploy the /api endpoints and set VITE_API_BASE_URL.');
    }
    throw new Error(serverMsg || `Image server returned error ${res.status}. Please try again.`);
  }
  return data as T;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      throw new Error('Image upload timed out. Check your internet connection and tap Save again.');
    }
    throw new Error('Could not reach the image server. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Upload an image via a server-signed Cloudinary request and return its HTTPS URL.
 * Replaces any previous image for the same key (old file deleted after successful upload).
 */
export async function uploadCloudinaryImage(
  file: File,
  key: string,
  category: UploadCategory = 'products',
  previousUrl?: string | null,
): Promise<string> {
  const tenantId = getActiveTenantId();
  if (!tenantId) throw new Error('No active business selected.');
  if (!ALLOWED_TYPES.has(file.type)) throw new Error('Only JPG, PNG, WebP, and GIF images are allowed.');
  if (file.size > MAX_BYTES) throw new Error('Image is too large. Maximum size is 10 MB.');

  const optimized = await optimizeImage(file);
  if (optimized.blob.size > MAX_BYTES) throw new Error('Image is too large. Maximum size is 10 MB.');

  const existingId = previousUrl ? publicIdFromCloudinaryUrl(previousUrl, tenantId) : null;
  // Reuse the existing public_id when replacing a product/logo image so there are never duplicates.
  const publicId = existingId && existingId.startsWith(`${tenantId}/`)
    ? existingId
    : buildMediaPublicId(key, category, tenantId, new Uint8Array(await optimized.blob.arrayBuffer()));

  const signed = await signedRequest<{
    cloudName: string;
    apiKey: string;
    params: Record<string, string>;
    signature: string;
    uploadUrl: string;
  }>('cloudinary-signature', {
    tenantId,
    category,
    publicId,
    contentType: optimized.contentType,
    sizeBytes: optimized.blob.size,
  });

  const form = new FormData();
  for (const [k, v] of Object.entries(signed.params)) form.set(k, v);
  form.set('api_key', signed.apiKey);
  form.set('signature', signed.signature);
  form.set('file', optimized.blob, optimized.name);

  const uploadRes = await fetchWithTimeout(signed.uploadUrl, { method: 'POST', body: form }, 60_000);
  const uploaded = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || !uploaded?.secure_url) {
    console.warn('[cloudinary] Upload rejected:', uploaded?.error?.message || uploadRes.status);
    throw new Error(uploaded?.error?.message || 'Image upload failed. Please try again.');
  }
  const url: string = uploaded.secure_url;
  if (!url.startsWith('https://')) throw new Error('Image upload failed. Please try again.');
  return url;
}

/** Delete an old Cloudinary image belonging to the active tenant. Never throws to callers. */
export async function deleteCloudinaryImage(url?: string | null): Promise<void> {
  if (!url) return;
  const tenantId = getActiveTenantId();
  const publicId = publicIdFromCloudinaryUrl(url, tenantId);
  if (!tenantId || !publicId || !publicId.startsWith(`${tenantId}/`)) return;
  try {
    await signedRequest('cloudinary-delete', { tenantId, publicId });
  } catch (e) {
    console.warn('[cloudinary] Could not remove previous image:', e);
  }
}

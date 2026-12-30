// Mobile Cloudinary client. The API secret lives ONLY on the server (/api/cloudinary-signature).
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from './supabase';
import { getActiveTenantId } from './tenant';

export type UploadCategory = 'products' | 'logos' | 'media';

const API_BASE = String(process.env.EXPO_PUBLIC_API_BASE_URL || 'https://metro-care-pos.vercel.app').replace(/\/+$/, '');
const MAX_BYTES = 10 * 1024 * 1024;
const endpoint = (path: string) => `${API_BASE}/api/${path}`;

const cleanSegment = (value: string) =>
  String(value || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';

function buildMediaPublicId(key: string, category: UploadCategory, tenantId: string, base64: string): string {
  let hash = 2166136261;
  for (let i = 0; i < base64.length; i += 97) {
    hash ^= base64.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${tenantId}/${cleanSegment(category)}/${cleanSegment(key)}-${(hash >>> 0).toString(36)}`;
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
    if (versionIdx < 0) {
      while (idParts.length && /^[a-z]_[a-z0-9,._-]+$/i.test(idParts[0]) && idParts[0].includes(',')) idParts = idParts.slice(1);
    }
    if (tenantId) {
      const idx = idParts.indexOf(tenantId);
      if (idx >= 0) idParts = idParts.slice(idx);
    }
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
    const fresh = await getAccessToken(true);
    res = await postApiWithTimeout(path, payload, fresh);
  }
  let data: any = {};
  try { data = res.text ? JSON.parse(res.text) : {}; } catch { /* non-JSON response (e.g. Vercel error page) */ }
  if (!res.ok) {
    const serverMsg = typeof data?.error === 'string' ? data.error : (data?.error?.message || '');
    if (res.status === 404) {
      throw new Error('Image server is not deployed yet. Ask the administrator to deploy the /api endpoints and set EXPO_PUBLIC_API_BASE_URL.');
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

/** Compress/resize on-device before uploading to keep uploads fast and storage small. */
async function optimize(uri: string, name: string, mime: string) {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) throw new Error('The selected image could not be read. Please try again.');
  const originalSize = info.exists ? (info.size ?? 0) : 0;
  const needsConvert = !/^image\/(jpe?g|png|webp|gif)$/.test(mime);
  const large = originalSize > 350 * 1024;
  if (!needsConvert && !large) {
    return { uri, name, mime, size: originalSize };
  }
  const actions: ImageManipulator.Action[] = large ? [{ resize: { width: 1200 } }] : [];
  const format = mime === 'image/png'
    ? ImageManipulator.SaveFormat.PNG
    : mime === 'image/webp'
      ? ImageManipulator.SaveFormat.WEBP
      : ImageManipulator.SaveFormat.JPEG;
  const out = await ImageManipulator.manipulateAsync(uri, actions, {
    compress: 0.84,
    format: needsConvert ? ImageManipulator.SaveFormat.JPEG : format,
  });
  const finalMime = needsConvert ? 'image/jpeg' : mime;
  const ext = finalMime === 'image/png' ? 'png' : finalMime === 'image/webp' ? 'webp' : 'jpg';
  const finalName = name.replace(/\.[a-z0-9]+$/i, '') + '.' + ext;
  const outInfo = await FileSystem.getInfoAsync(out.uri);
  const finalSize = outInfo.exists ? (outInfo.size ?? originalSize) : originalSize;
  return { uri: out.uri, name: finalName, mime: finalMime, size: finalSize };
}

/**
 * Upload a local image via server-signed Cloudinary request and return its HTTPS URL.
 * Reuses the existing public_id when replacing an image so no duplicates accumulate.
 */
export async function uploadCloudinaryImage(
  uri: string,
  name: string,
  key: string,
  category: UploadCategory = 'products',
  previousUrl?: string | null,
): Promise<string> {
  const tenantId = getActiveTenantId();
  if (!tenantId) throw new Error('No active business selected.');

  const ext = (name.split('.').pop() || '').toLowerCase();
  const guessedMime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
  const opt = await optimize(uri, name, guessedMime);
  if (opt.size > MAX_BYTES) throw new Error('Image is too large. Maximum size is 10 MB.');

  const base64 = await FileSystem.readAsStringAsync(opt.uri, { encoding: FileSystem.EncodingType.Base64 });
  const existingId = previousUrl ? publicIdFromCloudinaryUrl(previousUrl, tenantId) : null;
  const publicId = existingId && existingId.startsWith(`${tenantId}/`)
    ? existingId
    : buildMediaPublicId(key, category, tenantId, base64);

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
    contentType: opt.mime,
    sizeBytes: opt.size,
  });

  const form = new FormData();
  for (const [k, v] of Object.entries(signed.params)) form.append(k, v);
  form.append('api_key', signed.apiKey);
  form.append('signature', signed.signature);
  // @ts-expect-error React Native FormData file object
  form.append('file', { uri: opt.uri, name: opt.name, type: opt.mime });

  const uploadRes = await fetchWithTimeout(signed.uploadUrl, { method: 'POST', body: form }, 60_000);
  const uploaded = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || !uploaded?.secure_url) {
    console.warn('[cloudinary] Upload rejected:', uploaded?.error?.message || uploadRes.status);
    throw new Error(uploaded?.error?.message || 'Image upload failed. Please try again.');
  }
  if (!String(uploaded.secure_url).startsWith('https://')) throw new Error('Image upload failed. Please try again.');
  return uploaded.secure_url;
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

// Server-side signed Cloudinary upload endpoint (Vercel Node serverless handler).
// Requires env vars: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET,
// VITE_SUPABASE_URL (or SUPABASE_URL), VITE_SUPABASE_ANON_KEY (or SUPABASE_ANON_KEY).
// The API secret must NEVER be exposed to web/mobile clients or committed to the repo.
import {
  buildUploadParams,
  corsHeaders,
  findMembership,
  hasPermission,
  isUuid,
  sendJson,
  signParams,
} from './_lib/cloudinarySign.mjs';

const ALLOWED_CATEGORIES = new Set(['products', 'logos', 'media']);
const FETCH_TIMEOUT_MS = 8000;

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    for (const [k, v] of Object.entries(corsHeaders())) res.setHeader(k, v);
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });

  try {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY || process.env.CLOUDINARY_KEY || process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET || process.env.CLOUDINARY_SECRET;
    const missing = [!cloudName && 'CLOUDINARY_CLOUD_NAME', !apiKey && 'CLOUDINARY_API_KEY', !apiSecret && 'CLOUDINARY_API_SECRET'].filter(Boolean);
    if (missing.length) {
      console.warn('[cloudinary-signature] Missing server configuration:', missing.join(', '));
      return sendJson(res, 503, { error: `Image server not configured (missing: ${missing.join(', ')}). Add them in Vercel env vars and redeploy.` });
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      console.warn('[cloudinary-signature] Missing Supabase server configuration.');
      return sendJson(res, 503, { error: 'Image uploads are not configured yet. Please contact the platform administrator.' });
    }

    const authHeader = String(req.headers?.authorization || '');
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return sendJson(res, 401, { error: 'Your session has expired. Please sign in again.' });

    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = body ? JSON.parse(body) : {}; } catch { return sendJson(res, 400, { error: 'Invalid upload request.' }); }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { error: 'Invalid upload request.' });
    }
    const tenantId = String(body.tenantId || '');
    const category = String(body.category || 'products');
    const publicId = String(body.publicId || '');
    const contentType = String(body.contentType || '');
    const sizeBytes = Number(body.sizeBytes || 0);

    if (!isUuid(tenantId)) return sendJson(res, 400, { error: 'No active business selected.' });
    if (!ALLOWED_CATEGORIES.has(category)) return sendJson(res, 400, { error: 'Invalid upload category.' });
    if (!/^image\/(jpe?g|png|webp|gif)$/.test(contentType)) {
      return sendJson(res, 400, { error: 'Only JPG, PNG, WebP, and GIF images are allowed.' });
    }
    if (sizeBytes > 10 * 1024 * 1024) {
      return sendJson(res, 400, { error: 'Image is too large. Maximum size is 10 MB.' });
    }

    // Verify the caller's Supabase JWT and tenant membership/permission using the anon key.
    // RLS and SECURITY DEFINER RPCs run as the authenticated user; no service-role key is used.
    const userRes = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!userRes.ok) return sendJson(res, 401, { error: 'Your session has expired. Please sign in again.' });
    const user = await userRes.json().catch(() => null);
    if (!user?.id) return sendJson(res, 401, { error: 'Your session has expired. Please sign in again.' });

    const membership = await findMembership(supabaseUrl, anonKey, token, tenantId);
    if (!hasPermission(membership ? { ...membership, is_active: true } : null, 'products.manage')) {
      return sendJson(res, 403, { error: 'You do not have permission to upload images for this business. Ask the business owner to grant Products permission.' });
    }

    const params = buildUploadParams({ tenantId, category, publicId });
    const signature = signParams(params, apiSecret);

    return sendJson(res, 200, {
      cloudName,
      apiKey,
      params,
      signature,
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    });
  } catch (e) {
    console.warn('[cloudinary-signature]', e?.message || e);
    const message = String(e?.message || '');
    if (message.includes('Invalid media') || message.startsWith('Unexpected token')) {
      return sendJson(res, 400, { error: 'Invalid upload request.' });
    }
    if (/timeout|aborted/i.test(message)) {
      return sendJson(res, 504, { error: 'Image server took too long to verify your account. Please try again.' });
    }
    return sendJson(res, 500, { error: 'Could not prepare the image upload. Please try again.' });
  }
}

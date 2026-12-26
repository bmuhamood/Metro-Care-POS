// Server-side signed Cloudinary upload endpoint.
// Requires env vars: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET,
// VITE_SUPABASE_URL (or SUPABASE_URL), VITE_SUPABASE_ANON_KEY (or SUPABASE_ANON_KEY).
// The API secret must NEVER be exposed to web/mobile clients or committed to the repo.
import {
  buildUploadParams,
  corsHeaders,
  hasPermission,
  isUuid,
  jsonResponse,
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
  if (req.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' });

  try {
    const authHeader = String(req.headers?.authorization || '');
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' });

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY || process.env.CLOUDINARY_KEY || process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET || process.env.CLOUDINARY_SECRET;
    const missing = [!cloudName && 'CLOUDINARY_CLOUD_NAME', !apiKey && 'CLOUDINARY_API_KEY', !apiSecret && 'CLOUDINARY_API_SECRET'].filter(Boolean);
    if (missing.length) {
      console.warn('[cloudinary-signature] Missing server configuration:', missing.join(', '));
      return jsonResponse(503, { error: `Image server not configured (missing: ${missing.join(', ')}). Add them in Vercel env vars and redeploy.` });
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      console.warn('[cloudinary-signature] Missing Supabase server configuration.');
      return jsonResponse(503, { error: 'Image uploads are not configured yet. Please contact the platform administrator.' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const tenantId = String(body.tenantId || '');
    const category = String(body.category || 'products');
    const publicId = String(body.publicId || '');
    const contentType = String(body.contentType || '');
    const sizeBytes = Number(body.sizeBytes || 0);

    if (!isUuid(tenantId)) return jsonResponse(400, { error: 'No active business selected.' });
    if (!ALLOWED_CATEGORIES.has(category)) return jsonResponse(400, { error: 'Invalid upload category.' });
    if (!/^image\/(jpe?g|png|webp|gif)$/.test(contentType)) {
      return jsonResponse(400, { error: 'Only JPG, PNG, WebP, and GIF images are allowed.' });
    }
    if (sizeBytes > 10 * 1024 * 1024) {
      return jsonResponse(400, { error: 'Image is too large. Maximum size is 10 MB.' });
    }

    // Verify the caller's Supabase JWT and tenant membership/permission using the anon key.
    // RLS is evaluated as the authenticated user; no service-role key is used.
    const userRes = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!userRes.ok) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' });
    const user = await userRes.json();
    if (!user?.id) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' });

    const memRes = await fetch(
      `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/business_memberships?select=role,permissions,is_active&business_id=eq.${encodeURIComponent(tenantId)}&user_id=eq.${encodeURIComponent(user.id)}&is_active=eq.true&limit=1`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
    );
    if (!memRes.ok) return jsonResponse(403, { error: 'You do not have permission to upload images for this business.' });
    const memberships = await memRes.json();
    if (!hasPermission(memberships[0], 'products.manage')) {
      return jsonResponse(403, { error: 'You do not have permission to upload images for this business.' });
    }

    const bizRes = await fetch(
      `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/businesses?select=id&id=eq.${encodeURIComponent(tenantId)}&is_active=eq.true&limit=1`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
    );
    if (bizRes.ok) {
      const biz = await bizRes.json();
      if (!biz.length) return jsonResponse(403, { error: 'This business is not active.' });
    }

    const params = buildUploadParams({ tenantId, category, publicId });
    const signature = signParams(params, apiSecret);

    return jsonResponse(200, {
      cloudName,
      apiKey,
      params,
      signature,
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    });
  } catch (e) {
    console.warn('[cloudinary-signature]', e?.message || e);
    const message = String(e?.message || '');
    if (message.includes('Invalid media') || message === 'Unexpected token' || message.startsWith('Unexpected token')) {
      return jsonResponse(400, { error: 'Invalid upload request.' });
    }
    if (/timeout|aborted/i.test(message)) {
      return jsonResponse(504, { error: 'Image server took too long to verify your account. Please try again.' });
    }
    return jsonResponse(500, { error: 'Could not prepare the image upload. Please try again.' });
  }
}

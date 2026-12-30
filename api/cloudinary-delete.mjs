// Server-side signed Cloudinary delete endpoint (Vercel Node serverless handler).
// Requires rotated CLOUDINARY_API_SECRET in server-only env vars.
import {
  buildDestroyParams,
  corsHeaders,
  findMembership,
  hasPermission,
  isUuid,
  sendJson,
  signParams,
} from './_lib/cloudinarySign.mjs';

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
      console.warn('[cloudinary-delete] Missing server configuration:', missing.join(', '));
      return sendJson(res, 503, { error: `Image server not configured (missing: ${missing.join(', ')}). Add them in Vercel env vars and redeploy.` });
    }
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      return sendJson(res, 503, { error: 'Image management is not configured yet. Please contact the platform administrator.' });
    }

    const authHeader = String(req.headers?.authorization || '');
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return sendJson(res, 401, { error: 'Your session has expired. Please sign in again.' });

    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = body ? JSON.parse(body) : {}; } catch { return sendJson(res, 400, { error: 'Invalid delete request.' }); }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { error: 'Invalid delete request.' });
    }
    const tenantId = String(body.tenantId || '');
    const publicId = String(body.publicId || '');
    if (!isUuid(tenantId)) return sendJson(res, 400, { error: 'No active business selected.' });

    const userRes = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!userRes.ok) return sendJson(res, 401, { error: 'Your session has expired. Please sign in again.' });
    const user = await userRes.json().catch(() => null);
    if (!user?.id) return sendJson(res, 401, { error: 'Your session has expired. Please sign in again.' });

    const membership = await findMembership(supabaseUrl, anonKey, token, tenantId);
    if (!hasPermission(membership ? { ...membership, is_active: true } : null, 'products.manage')) {
      return sendJson(res, 403, { error: 'You do not have permission to manage images for this business. Ask the business owner to grant Products permission.' });
    }

    const params = buildDestroyParams({ tenantId, publicId });
    const signature = signParams(params, apiSecret);

    const form = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, api_key: apiKey, signature })) form.set(k, v);
    const destroyRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(10000),
    });
    const destroyJson = await destroyRes.json().catch(() => ({}));
    if (!destroyRes.ok || destroyJson.result !== 'ok') {
      console.warn('[cloudinary-delete]', destroyJson?.result || destroyRes.status);
      return sendJson(res, 502, { error: 'Could not delete the existing image. The product update was not affected.' });
    }
    return sendJson(res, 200, { ok: true });
  } catch (e) {
    console.warn('[cloudinary-delete]', e?.message || e);
    const msg = String(e?.message || '');
    if (/Invalid media|does not belong/i.test(msg)) {
      return sendJson(res, 400, { error: 'That image cannot be deleted.' });
    }
    if (/timeout|aborted/i.test(msg)) {
      return sendJson(res, 504, { error: 'Image server took too long to respond. Please try again.' });
    }
    return sendJson(res, 400, { error: 'Could not delete the existing image.' });
  }
}

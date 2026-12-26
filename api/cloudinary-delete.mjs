// Server-side signed Cloudinary delete endpoint. Requires rotated CLOUDINARY_API_SECRET in env.
import {
  buildDestroyParams,
  corsHeaders,
  hasPermission,
  isUuid,
  jsonResponse,
  signParams,
} from './_lib/cloudinarySign.mjs';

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
      console.warn('[cloudinary-delete] Missing server configuration:', missing.join(', '));
      return jsonResponse(503, { error: `Image server not configured (missing: ${missing.join(', ')}). Add them in Vercel env vars and redeploy.` });
    }
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      return jsonResponse(503, { error: 'Image management is not configured yet. Please contact the platform administrator.' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const tenantId = String(body.tenantId || '');
    const publicId = String(body.publicId || '');
    if (!isUuid(tenantId)) return jsonResponse(400, { error: 'No active business selected.' });

    const userRes = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!userRes.ok) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' });
    const user = await userRes.json();
    if (!user?.id) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' });

    const memRes = await fetch(
      `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/business_memberships?select=role,permissions,is_active&business_id=eq.${encodeURIComponent(tenantId)}&user_id=eq.${encodeURIComponent(user.id)}&is_active=eq.true&limit=1`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) },
    );
    if (!memRes.ok) return jsonResponse(403, { error: 'You do not have permission to manage images for this business.' });
    const memberships = await memRes.json();
    if (!hasPermission(memberships[0], 'products.manage')) {
      return jsonResponse(403, { error: 'You do not have permission to manage images for this business.' });
    }

    const params = buildDestroyParams({ tenantId, publicId });
    const signature = signParams(params, apiSecret);

    const form = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, api_key: apiKey, signature })) form.set(k, v);
    const destroyRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
      method: 'POST',
      body: form,
    });
    const destroyJson = await destroyRes.json().catch(() => ({}));
    if (!destroyRes.ok || destroyJson.result !== 'ok') {
      console.warn('[cloudinary-delete]', destroyJson?.result || destroyRes.status);
      return jsonResponse(502, { error: 'Could not delete the existing image. The product update was not affected.' });
    }
    return jsonResponse(200, { ok: true });
  } catch (e) {
    console.warn('[cloudinary-delete]', e?.message || e);
    if (/timeout|aborted/i.test(String(e?.message || ''))) {
      return jsonResponse(504, { error: 'Image server took too long to verify your account. Please try again.' });
    }
    return jsonResponse(400, { error: 'Could not delete the existing image.' });
  }
}

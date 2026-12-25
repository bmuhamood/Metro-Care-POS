// Server-side only. Never import this file from web/mobile client code.
import { createHash } from 'node:crypto';

const ROLE_PERMISSIONS = {
  owner: null, // all permissions
  admin: null,
  branch_manager: ['products.manage', 'customers.manage', 'suppliers.manage', 'expenses.manage', 'stock.manage', 'stock.transfer', 'credit.manage', 'reports.view', 'sales.delete', 'costs.view', 'sales.discount', 'sales.credit', 'sales.custom_price'],
  supervisor: ['customers.manage', 'credit.manage', 'reports.view', 'sales.discount', 'sales.credit', 'sales.custom_price'],
  inventory_manager: ['products.manage', 'categories.manage', 'suppliers.manage', 'stock.manage', 'stock.transfer', 'costs.view'],
  accountant: ['expenses.manage', 'capital.manage', 'credit.manage', 'reports.view', 'audit.view', 'costs.view'],
};

/** Mirror of app.has_perm(biz, perm) in Supabase, evaluated on membership rows read with the caller's JWT. */
export function hasPermission(membership, permission) {
  if (!membership || !membership.is_active) return false;
  const role = String(membership.role || '');
  if (role === 'owner' || role === 'admin') return true;
  const rolePerms = ROLE_PERMISSIONS[role] || [];
  const explicit = Array.isArray(membership.permissions) ? membership.permissions : [];
  return rolePerms.includes(permission) || explicit.includes(permission);
}

export const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));

/** Cloudinary signature: SHA-1 of alphabetically sorted key=value pairs + API secret. */
export function signParams(params, apiSecret) {
  if (!apiSecret) throw new Error('Cloudinary is not configured on the server.');
  const canonical = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1').update(canonical + apiSecret).digest('hex');
}

export function buildUploadParams({ tenantId, category = 'products', publicId, timestamp = Math.floor(Date.now() / 1000) }) {
  const safeCategory = /^[a-z0-9_-]{1,24}$/.test(category) ? category : 'products';
  let safeId = String(publicId || '')
    .replace(/[^a-zA-Z0-9/_-]/g, '')
    .replace(/^\/+|\/+$/g, '')
    .slice(0, 160);
  // Always scope public_id under the authenticated tenant so one tenant cannot overwrite another's media.
  if (!safeId.startsWith(`${tenantId}/`)) {
    safeId = safeId.startsWith(`${safeCategory}/`) ? `${tenantId}/${safeId}` : `${tenantId}/${safeCategory}/${safeId}`;
  }
  if (safeId.includes('/..') || safeId.split('/').length < 3) throw new Error('Invalid media identifier.');
  return {
    invalidate: 'true',
    overwrite: 'true',
    public_id: safeId,
    resource_type: 'image',
    timestamp: String(timestamp),
    transformation: 'f_auto,q_auto,w_1200,c_limit',
    eager: 'c_fill,w_300,h_300,q_auto,f_auto',
    eager_async: 'false',
  };
}

export function buildDestroyParams({ tenantId, publicId, timestamp = Math.floor(Date.now() / 1000) }) {
  const safeId = String(publicId || '')
    .replace(/[^a-zA-Z0-9/_-]/g, '')
    .replace(/^\/+|\/+$/g, '')
    .slice(0, 200);
  // Never allow deleting another tenant's media.
  if (!safeId.startsWith(`${tenantId}/`)) throw new Error('That media does not belong to this business.');
  return {
    invalidate: 'true',
    public_id: safeId,
    timestamp: String(timestamp),
  };
}

export function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
  };
}

export function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders() });
}

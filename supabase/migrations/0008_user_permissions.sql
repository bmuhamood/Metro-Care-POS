-- Add per-user CRUD permissions column (admin implicitly has all rights).
-- Permissions are stored as a JSON array of string keys, e.g. ["products.manage","sales.delete"].
alter table public.users
  add column if not exists permissions jsonb default '[]'::jsonb;
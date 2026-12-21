-- =====================================================================
-- JJ Fresh Chemicals POS - Users security questions (password recovery)
-- Run this in: Supabase Dashboard > SQL Editor > New query
-- Adds password-recovery support: security question + hashed answer.
-- Backfills the default question and answer ("1234") for all existing
-- users so everyone can use the "Forgot password?" flow immediately.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;
-- Supabase keeps pgcrypto in the 'extensions' schema; make digest() resolvable inside this migration.
set local search_path = public, extensions;

alter table public.users
  add column if not exists security_question text,
  add column if not exists security_answer_hash text;

-- Default question for existing users (must match src/data/seedData.ts)
update public.users
set security_question = coalesce(security_question, 'Your mother''s maiden name?')
where security_question is null;

-- Default answer "1234" hashed exactly like the app does (lowercase hex SHA-256)
update public.users
set security_answer_hash = coalesce(
  security_answer_hash,
  encode(digest('1234', 'sha256'), 'hex')
)
where security_answer_hash is null;

-- Keep the publishable (anon) key able to read/write users
grant select, insert, update, delete on public.users to anon;
grant select, insert, update, delete on public.users to authenticated;
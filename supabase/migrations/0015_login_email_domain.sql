
-- 0015: use a valid email domain for synthetic mobile logins.
-- GoTrue rejects the old @login.metrocare.pos domain (invalid TLD), so
-- signInWithPassword() failed even with a correct password. Switch to .com.

create or replace function app.login_email(p text) returns text
language sql immutable as $$ select app.normalize_login(p) || '@login.metrocare.com' $$;

-- Migrate existing synthetic auth users (and their identities) to the new domain.
update auth.users
   set email = replace(email, '@login.metrocare.pos', '@login.metrocare.com'),
       email_confirmed_at = coalesce(email_confirmed_at, now()),
       confirmation_token = coalesce(confirmation_token, ''),
       email_change = coalesce(email_change, ''),
       email_change_token_new = coalesce(email_change_token_new, ''),
       recovery_token = coalesce(recovery_token, ''),
       instance_id = coalesce(instance_id, '00000000-0000-0000-0000-000000000000'::uuid),
       updated_at = now()
 where email like '%@login.metrocare.pos';

update auth.identities
   set identity_data = jsonb_set(
         identity_data,
         '{email}',
         to_jsonb(replace(identity_data->>'email', '@login.metrocare.pos', '@login.metrocare.com'))
       ),
       updated_at = now()
 where identity_data->>'email' like '%@login.metrocare.pos';

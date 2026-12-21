-- Storage bucket for product images + policies + logo_url column for settings.
-- Run this in Supabase SQL Editor (it runs as the postgres role).

alter table public.system_settings
  add column if not exists logo_url text default '';

insert into storage.buckets (id, name, public, file_size_limit)
values ('product-images', 'product-images', true, 5242880)
on conflict (id) do nothing;

create policy "product images public read"
  on storage.objects for select
  using (bucket_id = 'product-images');

create policy "product images anon upload"
  on storage.objects for insert
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] = 'products');

create policy "product images anon update"
  on storage.objects for update
  using (bucket_id = 'product-images');

create policy "product images anon delete"
  on storage.objects for delete
  using (bucket_id = 'product-images');
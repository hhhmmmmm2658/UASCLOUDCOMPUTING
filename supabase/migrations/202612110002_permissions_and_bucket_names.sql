alter table public.buckets
  drop constraint if exists buckets_name_format;

grant usage on schema public to authenticated;
grant select, insert, update, delete
  on table public.buckets, public.folders, public.files
  to authenticated;

grant usage on schema storage to authenticated;
grant select, insert, update, delete
  on table storage.objects
  to authenticated;

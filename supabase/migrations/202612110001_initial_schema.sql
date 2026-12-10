create extension if not exists pgcrypto;

create table if not exists public.buckets (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  created_at timestamptz not null default now(),
  constraint buckets_name_not_blank check (length(btrim(name)) > 0)
);

create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  bucket_id uuid not null references public.buckets(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint folders_name_not_blank check (length(btrim(name)) > 0),
  constraint folders_bucket_name_unique unique (bucket_id, name),
  constraint folders_id_bucket_unique unique (id, bucket_id)
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  bucket_id uuid not null references public.buckets(id) on delete cascade,
  folder_id uuid not null,
  name text not null,
  extension text not null,
  size bigint not null check (size >= 0),
  content_type text not null,
  storage_path text not null unique,
  uploaded_at timestamptz not null default now(),
  constraint files_name_not_blank check (length(btrim(name)) > 0),
  constraint files_supported_extension check (extension in ('pdf', 'docx', 'xlsx', 'jpg')),
  constraint files_folder_bucket_fkey
    foreign key (folder_id, bucket_id)
    references public.folders (id, bucket_id)
    on delete cascade
);

create index if not exists folders_bucket_id_idx on public.folders (bucket_id);
create index if not exists files_bucket_id_idx on public.files (bucket_id);
create index if not exists files_folder_id_idx on public.files (folder_id);
create index if not exists files_name_lower_idx on public.files (lower(name));

alter table public.buckets enable row level security;
alter table public.folders enable row level security;
alter table public.files enable row level security;

drop policy if exists "Authenticated admins manage buckets" on public.buckets;
create policy "Authenticated admins manage buckets"
  on public.buckets for all to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "Authenticated admins manage folders" on public.folders;
create policy "Authenticated admins manage folders"
  on public.folders for all to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists "Authenticated admins manage files" on public.files;
create policy "Authenticated admins manage files"
  on public.files for all to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'educloud-files',
  'educloud-files',
  false,
  26214400,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/pjpeg'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Authenticated admins manage EduCloud objects" on storage.objects;
create policy "Authenticated admins manage EduCloud objects"
  on storage.objects for all to authenticated
  using (bucket_id = 'educloud-files' and auth.uid() is not null)
  with check (bucket_id = 'educloud-files' and auth.uid() is not null);

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.buckets, public.folders, public.files to authenticated;
grant usage on schema storage to authenticated;
grant select, insert, update, delete on table storage.objects to authenticated;

with required_buckets(name, description) as (
  values
    ('bucket-akademik', 'Penyimpanan data mahasiswa'),
    ('bucket-dosen', 'Penyimpanan data dosen'),
    ('bucket-materi', 'Penyimpanan materi perkuliahan'),
    ('bucket-administrasi', 'Dokumen administrasi'),
    ('bucket-arsip', 'Penyimpanan arsip akademik')
)
insert into public.buckets (name, description)
select name, description from required_buckets
on conflict (name) do update
set description = excluded.description;

with required_folders(bucket_name, folder_name) as (
  values
    ('bucket-akademik', 'Data_Mahasiswa'),
    ('bucket-akademik', 'Data_Nilai'),
    ('bucket-akademik', 'Kartu_Rencana_Studi'),
    ('bucket-akademik', 'Transkrip_Nilai'),
    ('bucket-dosen', 'Data_Dosen'),
    ('bucket-dosen', 'RPS'),
    ('bucket-dosen', 'Materi_Pengajaran'),
    ('bucket-materi', 'Materi_Kuliah'),
    ('bucket-materi', 'Modul'),
    ('bucket-materi', 'Presentasi'),
    ('bucket-administrasi', 'Surat'),
    ('bucket-administrasi', 'Formulir'),
    ('bucket-administrasi', 'Dokumen_Keuangan'),
    ('bucket-arsip', 'Arsip_Akademik'),
    ('bucket-arsip', 'Dokumen_Lama'),
    ('bucket-arsip', 'Tahun_Akademik')
)
insert into public.folders (bucket_id, name)
select buckets.id, required_folders.folder_name
from required_folders
join public.buckets on public.buckets.name = required_folders.bucket_name
on conflict (bucket_id, name) do nothing;

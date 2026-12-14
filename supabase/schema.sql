-- Sigma Infosys CCTV Portal - independent Supabase schema
-- Run ONLY in the NEW Supabase project created for this CCTV application.
-- This script does not reference or modify any Student ID project.

create extension if not exists pgcrypto;
create schema if not exists private;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text,
  role text not null default 'security_operator'
    check (role in ('super_admin', 'security_operator', 'auditor')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cameras (
  id uuid primary key default gen_random_uuid(),
  camera_code text not null unique,
  name text not null,
  zone text not null check (zone in ('HQ Lobby', 'Server Room', 'R&D Wing', 'Perimeter')),
  ip_address inet,
  mac_address macaddr,
  resolution text,
  bitrate_mbps numeric(8,2) check (bitrate_mbps is null or bitrate_mbps >= 0),
  firmware text,
  status text not null default 'Offline' check (status in ('Online', 'Offline', 'Warning', 'Maintenance')),
  alert boolean not null default false,
  position_x integer not null default 100,
  position_y integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  alert_code text not null unique,
  camera_code text references public.cameras(camera_code) on update cascade on delete set null,
  alert_type text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  confidence numeric(5,2) check (confidence is null or confidence between 0 and 100),
  description text,
  occurred_at timestamptz not null default now(),
  acknowledged boolean not null default false,
  acknowledged_by uuid references public.profiles(id) on delete set null,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  user_email text,
  user_role text,
  action text not null,
  target text,
  source_ip inet,
  created_at timestamptz not null default now()
);

create table if not exists public.evidence_exports (
  id uuid primary key default gen_random_uuid(),
  camera_code text not null,
  start_time timestamptz not null,
  end_time timestamptz not null,
  manifest_hash text not null,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint evidence_time_range check (end_time > start_time)
);

create table if not exists public.system_settings (
  setting_key text primary key,
  setting_value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists alerts_occurred_at_idx on public.alerts (occurred_at desc);
create index if not exists alerts_acknowledged_idx on public.alerts (acknowledged, occurred_at desc);
create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);
create index if not exists cameras_zone_idx on public.cameras (zone);
create index if not exists evidence_exports_created_at_idx on public.evidence_exports (created_at desc);

-- Role lookup is isolated in a non-exposed schema. It reads only the caller's profile.
create or replace function private.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles as p
  where p.id = (select auth.uid())
  limit 1;
$$;
revoke all on function private.current_user_role() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.current_user_role() to authenticated;

-- New Auth users receive a basic operator profile. Elevate trusted admins manually below.
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    'security_operator'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(public.profiles.full_name, excluded.full_name);
  return new;
end;
$$;
revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_sigma_cctv on auth.users;
create trigger on_auth_user_created_sigma_cctv
after insert on auth.users
for each row execute function private.handle_new_auth_user();

-- updated_at trigger helper.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function private.set_updated_at();
drop trigger if exists cameras_set_updated_at on public.cameras;
create trigger cameras_set_updated_at before update on public.cameras
for each row execute function private.set_updated_at();

-- Enable Row Level Security on every table exposed through the Data API.
alter table public.profiles enable row level security;
alter table public.cameras enable row level security;
alter table public.alerts enable row level security;
alter table public.audit_logs enable row level security;
alter table public.evidence_exports enable row level security;
alter table public.system_settings enable row level security;

-- Profiles: members can see their own record; administrators can view/manage all profiles.
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin on public.profiles
for select to authenticated
using (id = (select auth.uid()) or (select private.current_user_role()) = 'super_admin');
drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles
for update to authenticated
using ((select private.current_user_role()) = 'super_admin')
with check ((select private.current_user_role()) = 'super_admin');

-- Cameras: authenticated members can read; operators/admins can manage.
drop policy if exists cameras_select_authenticated on public.cameras;
create policy cameras_select_authenticated on public.cameras
for select to authenticated using (true);
drop policy if exists cameras_insert_operators on public.cameras;
create policy cameras_insert_operators on public.cameras
for insert to authenticated
with check ((select private.current_user_role()) in ('super_admin', 'security_operator'));
drop policy if exists cameras_update_operators on public.cameras;
create policy cameras_update_operators on public.cameras
for update to authenticated
using ((select private.current_user_role()) in ('super_admin', 'security_operator'))
with check ((select private.current_user_role()) in ('super_admin', 'security_operator'));
drop policy if exists cameras_delete_admin on public.cameras;
create policy cameras_delete_admin on public.cameras
for delete to authenticated
using ((select private.current_user_role()) = 'super_admin');

-- Alerts: authenticated members can read; operators/admins can acknowledge/update.
drop policy if exists alerts_select_authenticated on public.alerts;
create policy alerts_select_authenticated on public.alerts
for select to authenticated using (true);
drop policy if exists alerts_update_operators on public.alerts;
create policy alerts_update_operators on public.alerts
for update to authenticated
using ((select private.current_user_role()) in ('super_admin', 'security_operator'))
with check ((select private.current_user_role()) in ('super_admin', 'security_operator'));
-- AI alert ingestion is performed by the trusted backend/service role, not browser clients.

-- Audit trail: admins and auditors can read; authenticated users can append their own actions.
drop policy if exists audit_logs_select_admin_auditor on public.audit_logs;
create policy audit_logs_select_admin_auditor on public.audit_logs
for select to authenticated
using ((select private.current_user_role()) in ('super_admin', 'auditor'));
drop policy if exists audit_logs_insert_self on public.audit_logs;
create policy audit_logs_insert_self on public.audit_logs
for insert to authenticated
with check (user_id = (select auth.uid()));
-- Deliberately no update/delete policy for audit_logs.

-- Evidence manifests: owner and admins can read; operators/admins can create.
drop policy if exists evidence_select_owner_admin on public.evidence_exports;
create policy evidence_select_owner_admin on public.evidence_exports
for select to authenticated
using (requested_by = (select auth.uid()) or (select private.current_user_role()) = 'super_admin');
drop policy if exists evidence_insert_operators on public.evidence_exports;
create policy evidence_insert_operators on public.evidence_exports
for insert to authenticated
with check (
  requested_by = (select auth.uid())
  and (select private.current_user_role()) in ('super_admin', 'security_operator')
);

-- Settings: members can read, admins can update.
drop policy if exists settings_select_authenticated on public.system_settings;
create policy settings_select_authenticated on public.system_settings
for select to authenticated using (true);
drop policy if exists settings_update_admin on public.system_settings;
create policy settings_update_admin on public.system_settings
for update to authenticated
using ((select private.current_user_role()) = 'super_admin')
with check ((select private.current_user_role()) = 'super_admin');

-- Explicit Data API grants: RLS still decides which rows/actions are allowed.
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.cameras to authenticated;
grant select, update on public.alerts to authenticated;
grant select, insert on public.audit_logs to authenticated;
grant select, insert on public.evidence_exports to authenticated;
grant select, update on public.system_settings to authenticated;

-- Private storage bucket for future evidence uploads. No public read access.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cctv-evidence', 'cctv-evidence', false, 104857600, array['video/mp4','image/jpeg','image/png','application/pdf'])
on conflict (id) do update set public = false;

drop policy if exists cctv_evidence_read_admin_auditor on storage.objects;
create policy cctv_evidence_read_admin_auditor on storage.objects
for select to authenticated
using (bucket_id = 'cctv-evidence' and (select private.current_user_role()) in ('super_admin', 'auditor'));
drop policy if exists cctv_evidence_upload_operators on storage.objects;
create policy cctv_evidence_upload_operators on storage.objects
for insert to authenticated
with check (bucket_id = 'cctv-evidence' and (select private.current_user_role()) in ('super_admin', 'security_operator'));
drop policy if exists cctv_evidence_update_admin on storage.objects;
create policy cctv_evidence_update_admin on storage.objects
for update to authenticated
using (bucket_id = 'cctv-evidence' and (select private.current_user_role()) = 'super_admin')
with check (bucket_id = 'cctv-evidence' and (select private.current_user_role()) = 'super_admin');
drop policy if exists cctv_evidence_delete_admin on storage.objects;
create policy cctv_evidence_delete_admin on storage.objects
for delete to authenticated
using (bucket_id = 'cctv-evidence' and (select private.current_user_role()) = 'super_admin');

-- IMPORTANT: Promote only a verified, trusted Auth user to Super Admin by running:
-- update public.profiles set role = 'super_admin' where email = 'YOUR_VERIFIED_ADMIN_EMAIL';

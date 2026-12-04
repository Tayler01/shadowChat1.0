import { readFileSync } from 'node:fs'
const read = path => readFileSync(new URL('../../'+path,import.meta.url),'utf8').replaceAll('\r\n','\n')
const original = read('supabase/migrations/20260713003323_shadow_pin_creator_studio_backend.sql')
const hardening = read('supabase/migrations/20260713042749_shadow_pin_creator_studio_hardening.sql')
const account = read('supabase/migrations/20261023001140_active_member_access_boundary.sql')
const extract = (source,start,end='\n$$;') => {
  const a=source.indexOf(start), b=source.indexOf(end,a)
  if(a<0 || b<0) throw new Error('Missing actual migration fixture section '+start)
  return source.slice(a,b+end.length)+'\n'
}
/** A deliberately minimal disposable schema, with actual historical table and
 * mutator/guard bodies. It does not connect to the shared local Supabase stack. */
export function creatorCleanupFixtureSchema() {
  return `create schema private; create schema auth; create schema storage;
  do $$ begin
    if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
    if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists(select from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
  end $$;
  grant usage on schema public,private,storage,auth to service_role;
  grant usage on schema public,storage,auth to authenticated,anon;
  create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create function auth.role() returns text language sql as $$ select current_setting('role',true) $$;
  create table public.users(id uuid primary key);
  create table public.shadow_pin_categories(id uuid primary key,deleted_at timestamptz);
  create table public.shadow_pin_images(id uuid primary key,creator_id uuid,deleted_at timestamptz,image_path text,thumbnail_path text,medium_path text,
    category_id uuid,media_type text,provider text,image_url text,thumbnail_url text,medium_url text,image_content_type text,
    video_size_bytes bigint,image_size_bytes bigint,image_width int,image_height int,duration_seconds int,source_url text,
    provider_asset_id text,provider_playback_id text,provider_payload jsonb,video_preview_url text,video_playback_url text,video_hls_url text,video_embed_url text);
  create table private.account_deletion_jobs(user_id uuid primary key,state text default 'requested');
  create table private.bunny_media_assets(source_type text,source_id uuid,owner_id uuid,asset_id uuid,library_id text default '123');
  create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner uuid,owner_id text,user_metadata jsonb);
  alter table storage.objects enable row level security;
  create policy old_owner_insert on storage.objects for insert to authenticated with check(bucket_id='shadow-pin-drafts' and split_part(name,'/',1)=auth.uid()::text);
  create policy old_owner_select on storage.objects for select to authenticated using(owner=auth.uid());
  create policy old_owner_update on storage.objects for update to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
  grant select,insert,update on storage.objects to authenticated;
  `+extract(original,'CREATE TABLE public.shadow_pin_creator_drafts (','\n);')+
    extract(original,'CREATE TABLE public.shadow_pin_draft_assets (','\n);')+`
  alter table public.shadow_pin_creator_drafts add column promotion_lease_token uuid,add column promotion_lease_expires_at timestamptz,add column promotion_asset_id uuid;
  grant all on all tables in schema public,private,storage to service_role;
  create function private.require_active_member_request() returns void language plpgsql as $$ begin
    if auth.uid() is null or exists(select 1 from private.account_deletion_jobs where user_id=auth.uid()) then raise exception 'Inactive member'; end if; end $$;
  create function public.is_app_operator(uuid) returns boolean language sql as $$ select false $$;
  `+['create_shadow_pin_creator_draft','update_shadow_pin_creator_draft','delete_shadow_pin_creator_draft'].map(name=>extract(original,'CREATE OR REPLACE FUNCTION public.'+name+'(')).join('')+
    ['claim_shadow_pin_image_promotion','release_shadow_pin_image_promotion','finalize_shadow_pin_creator_draft','finalize_shadow_pin_creator_bunny_draft'].map(name=>extract(hardening,'CREATE OR REPLACE FUNCTION public.'+name+'(')).join('')+
    extract(hardening,'CREATE OR REPLACE FUNCTION private.touch_shadow_pin_creator_draft()')+
    extract(account,'create function private.guard_account_deletion_write()')+`
  create trigger touch_shadow_pin_creator_draft before update on public.shadow_pin_creator_drafts for each row execute function private.touch_shadow_pin_creator_draft();
  create trigger account_deletion_write_guard before insert or update on storage.objects for each row execute function private.guard_account_deletion_write('');
  create trigger account_deletion_write_guard before insert or update on public.shadow_pin_draft_assets for each row execute function private.guard_account_deletion_write('creator_id');
  `
}

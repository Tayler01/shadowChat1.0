begin;

-- Realtime carries only an opaque revision key and visible subject IDs. Keep
-- media URLs, authors, heart owners and private feed membership off the wire.
create table public.shadow_pin_revisions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.shadow_pin_categories on delete cascade,
  image_id uuid references public.shadow_pin_images on delete cascade,
  comment_id uuid unique references public.shadow_pin_comments on delete cascade,
  -- Used only in the RLS expression. Neither authenticated SELECT grants nor
  -- the publication's column list include the identity of the reactor.
  subject_actor uuid,
  changed_at timestamptz not null default clock_timestamp()
);
create unique index shadow_pin_image_revision on public.shadow_pin_revisions(image_id) where comment_id is null;
create unique index shadow_pin_category_revision on public.shadow_pin_revisions(category_id) where image_id is null;
alter table public.shadow_pin_revisions enable row level security;
revoke all on public.shadow_pin_revisions from public, anon, authenticated;
grant select (id, category_id, image_id, comment_id, changed_at) on public.shadow_pin_revisions to authenticated;
create policy visible_shadow_pin_revisions on public.shadow_pin_revisions for select to authenticated using (
  (subject_actor is null or not private.users_have_block((select auth.uid()), subject_actor))
  and (comment_id is null or exists (select from public.shadow_pin_comments c where c.id = shadow_pin_revisions.comment_id))
  and (image_id is null or exists (select from public.shadow_pin_images i where i.id = shadow_pin_revisions.image_id and i.deleted_at is null and i.category_id is not distinct from shadow_pin_revisions.category_id))
  and (category_id is null or exists (select from public.shadow_pin_categories c where c.id = shadow_pin_revisions.category_id and c.deleted_at is null))
);

create function private.record_shadow_pin_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'shadow_pin_comment_reactions' then
    insert into public.shadow_pin_revisions(category_id, image_id, comment_id, subject_actor)
    select i.category_id, i.id, c.id, coalesce(new.user_id, old.user_id)
      from public.shadow_pin_comments c join public.shadow_pin_images i on i.id = c.image_id
      where c.id = coalesce(new.comment_id, old.comment_id)
    on conflict (comment_id) do update set category_id = excluded.category_id,
      subject_actor = excluded.subject_actor, changed_at = clock_timestamp();
  elsif tg_table_name = 'shadow_pin_comments' then
    -- Count changes can come from moderator/service deletions. Authorize the
    -- wake against the comment author, not the operator running the deletion.
    insert into public.shadow_pin_revisions(category_id, image_id, subject_actor)
    select i.category_id, i.id, coalesce(new.author_id, old.author_id)
      from public.shadow_pin_images i where i.id = coalesce(new.image_id, old.image_id)
    on conflict (image_id) where comment_id is null do update set category_id = excluded.category_id,
      subject_actor = excluded.subject_actor, changed_at = clock_timestamp();
  elsif tg_table_name = 'shadow_pin_images' then
    insert into public.shadow_pin_revisions(category_id, image_id, subject_actor) values (new.category_id, new.id, auth.uid())
    on conflict (image_id) where comment_id is null do update set category_id = excluded.category_id,
      subject_actor = excluded.subject_actor, changed_at = clock_timestamp();
  else
    insert into public.shadow_pin_revisions(category_id, subject_actor) values (new.id, auth.uid())
    on conflict (category_id) where image_id is null do update set subject_actor = excluded.subject_actor, changed_at = clock_timestamp();
  end if;
  return null;
end;
$$;
revoke all on function private.record_shadow_pin_revision() from public, anon, authenticated;
-- Mirror the user-visible content edits and heart RPC. A derived comment_count
-- write is signalled once by the author's comment trigger above.
create trigger record_shadow_pin_revision after insert or update of
  category_id, title, description, image_url, thumbnail_url, medium_url, processing_status, deleted_at,
  media_type, source_url, video_preview_url, video_playback_url, video_hls_url, video_embed_url,
  duration_seconds, heart_count
on public.shadow_pin_images
for each row execute function private.record_shadow_pin_revision();
-- Exclude derived latest_image_created_at: it may change for a hidden pin.
-- Visible image revisions already wake category browse counts and recency.
create trigger record_shadow_pin_revision after insert or update of
  title, description, image_url, thumbnail_url, medium_url, processing_status, heart_count, deleted_at
on public.shadow_pin_categories
for each row execute function private.record_shadow_pin_revision();
create trigger record_shadow_pin_revision after insert or delete on public.shadow_pin_comments
for each row execute function private.record_shadow_pin_revision();
create trigger record_shadow_pin_revision after insert or delete on public.shadow_pin_comment_reactions
for each row execute function private.record_shadow_pin_revision();
alter publication supabase_realtime add table public.shadow_pin_revisions (id, category_id, image_id, comment_id, changed_at);
commit;

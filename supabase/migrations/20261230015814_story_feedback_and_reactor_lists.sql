-- Only released Will & Kirk chapters accept feedback. Ratings are private
-- votes: the only named action exposed to other members is a heart.
begin;

create table private.will_kirk_feedback (
  story_id uuid not null references public.shado_tv_videos(id) on delete cascade,
  member_id uuid not null references public.users(id) on delete cascade,
  rating smallint check (rating between 0 and 5),
  hearted boolean not null default false,
  primary key (story_id, member_id)
);
create index will_kirk_feedback_member_idx on private.will_kirk_feedback(member_id);
alter table private.will_kirk_feedback enable row level security;
revoke all on private.will_kirk_feedback from public, anon, authenticated, service_role;

create function private.playable_stories(story_ids uuid[])
returns setof uuid language sql stable security invoker set search_path = ''
as $$
  select v.id
  from public.shado_tv_videos v
  join public.shado_tv_channels c on c.id = v.channel_id
  where v.id = any(story_ids)
    and c.slug = 'will-kirk' and c.visibility_status = 'published' and c.deleted_at is null
    and v.visibility_status = 'published' and v.deleted_at is null
    and v.release_status = 'released' and v.upload_status = 'ready'
    and nullif(btrim(v.embed_url), '') is not null and v.released_at <= now()
$$;
revoke all on function private.playable_stories(uuid[]) from public, anon, authenticated, service_role;

create function private.get_story_feedback_impl(story_ids uuid[], expected_listener uuid)
returns table (story_id uuid, rating_average numeric, rating_count integer,
               my_rating smallint, heart_count integer, hearted boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or viewer is distinct from expected_listener or not private.is_active_member() then
    raise insufficient_privilege;
  end if;
  if cardinality(story_ids) > 100 then raise exception 'Too many chapters'; end if;
  return query
    select s.id, round(avg(f.rating), 1), count(f.rating)::integer,
           max(f.rating) filter (where f.member_id = viewer),
           count(*) filter (where f.hearted)::integer,
           coalesce(bool_or(f.hearted) filter (where f.member_id = viewer), false)
    from private.playable_stories(story_ids) s(id)
    left join private.will_kirk_feedback f on f.story_id = s.id
      and not private.users_have_block(viewer, f.member_id)
    group by s.id;
end;
$$;

-- Only update the requested field. A simultaneous heart must never overwrite a
-- rating from another device. A repeated write is safe to retry after a timeout.
create function private.set_story_feedback_impl(chapter uuid, field text, value numeric, expected_listener uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or viewer is distinct from expected_listener or not private.is_active_member()
    or not exists (select from private.playable_stories(array[chapter])) then
    raise insufficient_privilege;
  end if;
  if field = 'rating' and (value is null or (value between 0 and 5 and value = trunc(value))) then
    insert into private.will_kirk_feedback (story_id, member_id, rating)
      values (chapter, viewer, value::smallint)
    on conflict (story_id, member_id) do update set rating = excluded.rating;
  elsif field = 'heart' and value in (0, 1) then
    insert into private.will_kirk_feedback (story_id, member_id, hearted)
      values (chapter, viewer, value = 1)
    on conflict (story_id, member_id) do update set hearted = excluded.hearted;
  else
    raise invalid_parameter_value using message = 'Invalid story feedback';
  end if;
  delete from private.will_kirk_feedback f
    where f.story_id = chapter and f.member_id = viewer and f.rating is null and not f.hearted;
  return (select jsonb_agg(summary) from private.get_story_feedback_impl(array[chapter], viewer) summary);
end;
$$;

create function public.get_story_feedback(story_ids uuid[], expected_listener uuid)
returns table (story_id uuid, rating_average numeric, rating_count integer,
               my_rating smallint, heart_count integer, hearted boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_story_feedback_impl(story_ids, expected_listener) $$;

create function public.set_story_feedback(story_id uuid, field text, value numeric, expected_listener uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.set_story_feedback_impl(story_id, field, value, expected_listener) $$;

-- These two sources have no direct browser grants. Use the same room,
-- deletion and block checks as list_my_shado_live_message_reactions.
create function private.protected_reaction_rows(kind text, target_id uuid, expected_viewer uuid)
returns table (member_id uuid, symbol text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or viewer is distinct from expected_viewer or not private.is_active_member() then raise insufficient_privilege; end if;
  if kind = 'live' then
    return query
      select r.user_id, r.emoji
      from public.live_room_messages m
      join public.live_room_message_reactions r on m.id = r.message_id and m.room_id = r.room_id
      where m.id = target_id and m.deleted_at is null
        and shado_live_private.can_access_shado_live_room(viewer, m.room_id)
        and not private.users_have_block(viewer, m.sender_user_id)
        and not private.users_have_block(viewer, r.user_id);
  elsif kind = 'story' then
    return query
      select f.member_id, '❤️'::text
      from private.will_kirk_feedback f
      where f.story_id = target_id and f.hearted
        and exists (select from private.playable_stories(array[target_id]))
        and not private.users_have_block(viewer, f.member_id);
  end if;
end;
$$;

-- The invoker must be able to see BOTH the original object and the public
-- profile. Always join through the object, even with a known reaction ID.
create function public.list_reaction_people(kind text, target_id uuid, expected_viewer uuid, after_member uuid default null)
returns table (person_id uuid, display_name text, username text, avatar_url text, emojis text[])
language sql stable security invoker set search_path = ''
as $$
  with reactions(member_id, symbol) as (
    select r.user_id, r.emoji from public.message_reactions r
    join public.messages m on m.id = r.message_id
    where kind = 'general' and m.id = target_id
    union all
    select r.user_id, r.emoji from public.message_reactions r
    join public.dm_messages m on m.id = r.dm_message_id
    join public.dm_conversations c on c.id = m.conversation_id
    where kind = 'dm' and m.id = target_id and auth.uid() = any(c.participants)
      and r.user_id = any(c.participants)
      and not exists (select from unnest(c.participants) p(id)
                      where private.users_have_block(auth.uid(), p.id))
    union all
    select r.user_id, '❤️' from public.shadow_pin_image_hearts r
    join public.shadow_pin_images i on i.id = r.image_id
    where kind = 'pin' and i.id = target_id
    union all
    select r.user_id, '❤️' from public.shadow_pin_category_hearts r
    join public.shadow_pin_categories c on c.id = r.category_id
    where kind = 'category' and c.id = target_id
    union all
    select r.user_id, r.emoji from public.shadow_pin_comment_reactions r
    join public.shadow_pin_comments c on c.id = r.comment_id
    where kind = 'comment' and c.id = target_id
    union all
    select r.actor_id, '🔥' from public.message_hypes r
    join public.messages m on m.id = r.message_id
    where kind = 'hype' and m.id = target_id
    union all
    select r.member_id, r.symbol from private.protected_reaction_rows(kind, target_id, expected_viewer) r
    where kind in ('live', 'story')
  )
  select u.id, u.display_name::text, u.username::text,
         coalesce(nullif(u.avatar_thumbnail_url, ''), u.avatar_url)::text,
         array_agg(distinct case when r.symbol = '❤' then '❤️' else r.symbol end)
  from reactions r join public.users u on r.member_id = u.id
  where (select auth.uid()) = expected_viewer and (select private.is_active_member()) and (after_member is null or r.member_id > after_member)
  group by u.id, u.display_name, u.username, u.avatar_thumbnail_url, u.avatar_url
  order by u.id limit 51
$$;

revoke all on function private.get_story_feedback_impl(uuid[],uuid),
  private.set_story_feedback_impl(uuid,text,numeric,uuid), private.protected_reaction_rows(text,uuid,uuid),
  public.get_story_feedback(uuid[],uuid), public.set_story_feedback(uuid,text,numeric,uuid),
  public.list_reaction_people(text,uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function private.get_story_feedback_impl(uuid[],uuid),
  private.set_story_feedback_impl(uuid,text,numeric,uuid), private.protected_reaction_rows(text,uuid,uuid),
  public.get_story_feedback(uuid[],uuid), public.set_story_feedback(uuid,text,numeric,uuid),
  public.list_reaction_people(text,uuid,uuid,uuid) to authenticated;
commit;

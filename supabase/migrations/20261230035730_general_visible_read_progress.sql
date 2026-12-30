-- Opening the newest page can leave unread messages behind it. Remember
-- visible rows past a gap and compact them into the canonical cursor only
-- once that gap closes. Legacy clients and direct-message receipts coexist.
begin;

create table private.general_chat_message_views (
  user_id uuid not null references public.users(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  primary key (user_id, message_id)
);
create index general_chat_message_views_source_idx on private.general_chat_message_views (message_id);
alter table private.general_chat_message_views enable row level security;
revoke all on table private.general_chat_message_views from public, anon, authenticated, service_role;
grant select, insert, delete on table private.general_chat_message_views to authenticated;

create policy "Read own General views" on private.general_chat_message_views
  for select to authenticated using (user_id = (select auth.uid()) and (select private.is_active_member()));
create policy "Record visible General messages" on private.general_chat_message_views
  for insert to authenticated with check (
    user_id = (select auth.uid()) and (select private.is_active_member())
    and exists (select from public.messages m where m.id = message_id)
  );
create policy "Compact own General views" on private.general_chat_message_views
  for delete to authenticated using (user_id = (select auth.uid()) and (select private.is_active_member()));

-- Older installations can set a high-water mark without rendering the
-- skipped page. Preserve their existing behavior until an exact receipt
-- within the requested range establishes a gap. This runs after canonical
-- timestamp validation, including for direct owner writes and upserts.
create function private.protect_general_read_gap()
returns trigger language plpgsql security invoker set search_path = '' as $guard$
declare
  prior_at timestamptz;
  prior_id uuid;
begin
  if new.user_id is distinct from auth.uid() then return new; end if;
  -- A direct UPDATE may already hold a row lock. Never wait on a second
  -- device compacting this same reader's receipts in the reverse order.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('general-views:' || new.user_id::text, 0)) then
    return null;
  end if;
  if not exists (select from private.general_chat_message_views v where v.user_id = new.user_id) then
    return new;
  end if;
  select c.last_read_at, c.last_read_message_id into prior_at, prior_id
    from public.user_read_cursors c
    where c.user_id = new.user_id and c.surface = 'general_chat' and c.scope_id = 'main';
  prior_at := coalesce(prior_at, (select u.created_at from public.users u where u.id = new.user_id), '-infinity'::timestamptz);
  prior_id := coalesce(prior_id, '00000000-0000-0000-0000-000000000000'::uuid);
  if exists (
    select from private.general_chat_message_views v join public.messages m on m.id = v.message_id
    where v.user_id = new.user_id and (m.created_at, m.id) > (prior_at, prior_id)
      and (m.created_at, m.id) <= (new.last_read_at, new.last_read_message_id)
  ) and exists (
    select from public.messages m
    where m.user_id <> new.user_id and (m.created_at, m.id) > (prior_at, prior_id)
      and (m.created_at, m.id) < (new.last_read_at, new.last_read_message_id)
      and not exists (select from private.general_chat_message_views v
        where v.user_id = new.user_id and v.message_id = m.id)
  ) then return null;
  end if;
  return new;
end
$guard$;
revoke all on function private.protect_general_read_gap() from public, anon, authenticated, service_role;
create trigger verify_general_read_gap before insert or update on public.user_read_cursors
  for each row when (new.surface = 'general_chat' and new.scope_id = 'main')
  execute function private.protect_general_read_gap();

-- Keep the installed signatures, grants, invoker permissions and all
-- unrelated Catch Up sections. Fail closed if either reviewed body changed.
do $progress$
declare
  receipt_rpc constant regprocedure := 'public.acknowledge_my_viewed_chat_events(uuid,uuid,uuid[],jsonb)'::regprocedure;
  summary_rpc constant regprocedure := 'public.get_my_catch_up_v1(integer,integer)'::regprocedure;
  body text;
  definition text;
begin
  select replace(prosrc, E'\r\n', E'\n'), pg_get_functiondef(oid) into strict body, definition
    from pg_proc where oid = receipt_rpc and not prosecdef;
  if encode(sha256(convert_to(body,'UTF8')), 'hex') <>
     'c2759426d7fd044fdbccb76b8db1e5139bbc0bc0116c6ffb45f6ed28bb5f16d7' then
    raise exception 'Unexpected viewed notification receipt function';
  end if;
  execute replace(definition, '  return receipt;', $block$
  if target_conversation_id is null then
    declare
      prior_at timestamptz;
      prior_id uuid;
      saved_cursor jsonb;
      seen_count integer;
      first_gap record;
      anchor record;
    begin
      -- Serialize only this reader's General receipts (including the
      -- missing-cursor case). The normal cursor RPC still fences older apps.
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('general-views:' || reader_id::text, 0));
      select c.last_read_at, c.last_read_message_id, to_jsonb(c)
        into prior_at, prior_id, saved_cursor
        from public.user_read_cursors c
        where c.user_id = reader_id and c.surface = 'general_chat' and c.scope_id = 'main';
      prior_at := coalesce(prior_at, (select u.created_at from public.users u where u.id = reader_id), '-infinity'::timestamptz);
      prior_id := coalesce(prior_id, '00000000-0000-0000-0000-000000000000'::uuid);

      insert into private.general_chat_message_views (user_id, message_id)
        select reader_id, m.id from public.messages m
        where m.id = any(viewed_message_ids) and (m.created_at, m.id) > (prior_at, prior_id)
        on conflict do nothing;
      get diagnostics seen_count = row_count;

      -- A reader never needs to scroll over their own outgoing messages
      -- to advance. RLS determines availability, including personal blocks.
      select m.created_at, m.id into first_gap from public.messages m
        where (m.created_at, m.id) > (prior_at, prior_id) and m.user_id <> reader_id
          and not exists (select from private.general_chat_message_views v
            where v.user_id = reader_id and v.message_id = m.id)
        order by m.created_at, m.id limit 1;
      select m.created_at, m.id into anchor
        from private.general_chat_message_views v join public.messages m on m.id = v.message_id
        where v.user_id = reader_id and (m.created_at, m.id) > (prior_at, prior_id)
          and m.pinned = false and m.message_type <> 'hype'
          and (first_gap.id is null or (m.created_at, m.id) < (first_gap.created_at, first_gap.id))
        order by m.created_at desc, m.id desc limit 1;
      if anchor.id is not null then
        select to_jsonb(c) into saved_cursor from
          public.set_user_read_cursor('general_chat', 'main', anchor.id, anchor.created_at) c;
      end if;

      -- Mirror covered replies for legacy readers in the same transaction.
      -- A realtime cursor can arrive before the client sees this response,
      -- and a sparse reply may have left the client's loaded page by now.
      if saved_cursor is not null then
        insert into public.user_read_cursors as legacy
          (user_id, surface, scope_id, last_read_message_id, last_read_at)
          select distinct on (mapping.thread_id) reader_id, 'general_chat_thread',
            mapping.thread_id::text, m.id, m.created_at
          from private.general_chat_message_views v
          join public.messages m on m.id = v.message_id
          join public.general_chat_thread_replies mapping on mapping.message_id = m.id
          where v.user_id = reader_id and m.user_id <> reader_id
            and (m.created_at, m.id) <= (
              (saved_cursor->>'last_read_at')::timestamptz,
              coalesce((saved_cursor->>'last_read_message_id')::uuid, prior_id))
          order by mapping.thread_id, m.created_at desc, m.id desc
          on conflict on constraint user_read_cursors_pkey do update
            set last_read_message_id = excluded.last_read_message_id,
                last_read_at = excluded.last_read_at, updated_at = now()
            where (excluded.last_read_at, excluded.last_read_message_id) >
              (legacy.last_read_at, coalesce(legacy.last_read_message_id, '00000000-0000-0000-0000-000000000000'::uuid));

        delete from private.general_chat_message_views v using public.messages m
          where v.user_id = reader_id and m.id = v.message_id
            and (m.created_at, m.id) <= (
              (saved_cursor->>'last_read_at')::timestamptz,
              coalesce((saved_cursor->>'last_read_message_id')::uuid, prior_id)
            );
      end if;
      receipt := receipt || jsonb_build_object('general_seen_count', seen_count, 'general_cursor', saved_cursor);
    end;
  end if;
  return receipt;$block$);

  select replace(prosrc, E'\r\n', E'\n'), pg_get_functiondef(oid) into strict body, definition
    from pg_proc where oid = summary_rpc and not prosecdef;
  if encode(sha256(convert_to(body,'UTF8')), 'hex') <>
     '7d94fff461f285dec1894c5b318d25ed72c9c1020452e592ac8a4c9757d78834' then
    raise exception 'Unexpected Catch Up summary function';
  end if;
  definition := replace(definition, 'WHERE messages.user_id <> caller_id', $filter$WHERE messages.user_id <> caller_id
      AND (boundary.last_read_at IS NOT NULL OR messages.created_at >=
        coalesce((SELECT u.created_at FROM public.users u WHERE u.id = caller_id), '-infinity'::timestamptz))
      AND NOT EXISTS (SELECT FROM private.general_chat_message_views v
        WHERE v.user_id = caller_id AND v.message_id = messages.id)$filter$);
  definition := replace(definition, 'WHERE older_message.user_id <> caller_id', $filter$WHERE older_message.user_id <> caller_id
          AND (boundary.last_read_at IS NOT NULL OR older_message.created_at >=
            coalesce((SELECT u.created_at FROM public.users u WHERE u.id = caller_id), '-infinity'::timestamptz))
          AND NOT EXISTS (SELECT FROM private.general_chat_message_views v
            WHERE v.user_id = caller_id AND v.message_id = older_message.id)$filter$);
  execute definition;
end
$progress$;
commit;

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const migration = async name => readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8')
const id = n => '3c895280-16cd-4313-9168-' + String(n).padStart(12, '0')
const reader = id(1), peer = id(2), other = id(3), dm = id(4)
const root = id(5), reply = id(6), hidden = id(7), older = id(8), incoming = id(9), ownDM = id(10)
const asSql = values => values.map(value => `'${value}'::uuid`).join(',')

test('visible Catch Up receipts use the caller’s RLS and never sweep an old or newer reaction', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role service_role;
    create role authenticated;
    create schema auth;
    create schema private;
    grant usage on schema auth, private to authenticated;
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('qa.viewer', true), '')::uuid$$;
    create function private.is_active_member() returns boolean language sql stable
      as $$select coalesce(current_setting('qa.inactive', true),'no') <> 'yes'$$;
    create function private.users_have_block(uuid, uuid) returns boolean language sql stable
      as $$select $2 = nullif(current_setting('qa.blocked', true), '')::uuid$$;
    create table public.messages (id uuid primary key, created_at timestamptz, hype_count integer default 0);
    create table public.hype_events (id uuid primary key, message_id uuid, event_type text);
    create table public.message_hypes (event_id uuid, message_id uuid);
    alter table public.message_hypes enable row level security;
    create policy allowed on public.message_hypes for select to authenticated using (event_id <> '${id(61)}');
    grant select on public.hype_events, public.message_hypes to authenticated;
    create table public.general_chat_thread_replies (message_id uuid, thread_id uuid);
    create table public.dm_conversations (id uuid primary key, participants uuid[]);
    create table public.dm_messages (id uuid primary key, conversation_id uuid, read_by uuid[]);
    create table public.message_reactions
      (id uuid primary key, user_id uuid, emoji text, message_id uuid, dm_message_id uuid, created_at timestamptz);
    create table public.notification_events (
      id uuid primary key, user_id uuid, type text, entity_id uuid, message_id uuid,
      dm_message_id uuid, conversation_id uuid, read_at timestamptz, resolved_at timestamptz
    );
    create table public.activity_events (like public.notification_events including all);
    alter table public.messages enable row level security;
    create policy allowed on public.messages for select to authenticated using (id <> '${hidden}');
    grant select on public.messages, public.dm_messages, public.dm_conversations, public.message_reactions to authenticated;
    insert into public.messages values
      ('${root}',now() - interval '1 day'), ('${reply}',now()), ('${older}',now() - interval '2 days'), ('${hidden}',now());
    update public.messages set hype_count=2 where id='${root}';
    update public.messages set hype_count=1 where id='${older}';
    insert into public.hype_events values
      ('${id(58)}','${root}','message'), ('${id(59)}',null,'bell'), ('${id(60)}','${older}','message'),
      ('${id(61)}','${root}','message'), ('${id(62)}','${root}','message');
    insert into public.message_hypes values ('${id(58)}','${root}'), ('${id(60)}','${older}'), ('${id(61)}','${root}');
    insert into public.general_chat_thread_replies values ('${reply}','${root}');
    insert into public.dm_conversations values ('${dm}',array[${asSql([reader, peer])}]);
    insert into public.dm_messages values ('${incoming}','${dm}',array['${reader}'::uuid]), ('${ownDM}','${dm}','{}');
    insert into public.message_reactions values
      ('${id(11)}','${peer}','🔥','${root}',null,'2026-12-01'),
      ('${id(12)}','${other}','🔥','${root}',null,'2026-12-01'),
      ('${id(13)}','${peer}','👍','${root}',null,'2026-12-28'),
      ('${id(14)}','${peer}','🔥',null,'${ownDM}','2026-12-01'),
      ('${id(15)}','${peer}','🔥','${older}',null,'2026-12-01');
    insert into public.notification_events values
      ('${id(101)}','${reader}','group_message','${root}','${root}',null,null),
      ('${id(102)}','${reader}','mention','${root}','${root}',null,null),
      ('${id(103)}','${reader}','reply','${reply}','${reply}',null,null),
      ('${id(104)}','${reader}','dm_message','${incoming}',null,'${incoming}','${dm}'),
      ('${id(105)}','${reader}','mention','${hidden}','${hidden}',null,null),
      ('${id(106)}','${other}','mention','${root}','${root}',null,null),
      ('${id(107)}','${reader}','hype_event','${id(58)}','${root}',null,null),
      ('${id(108)}','${reader}','group_message','${older}','${older}',null,null),
      ('${id(110)}','${reader}','hype_event','${id(59)}',null,null,null),
      ('${id(111)}','${reader}','hype_event','${id(60)}','${older}',null,null),
      ('${id(112)}','${reader}','hype_event','${id(61)}','${root}',null,null),
      ('${id(113)}','${reader}','hype_event','${id(62)}','${root}',null,null);
    insert into public.notification_events values
      ('${id(109)}','${reader}','group_message','${root}','${root}',null,null,null,now());
    insert into public.notification_events
      (id, user_id, type, entity_id, message_id, dm_message_id, conversation_id)
      select r.id, '${reader}', 'reaction', r.id, r.message_id, r.dm_message_id,
        case when dm_message_id is null then null else '${dm}'::uuid end
      from public.message_reactions r;
    insert into public.activity_events select * from public.notification_events where type <> 'group_message';
  `)
  for (const table of ['activity_events', 'notification_events']) {
    await db.exec(`
      alter table public.${table} enable row level security;
      grant select, update(read_at) on public.${table} to authenticated;
      create policy owner on public.${table} to authenticated
        using (auth.uid() = user_id) with check (auth.uid() = user_id);
    `)
  }
  // Reproduce the old mismatch using the actual through-cursor migration.
  const original = await migration('20260715214707_presence_notifications_unified_badges.sql')
  await db.exec(original.slice(original.indexOf('create or replace function public.mark_general_notification_events_read_through('),
    original.indexOf('create or replace function public.get_app_badge_state(')))
  await db.exec(`set qa.viewer='${reader}'; set role authenticated;
    begin; select public.mark_general_notification_events_read_through('${root}', null);`)
  const read = async (table, event) => (await db.query(
    `select read_at is not null as read from public.${table} where id=$1`, [event],
  )).rows[0].read
  assert.equal(await read('notification_events', id(102)), true)
  assert.equal(await read('activity_events', id(102)), false)
  assert.equal(await read('notification_events', id(15)), true, 'legacy read-through consumed an unseen older reaction')
  await db.exec('rollback; reset role;')
  await db.exec(await migration('20261230020648_viewed_catch_up_receipts.sql'))
  const receipt = async (messages, reactions = [], room = null, user = reader) => {
    const result = await db.query(
      'select public.acknowledge_my_viewed_chat_events($1,$2,$3,$4) as ack',
      [user, room, messages, JSON.stringify(reactions)],
    )
    const { notification_ids, activity_count, reaction_candidates } = result.rows[0].ack
    return { events: notification_ids.sort(), activity: activity_count,
      ...(reaction_candidates.length ? { candidates: reaction_candidates } : {}) }
  }
  const chip = (source_id, reaction_id, emoji = '🔥') => ({ source_id, actor_id: peer, emoji, reaction_id })
  const none = { events: [], activity: 0 }
  await db.exec('set role anon')
  await assert.rejects(receipt([root]), /permission denied/)
  await db.exec(`reset role; set qa.viewer='${reader}'; set role authenticated`)
  await assert.rejects(receipt([root], [], null, other), /Active reader/)
  await db.exec("set qa.inactive='yes'")
  await assert.rejects(receipt([root]), /Active reader/)
  await db.exec("set qa.inactive='no'")
  await assert.rejects(receipt([]), /Invalid viewed source/)
  await assert.rejects(receipt(Array(49).fill(root)), /Invalid viewed source/)
  await assert.rejects(receipt([root], Array(129).fill(chip(root))), /Too many viewed reactions/)
  assert.deepEqual(await receipt([root, hidden, incoming], [chip(older), chip(ownDM)]),
    { events: [id(101), id(102)], activity: 1 })
  const aggregate = await receipt([root], [{ ...chip(root), observed_at: '2099-12-02T11:00Z' }])
  assert.deepEqual(aggregate, { ...none, candidates: [chip(root, id(11))] },
    'an untrusted fast device clock cannot turn a chip lookup into an acknowledgement')
  assert.deepEqual(await receipt([root, reply], [{ ...aggregate.candidates[0], observed_at: '1900-01-01' },
    chip(root, id(11), '👍'), chip(root, id(12))]),
    { events: [id(11), id(103)], activity: 2 })
  assert.deepEqual(await receipt([root, reply], [chip(root, id(11))]), none, 'idempotent retries')
  assert.deepEqual(await receipt([root, reply], [chip(root)]), none, 'completed lookups do not repeat')
  const seal = { source_id: root, kind: 'hype', hype_count: 2 }
  assert.deepEqual(await receipt([root], [{ ...seal, hype_count: 1 }]), none, 'stale count cannot consume a later Hype')
  assert.deepEqual(await receipt([reply], [seal]), none, 'a quote does not expose its source message')
  assert.equal(await read('activity_events', id(107)), false)
  assert.equal(await read('notification_events', id(107)), false)
  assert.deepEqual(await receipt([root], [seal]), { events: [id(107)], activity: 1 }, 'message seal after wave')
  assert.deepEqual(await receipt([root], [seal]), none, 'idempotent Hype')
  assert.deepEqual(await receipt([incoming, ownDM], [chip(ownDM)], id(456)), none, 'other DM')
  await db.exec(`set qa.blocked='${peer}'`)
  assert.deepEqual(await receipt([incoming, ownDM], [chip(ownDM)], dm), none, 'blocked DM')
  await db.exec("set qa.blocked=''")
  const reaction = await receipt([ownDM], [chip(ownDM)], dm)
  assert.deepEqual(reaction, { ...none, candidates: [chip(ownDM, id(14))] })
  assert.deepEqual(await receipt([incoming, ownDM], reaction.candidates, dm),
    { events: [id(14), id(104)], activity: 2 })
  const beforeReadd = await receipt([older], [chip(older)])
  assert.deepEqual(beforeReadd.candidates, [chip(older, id(15))])
  await db.exec(`reset role;
    update public.message_reactions set id='${id(16)}' where id='${id(15)}';
    insert into public.notification_events values ('${id(16)}','${reader}','reaction','${id(16)}','${older}',null,null);
    insert into public.activity_events select * from public.notification_events where id='${id(16)}';
    set role authenticated`)
  assert.deepEqual(await receipt([older], beforeReadd.candidates), none, 'a re-add has a separate canonical ID')
  await db.exec('reset role')
  for (const n of [12,13,15,16,105,106,109,110,111,112,113]) {
    assert.equal(await read('notification_events', id(n)), false, 'preserved unrelated event ' + n)
    if (n !== 109) assert.equal(await read('activity_events', id(n)), false, 'preserved unrelated activity ' + n)
  }
})

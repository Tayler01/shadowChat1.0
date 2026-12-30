import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const readSql = name => readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8')
const base = await readFile(new URL('./fixtures/native-notification-production-base.sql', import.meta.url), 'utf8')
const table = name => base.match(new RegExp(`CREATE TABLE public\\.${name} \\([\\s\\S]*?\\n\\);`))[0]
const fn = async (migration, name) => {
  const sql = await readSql(migration)
  const match = sql.match(new RegExp(`create (?:or replace )?function ${name.replace('.', '\\.')}\\([\\s\\S]*?\\n\\$\\$;`, 'i'))
  assert.ok(match, name)
  return match[0]
}
const uuid = n => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`
const [member, author, outsider, chat, dm, room, groupNotice, dmNotice, device, key] =
  Array.from({ length: 10 }, (_, i) => uuid(i + 1))
const proof = 'a'.repeat(64)

test('notification action permissions and posting behavior in PostgreSQL', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const row = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const admin = () => db.exec('reset role')
  const signed = async (id = member) => {
    await admin()
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
    await db.exec('set role authenticated')
  }
  const mark = async (event = groupNotice, secret = proof, installKey = key) => {
    await db.exec('set role anon')
    return (await row('select public.mark_notification_read_by_credential_v2($1,$2,$3) as ok', [installKey, secret, event])).ok
  }
  const reply = async (event, text) =>
    (await row('select public.reply_to_my_notification($1,$2) as id', [event, text])).id
  const badges = async () => (await row('select public.get_app_badge_state($1) as state', [member])).state
  const check = async (name, run) => t.test(name, async () => {
    await admin()
    await db.exec('begin')
    try { await run() } finally { await db.exec('rollback') }
  })
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private; create schema extensions;
    grant usage on schema public,auth to anon,authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as $$select 'authenticated'::text$$;
    create function extensions.digest(value text, algorithm text) returns bytea language sql as $$
      select sha256(convert_to(value,'UTF8')) $$;
    create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz);
    create table public.users(id uuid primary key, active boolean default true);
    create table public.streamlined_membership_acknowledgements(user_id uuid,policy_version text,adult_declared bool,
      terms_accepted bool,privacy_acknowledged bool,accepted_at timestamptz default now());
    create table public.user_blocks(blocker_id uuid,blocked_id uuid);
    create table public.dm_conversations(id uuid primary key,participants uuid[] not null);
    create table public.messages(id uuid primary key default gen_random_uuid(),user_id uuid not null, content text,created_at timestamptz default now(),
      message_type text, reply_to uuid references public.messages);
    create table public.dm_messages(id uuid primary key default gen_random_uuid(),sender_id uuid not null,content text,
      message_type text,reply_to uuid references public.dm_messages,conversation_id uuid references public.dm_conversations,read_by uuid[],read_at timestamptz);
    create table public.activity_events(user_id uuid,type text,entity_id uuid,read_at timestamptz,dm_message_id uuid);
    create table public.general_chat_thread_replies(message_id uuid);
    create table public.user_read_cursors(user_id uuid,surface text,scope_id text,last_read_at timestamptz not null,
      last_read_message_id uuid,updated_at timestamptz default now(),primary key(user_id,surface,scope_id));
    create table public.notification_conversation_mutes(user_id uuid,conversation_id uuid,muted_until timestamptz);
    create table public.group_bans(user_id uuid);
    create table private.notification_installation_credentials(installation_id uuid,user_id uuid,credential_hash text,revoked_at timestamptz);
    create table private.notification_native_tokens(installation_id uuid,user_id uuid,environment text,provider text,enabled bool,disabled_at timestamptz);
    create table public.notification_v2_runtime_config(singleton bool,rich_presentation_enabled bool);
    create function public.is_active_member_for_service(uid uuid) returns bool language sql stable as $$
      select exists(select 1 from public.users where id=uid and active) $$;
    ${['notification_events','notification_preferences','notification_envelopes_v2','notification_installations','notification_delivery_targets_v2'].map(table).join('\n')}
    alter table public.notification_installations add primary key (id);
    alter table public.notification_installations add column community_scope_version smallint, add column rich_notification_version smallint;
    alter table public.notification_events add foreign key (message_id) references public.messages on delete cascade,
      add foreign key (dm_message_id) references public.dm_messages on delete cascade;
    ${await fn('20260710042701_personal_blocking_privacy_contract','private.users_have_block')}
    ${await fn('20260720152414_native_notification_enrollment_ticket','private.resolve_notification_installation_credential_v2')}
    ${await fn('20260717193835_notification_reliability_rebuild','public.mark_my_notification_event_read')}
    ${await fn('20260717193835_notification_reliability_rebuild','private.sync_dm_notification_reads')}
    create trigger sync_dm_notification_reads after update of read_by on public.dm_messages
      for each row when (old.read_by is distinct from new.read_by) execute function private.sync_dm_notification_reads();
    ${await fn('20260805112141_harden_web_notification_recovery','public.get_app_badge_state')}
    ${await fn('20261102020000_streamlined_final_policy_acknowledgement','public.get_streamlined_membership_acknowledgement')}
    ${await readSql('20260508213838_add_client_message_id_idempotency')}
    grant select on public.users, public.group_bans, public.dm_conversations, public.notification_events,
      public.notification_preferences,public.messages,public.dm_messages,public.streamlined_membership_acknowledgements,
      public.notification_conversation_mutes to authenticated;
    grant update(read_at) on public.notification_events to authenticated;
    grant update on public.notification_preferences to authenticated;
    grant insert on public.messages,public.dm_messages to authenticated;
    alter table public.notification_events enable row level security;
    create policy own_event on public.notification_events to authenticated using (user_id=auth.uid());
    alter table public.notification_preferences enable row level security;
    create policy own_pref on public.notification_preferences to authenticated using (user_id=auth.uid());
    alter table public.messages enable row level security;
    create policy visible_group on public.messages for select to authenticated using (not private.users_have_block(auth.uid(),user_id));
    create policy send_group on public.messages for insert to authenticated with check (user_id=auth.uid()
      and not exists(select 1 from public.group_bans where user_id=auth.uid()) and public.is_active_member_for_service(auth.uid()));
    alter table public.dm_messages enable row level security;
    create policy visible_dm on public.dm_messages for select to authenticated using (not private.users_have_block(auth.uid(),sender_id)
      and exists(select 1 from public.dm_conversations c where c.id=conversation_id and auth.uid()=any(c.participants)));
    create policy send_dm on public.dm_messages for insert to authenticated with check (sender_id=auth.uid()
      and exists(select 1 from public.dm_conversations c where c.id=conversation_id and auth.uid()=any(c.participants))
      and public.is_active_member_for_service(auth.uid()));
    ${await readSql('20261125010000_authenticated_notification_reply')}
    ${await readSql('20261125144700_credential_scoped_notification_read')}
    ${await readSql('20261201225200_ios43_scoped_notification_read')}
  `)
  await db.exec(`
    insert into auth.users(id) values ('${member}'),('${author}'),('${outsider}');
    insert into public.users(id) select id from auth.users;
    insert into public.streamlined_membership_acknowledgements values ('${member}','2026-11-01.1',true,true,true,now());
    insert into public.notification_preferences(user_id) values ('${member}');
    insert into public.messages(id,user_id,content,message_type) values ('${chat}','${author}','parent','text');
    insert into public.dm_conversations values ('${room}',array['${member}','${author}']::uuid[]);
    insert into public.dm_messages(id,sender_id,content,conversation_id,message_type) values ('${dm}','${author}','photo','${room}','image');
    insert into public.notification_events(id,user_id,type,entity_id,message_id,dm_message_id,conversation_id,actor_id,dedupe_key)
      values ('${groupNotice}','${member}','group_message','${chat}','${chat}',null,null,'${author}','group'),
        ('${dmNotice}','${member}','dm_message','${dm}',null,'${dm}','${room}','${author}','dm');
    insert into public.activity_events select user_id,type,entity_id,null,dm_message_id from public.notification_events;
    insert into public.notification_v2_runtime_config values (true,true);
    insert into public.notification_installations(id,user_id,installation_key,platform,app_id,rich_notification_version,community_scope_version)
      values ('${device}','${member}','${key}','ios','app.test',1,1);
    insert into private.notification_installation_credentials values ('${device}','${member}',encode(extensions.digest('${proof}','sha256'),'hex'),null);
    insert into private.notification_native_tokens values ('${device}','${member}','production','expo',true,null);
    insert into public.notification_envelopes_v2(event_id,user_id,category_key,title,route,group_key,sound_id,
      android_channel_key,created_at,expires_at,actor_id)
      values ('${groupNotice}','${member}','general_chat','Chat','/?view=chat','group','default','messages_v1',now(),now()+interval '90 seconds','${author}');
    insert into public.notification_delivery_targets_v2(event_id,installation_id,outbox_id,status,transport)
      values ('${groupNotice}','${device}',gen_random_uuid(),'accepted','expo');
  `)
  assert.equal((await row('select notification_quick_actions_enabled from public.notification_preferences')).notification_quick_actions_enabled, false)
  assert.deepEqual(await row(`select has_table_privilege('authenticated','public.notification_events','UPDATE') as whole_table,
    has_column_privilege('authenticated','public.notification_events','read_at','UPDATE') as read_at,
    has_column_privilege('authenticated','public.notification_events','presented_at','UPDATE') as presented_at`),
    {whole_table: false, read_at: true, presented_at: false})
  await db.exec('update public.notification_preferences set notification_quick_actions_enabled=true,dm_enabled=true,group_enabled=true')
  await check('one scoped iOS grant acknowledges only a delivered target inside its authorized time and generation', async () => {
    await db.exec(`update public.notification_v2_runtime_config set rich_presentation_enabled=false;
      update public.notification_installations set build_number='43' where id='${device}'`)
    assert.equal(await mark(), false)
    await admin()
    await db.query(`insert into private.ios43_notification_read_grants values ($1,$2,$3,now()-interval '1 minute',now()+interval '60 minutes')`,[device,member,key])
    assert.equal(await mark(groupNotice,'b'.repeat(64)),false)
    assert.equal(await mark(groupNotice,proof,uuid(55)),false)
    assert.equal(await mark(),true)
    await admin()
    for (const [column, value] of [['build_number','42'],['platform','android'],['environment','preview']]) {
      await db.exec('savepoint before_change')
      await db.query('update public.notification_installations set '+column+'=$1 where id=$2',[value,device])
      assert.equal(await mark(),false)
      await admin(); await db.exec('rollback to before_change')
    }
    await db.exec("update public.notification_delivery_targets_v2 set created_at=now()-interval '3 hours'")
    assert.equal(await mark(),false)
    await admin()
    await db.exec("update public.notification_delivery_targets_v2 set created_at=now();update private.ios43_notification_read_grants set valid_from=now()-interval '2 hours',expires_at=now()-interval '1 minute'")
    assert.equal(await mark(),false)
    await admin()
    assert.equal((await row("select has_table_privilege('anon','private.ios43_notification_read_grants','SELECT') as ok")).ok,false)
    assert.equal((await row("select has_function_privilege('authenticated','public.ios43_notification_read_granted(uuid,uuid,uuid,uuid)','EXECUTE') as ok")).ok,false)
  })
  await check('text replies use canonical timelines and reconcile durable confirmation on retry', async () => {
    await signed()
    const sent = await reply(groupNotice, '  👋 hi\n')
    assert.equal(await reply(groupNotice, '👋 hi'), sent)
    const sentDm = await reply(dmNotice, 'photo reply')
    assert.equal(await reply(dmNotice, 'photo reply'), sentDm)
    await admin()
    assert.deepEqual(await row('select user_id,reply_to,content from messages where id=$1',[sent]), {user_id:member,reply_to:chat,content:'👋 hi'})
    assert.deepEqual(await row('select sender_id,reply_to,conversation_id from dm_messages where id=$1',[sentDm]), {sender_id:member,reply_to:dm,conversation_id:room})
    assert.equal((await row('select count(*)::int as n from activity_events where read_at is not null')).n,2)
    assert.equal((await row('select count(*)::int as n from messages where user_id=$1',[member])).n,1)
    await db.exec("update notification_events set created_at=now()-interval '8 days'")
    await signed()
    assert.equal(await reply(groupNotice, '👋 hi'), sent)
    await assert.rejects(reply(groupNotice,'changed'), {code:'23505'})
  })
  for (const [name, setup, event, code = '42501'] of [
    ['opt out','update notification_preferences set notification_quick_actions_enabled=false',groupNotice],
    ['private','update notification_preferences set notification_preview_mode=\'private\'',groupNotice],
    ['sender-only','update notification_preferences set notification_preview_mode=\'sender_only\'',dmNotice],
    ['master disabled','update notification_preferences set notifications_enabled=false',dmNotice],
    ['DM disabled','update notification_preferences set dm_enabled=false',dmNotice],
    ['group muted','update notification_preferences set general_chat_muted=true',groupNotice],
    ['snoozed',"update notification_preferences set mute_until=now()+interval '1 day'",groupNotice],
    ['quiet hours',"update notification_preferences set quiet_hours_start=(now() at time zone 'UTC'-interval '5 min')::time, quiet_hours_end=(now() at time zone 'UTC'+interval '5 min')::time",dmNotice],
    ['DM permanently muted',`insert into notification_conversation_mutes values ('${member}','${room}',null)`,dmNotice],
    ['source removed','delete from messages',groupNotice],
    ['recipient removed from DM',`update dm_conversations set participants=array['${outsider}','${author}']::uuid[]`,dmNotice],
    ['DM sent to different conversation','update notification_events set conversation_id=gen_random_uuid()',dmNotice],
    ['source authored by recipient',`update messages set user_id='${member}'`,groupNotice],
    ['source actor mismatch',`update notification_events set actor_id='${outsider}'`,dmNotice],
    ['recipient blocked author',`insert into user_blocks values ('${member}','${author}')`,groupNotice],
    ['author blocked recipient',`insert into user_blocks values ('${author}','${member}')`,dmNotice],
    ['channel ban',`insert into group_bans values ('${member}')`,groupNotice],
    ['inactive member','update users set active=false',groupNotice],
    ['policy not acknowledged','delete from streamlined_membership_acknowledgements',groupNotice],
    ['resolved','update notification_events set resolved_at=now()',dmNotice],
    ['already read','update notification_events set read_at=now()',dmNotice],
    ['expired reply',"update notification_events set created_at=now()-interval '8 days'",groupNotice],
    ['unsupported event',"update notification_events set type='reaction'",groupNotice],
  ]) await check(name, async () => {
    await db.exec(setup)
    await signed()
    await assert.rejects(reply(event,'do not send'), {code})
  })
  await check('a General Chat ban leaves direct messaging available', async () => {
    await db.query('insert into group_bans values ($1)',[member]); await signed()
    assert.ok(await reply(dmNotice,'this is a DM'))
  })
  for (const action of ['reply','mark_read']) await check(`${action} reads only the addressed DM and reduces the real badge by one`, async () => {
    await db.query("insert into dm_messages(sender_id,conversation_id,content,message_type) values ($1,$2,'unseen','text')",[author,room])
    await db.query(`insert into notification_envelopes_v2(event_id,user_id,category_key,title,route,group_key,sound_id,
      android_channel_key,created_at,expires_at,actor_id) values ($1,$2,'dm','DM','/?view=dms','dm','default','messages_v1',now(),now()+interval '90 seconds',$3)`,[dmNotice,member,author])
    await db.query("insert into notification_delivery_targets_v2(event_id,installation_id,outbox_id,status,transport) values ($1,$2,gen_random_uuid(),'accepted','expo')",[dmNotice,device])
    await signed(); assert.equal((await badges()).dm,2)
    if (action === 'reply') {
      await reply(dmNotice,'writing back'); await reply(dmNotice,'writing back')
    } else {
      await admin(); assert.equal(await mark(dmNotice),true); assert.equal(await mark(dmNotice),true)
    }
    await signed(); assert.equal((await badges()).dm,1)
    assert.deepEqual((await row('select read_by from dm_messages where id=$1',[dm])).read_by,[member])
    assert.equal((await row("select read_at from dm_messages where content='unseen'")).read_at,null)
  })
  for (const prior of [false,true]) await check(`group cursor advances only at the next unread message (earlier unseen: ${prior})`, async () => {
    await db.query("insert into user_read_cursors(user_id,surface,scope_id,last_read_at) values ($1,'general_chat','main',to_timestamp(0))",[member])
    if (prior) await db.query("insert into messages(user_id,content,message_type,created_at) values ($1,'earlier','text',now()-interval '1 day')",[author])
    await signed(); const before = (await badges()).group
    await reply(groupNotice,'responding'); await reply(groupNotice,'responding')
    assert.equal((await badges()).group,before - (prior ? 0 : 1))
    await admin()
    assert.equal((await row("select last_read_message_id from user_read_cursors where user_id=$1",[member])).last_read_message_id,prior ? null : chat)
  })
  for (const kind of ['mention', 'reply']) await check(`a ${kind} uses its own category control and normal reply link`, async () => {
    await db.query('update notification_events set type=$1 where id=$2',[kind,groupNotice])
    await db.exec('update notification_preferences set group_enabled=false,mention_enabled=true,reply_enabled=true')
    await signed()
    const id = await reply(groupNotice, 'following up')
    assert.equal((await row('select reply_to from public.messages where id=$1',[id])).reply_to,chat)
  })
  for (const value of [null,'', '\n\r\t\u00a0','🤍'.repeat(2001), 'x'.repeat(65537)])
    await check(`rejects empty or oversized text (${value?.length ?? 'null'})`, async () => {
      await signed(); await assert.rejects(reply(groupNotice,value),{code:'22023'})
    })
  await check('failure leaves both timelines and read states untouched',async () => {
    await signed(); await db.exec('savepoint attempted')
    await assert.rejects(reply(groupNotice,'\t'),{code:'22023'}); await db.exec('rollback to attempted')
    await admin()
    assert.equal((await row('select count(*)::int as n from messages where user_id=$1',[member])).n,0)
    assert.equal((await row('select read_at from notification_events where id=$1',[groupNotice])).read_at,null)
    await signed(); assert.ok(await reply(groupNotice,'🤍'.repeat(2000)))
  })
  await check('failed acknowledgement rolls back the committed-looking insert and DM source receipt',async () => {
    await db.exec(`create or replace function public.mark_my_notification_event_read(target_event_id uuid)
      returns boolean language sql security definer set search_path='' as $$select false$$`)
    await signed(); await db.exec('savepoint attempted')
    await assert.rejects(reply(dmNotice,'must roll back'), {code:'42501'})
    await db.exec('rollback to attempted')
    assert.equal((await row('select count(*)::int as n from dm_messages where sender_id=$1',[member])).n,0)
    assert.equal((await row('select read_by from dm_messages where id=$1',[dm])).read_by,null)
    assert.equal((await row('select read_at from notification_events where id=$1',[dmNotice])).read_at,null)
  })
  await check('foreign event fails even for another signed-in and acknowledged member',async () => {
    await db.query("insert into streamlined_membership_acknowledgements values ($1,'2026-11-01.1',true,true,true,now())",[outsider])
    await signed(outsider); await assert.rejects(reply(groupNotice,'wrong account'),{code:'42501'})
  })
  await check('anonymous proof is limited to its delivered event, idempotent, without exposing activity',async () => {
    assert.equal(await mark(dmNotice),false)
    assert.equal(await mark(groupNotice,'b'.repeat(64)),false)
    assert.equal(await mark(groupNotice,proof,uuid(55)),false)
    assert.equal(await mark(groupNotice,'bad'),false)
    assert.equal(await mark(),true); assert.equal(await mark(),true)
    await admin()
    assert.equal((await row('select count(*)::int as n from activity_events where read_at is not null')).n,1)
    assert.equal((await row('select read_at from notification_events where id=$1',[dmNotice])).read_at,null)
    await db.exec('set role anon'); await assert.rejects(reply(groupNotice,'not authorized'),{code:'42501'})
  })
  for (const [name, setup] of [
    ['wrong delivery account',`update notification_events set user_id='${outsider}'`],
    ['another installation',`update notification_delivery_targets_v2 set installation_id='${uuid(66)}'`],
    ['old transport','update notification_installations set rich_notification_version=null'],
    ['rollout disabled','update notification_v2_runtime_config set rich_presentation_enabled=false'],
    ['private mode',"update notification_preferences set notification_preview_mode='private'"],
    ['opted out','update notification_preferences set notification_quick_actions_enabled=false'],
    ['account disabled',"update auth.users set banned_until=now()+interval '1 day'"],
    ['credential revoked','update private.notification_installation_credentials set revoked_at=now()'],
    ['installation revoked','update notification_installations set revoked_at=now()'],
    ['token disabled','update private.notification_native_tokens set enabled=false'],
    ['unaccepted provider target',"update notification_delivery_targets_v2 set status='pending'"],
    ['expired action',"update notification_delivery_targets_v2 set created_at=now()-interval '8 days'"],
    ['nonactionable envelope',"update notification_envelopes_v2 set action_keys=array['open']"],
    ['unsupported category',"update notification_envelopes_v2 set category_key='security'"],
    ['event resolved','update notification_events set resolved_at=now()'],
    ['actor blocked',`insert into user_blocks values ('${member}','${author}')`],
  ]) await check(`background Mark read rejects ${name}`,async () => {
    await db.exec(setup); assert.equal(await mark(),false)
  })
  await check('sender-only keeps permitted Mark read and login cannot invoke the install-proof endpoint',async () => {
    await db.exec("update notification_preferences set notification_preview_mode='sender_only'")
    assert.equal(await mark(),true)
    await signed()
    await assert.rejects(db.query('select public.mark_notification_read_by_credential_v2($1,$2,$3)',[key,proof,groupNotice]),{code:'42501'})
  })
})

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { installProfileRpcFixtures } from './helpers/profileRpcFixtures.mjs'
import { securityActivationSection, securityMigrationsUrl } from './helpers/securityMigrationPhases.mjs'

const migration = async name => (await readFile(new URL(name + '.sql', securityMigrationsUrl), 'utf8')).replaceAll('\r\n', '\n')
const id = n => 'd425ca19-1b20-4011-9326-' + String(n).padStart(12, '0')
const reader = id(1), author = id(2), other = id(3), blocked = id(4), newcomer = id(5), room = id(6)
const returning = id(7)

async function prepare(db) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;
    grant usage on schema auth, private to authenticated;
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('qa.viewer',true),'')::uuid$$;
    create function private.is_active_member() returns boolean language sql stable as
      $$select auth.uid() is not null$$;
    create function private.users_have_block(uuid,uuid) returns boolean language sql stable as
      $$select '${blocked}' in ($1,$2)$$;
  `)
  await installProfileRpcFixtures(db)
  await db.exec(`
    alter table public.users add primary key(id);
    alter table public.messages add primary key(id);
    alter table public.users enable row level security;
    alter table public.messages enable row level security;
    create policy visible_users on public.users for select to authenticated
      using (not private.users_have_block(auth.uid(),id));
    create policy visible_posts on public.messages for select to authenticated
      using (not private.users_have_block(auth.uid(),user_id));
    alter table public.user_read_cursors add primary key(user_id,surface,scope_id);
    alter table public.user_read_cursors alter column updated_at set default now();
    alter table public.user_read_cursors enable row level security;
    create policy own_cursor on public.user_read_cursors to authenticated using (user_id=auth.uid());
    grant insert,update on public.user_read_cursors to authenticated;
    create table public.hype_events (id uuid, message_id uuid, event_type text);
    create table public.message_hypes (event_id uuid, message_id uuid);
    create table public.message_reactions (id uuid,user_id uuid,message_id uuid,dm_message_id uuid,emoji text);
    grant select on all tables in schema public to authenticated;
    grant update(read_at) on public.activity_events,public.notification_events to authenticated;
  `)
  // Exercise the original Summary with its deployed safe-profile rewrite,
  // plus the production cursor setter and canonical message trigger.
  const cursor = await migration('20260608033000_harden_general_chat_read_cursors')
  await db.exec(cursor.split('CREATE OR REPLACE FUNCTION public.ring_hype_bell()')[0])
  await db.exec(await migration('20260714020000_deterministic_catch_up_v1'))
  const validation = await migration('20260930114927_chat_windows_and_cursor_integrity')
  await db.exec(validation.match(/CREATE OR REPLACE FUNCTION private\.validate_message_read_cursor\(\)[\s\S]*?FOR EACH ROW EXECUTE FUNCTION private\.validate_message_read_cursor\(\);/)[0])
  await db.exec(await securityActivationSection('safe_profile_rpc_arguments'))
  await db.exec(await securityActivationSection('profile_identity'))
  await db.exec(await migration('20261230020648_viewed_catch_up_receipts'))

  // Rows 15–17 share one timestamp. The DM intentionally collides with a
  // General message ID, and only 18 is newer than the last member's signup.
  await db.exec(`
    insert into public.users(id,username,created_at) values
      ('${reader}','reader',now()-interval '10 days'), ('${author}','author',now()-interval '10 days'),
      ('${other}','other',now()-interval '10 days'), ('${blocked}','blocked',now()-interval '10 days'),
      ('${returning}','returning',now()-interval '10 days'),
      ('${newcomer}','newcomer',now()-interval '10 minutes');
    insert into public.messages(id,user_id,content,message_type,pinned,created_at)
      select key::uuid, sender::uuid, 'Message ' || right(key,2), 'text', false, now()-age::interval
      from (values
        ('${id(10)}','${author}','80 hours'), ('${id(19)}','${reader}','70 hours'),
        ('${id(11)}','${author}','50 hours'),
        ('${id(12)}','${author}','28 hours'), ('${id(13)}','${blocked}','23 hours'),
        ('${id(14)}','${reader}','22 hours'), ('${id(15)}','${author}','20 minutes'),
        ('${id(16)}','${author}','20 minutes'), ('${id(17)}','${author}','20 minutes'),
        ('${id(18)}','${author}','2 minutes')
      ) sample(key,sender,age);
    update public.messages set reply_to='${id(10)}' where id='${id(19)}';
    insert into public.general_chat_thread_replies(message_id,thread_id) values ('${id(19)}','${id(10)}');
    insert into public.dm_conversations(id,participants) values ('${room}',array['${reader}','${author}']::uuid[]);
    insert into public.dm_messages(id,conversation_id,sender_id,read_by,created_at)
      values ('${id(15)}','${room}','${author}','{}',now());
    set role authenticated;
    set qa.viewer='${reader}';
    select public.set_user_read_cursor('general_chat','main','${id(10)}');
  `)
}

test('General Summary preserves skipped messages until visible progress closes each gap', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await prepare(db)
  const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0]?.result
  const see = (numbers, conversation = null, member = reader) => scalar(
    'select public.acknowledge_my_viewed_chat_events($1,$2,$3::uuid[]) result',
    [member, conversation, numbers.map(id)])
  const progress = async (numbers, count, anchor, member = reader) => {
    const receipt = await see(numbers, null, member)
    assert.equal(receipt.general_seen_count, count)
    assert.equal(receipt.general_cursor?.last_read_message_id, id(anchor))
    assert.equal(receipt.general_cursor.user_id, member)
    assert.equal(receipt.general_cursor.scope_id, 'main')
    assert.equal(receipt.general_cursor.surface, 'general_chat')
  }
  const checkSummary = async (numbers, older, limit = 6) => {
    const section = await scalar(`select public.get_my_catch_up_v1($1,24)->'sections'->'general_chat' result`, [limit])
    assert.equal(section.total_count, numbers.length)
    assert.equal(section.shown_count, Math.min(limit, numbers.length))
    assert.equal(section.has_more, numbers.length > limit)
    assert.equal(section.older_unread_exists, older)
    assert.deepEqual(section.items.map(item => item.target.message_id), numbers.slice(0, limit).map(id))
  }
  const sparse = () => scalar('select array(select message_id from private.general_chat_message_views order by message_id) result')

  // Previously a latest-page receipt could clear the alert but the same
  // message still appeared in Summary unless the cursor skipped the gap.
  await see([18])
  await checkSummary([18, 17, 16, 15], true)
  await db.exec('reset role')
  await db.exec(await migration('20261230035730_general_visible_read_progress'))
  await db.exec('set role authenticated')

  await progress([18, 17, 17, 14, 13, 10], 3, 10)
  await progress([17, 18], 0, 10)
  await checkSummary([16, 15], true, 1)
  const dm = await see([15], room)
  assert.equal(dm.general_cursor, undefined)
  assert.deepEqual(await sparse(), [id(14), id(17), id(18)])
  await checkSummary([16, 15], true)

  await db.exec(`set qa.viewer='${other}'`)
  assert.deepEqual(await sparse(), [])
  await assert.rejects(see([15]), { code: '42501' })
  await assert.rejects(db.exec(`insert into private.general_chat_message_views values ('${reader}','${id(15)}')`), { code: '42501' })
  await assert.rejects(db.exec(`insert into private.general_chat_message_views values ('${other}','${id(13)}')`), { code: '42501' })
  await db.exec('delete from private.general_chat_message_views')
  await checkSummary([18, 17, 16, 15, 14], true)
  const start = await see([18], null, other)
  assert.equal(start.general_cursor, null)
  // Even with no previous cursor a cached legacy tab cannot consume the gap.
  assert.equal(await scalar(`select last_read_message_id result from public.set_user_read_cursor('general_chat','main','${id(18)}')`), undefined)
  // This reader skipped inline reply 19, which belongs to the flat General
  // feed but is not a Summary root. It holds the cursor behind both older
  // roots 11 and 12, so only exact views can clear the older-unread hint.
  await progress([10, 11, 12], 3, 10, other)
  assert.deepEqual(await sparse(), [id(11), id(12), id(18)])
  await checkSummary([17, 16, 15, 14], false)
  // Old web tabs or older iPhone versions can still call the existing
  // cursor API. Neither it nor a direct update may cross a recorded gap.
  await db.exec(`select public.set_user_read_cursor('general_chat','main','${id(18)}')`)
  await db.exec(`update public.user_read_cursors set last_read_message_id='${id(17)}'
    where user_id=auth.uid() and surface='general_chat' and scope_id='main'`)
  await progress([17], 1, 10, other)
  await checkSummary([16, 15, 14], false)
  await progress([19, 14, 15], 3, 15, other)
  assert.equal(await scalar(`select last_read_message_id result from public.user_read_cursors
    where user_id=auth.uid() and surface='general_chat_thread' and scope_id='${id(10)}'`), id(19))
  await progress([16], 1, 18, other)
  assert.deepEqual(await sparse(), [])
  await checkSummary([], false)
  await db.exec(`set qa.viewer='${reader}'`)
  assert.deepEqual(await sparse(), [id(14), id(17), id(18)])

  // Neither a hidden row nor the reader's own outgoing post can trap
  // progress. Tied timestamps still leave 16 unread between 15 and 17.
  await progress([12, 15], 2, 10)
  await checkSummary([16], true)
  await progress([11], 1, 15)
  await checkSummary([16], false)
  assert.deepEqual(await sparse(), [id(17), id(18)])
  await progress([16], 1, 18)
  await progress([11, 18], 0, 18)
  assert.deepEqual(await sparse(), [])
  await checkSummary([], false)

  await db.exec(`set qa.viewer='${newcomer}'`)
  await checkSummary([18], false)
  await progress([10, 17, 18], 1, 18, newcomer)
  await checkSummary([], false)
  assert.deepEqual(await sparse(), [])
  // A legacy-only reader without outstanding sparse views keeps working.
  await db.exec(`set qa.viewer='${author}'`)
  assert.equal(await scalar(`select last_read_message_id result from public.set_user_read_cursor('general_chat','main','${id(16)}')`), id(16))

  // The second request has no copy of the reply. A previously viewed reply
  // closing a gap must also advance its legacy cursor before compaction.
  await db.exec(`set qa.viewer='${returning}'`)
  const earlyReply = await see([19, 18], null, returning)
  assert.equal(earlyReply.general_cursor, null)
  await progress([10], 1, 19, returning)
  assert.deepEqual(await sparse(), [id(18)])
  assert.equal(await scalar(`select last_read_message_id result from public.user_read_cursors
    where user_id=auth.uid() and surface='general_chat_thread' and scope_id='${id(10)}'`), id(19))
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const migration = await readFile(new URL('../supabase/migrations/20261230015814_story_feedback_and_reactor_lists.sql', import.meta.url), 'utf8')
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const [alice, bob, eve, film, locked, other, room, thread, post, pin, category, comment] =
  Array.from({ length: 12 }, (_, i) => id(i + 1))

test('stories and reactor lists honor viewer access and keep individual ratings private', async t => {
  const db = await PGlite.create()
  t.after(() => db.close())
  // Exercise the shipped migration as real restricted roles. Reactions are
  // deliberately visible in isolation so a missing parent join fails closed tests.
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth; create schema private; create schema shado_live_private;
    grant usage on schema private, auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('app.test_uid', true), '')::uuid $$;
    create table users (id uuid primary key, username text, display_name text, avatar_thumbnail_url text, avatar_url text, email text);
    insert into users(id, username) values ('${alice}','alice'), ('${bob}','bob'), ('${eve}','eve');
    create table muted(a uuid,b uuid);
    create function private.users_have_block(uuid,uuid) returns boolean language sql security definer stable as $$
      select exists(select from public.muted where (a=$1 and b=$2) or (b=$1 and a=$2)) $$;
    create function private.is_active_member() returns boolean language sql stable security definer as $$
      select exists (select from public.users where id=auth.uid()) $$;
    create function shado_live_private.can_access_shado_live_room(uuid,uuid) returns boolean language sql stable as $$
      select $1='${alice}' and $2='${room}' $$;
    alter table users enable row level security;
    create policy visible on users for select to authenticated using (not private.users_have_block(auth.uid(),id));
    grant select(id, username, display_name, avatar_thumbnail_url, avatar_url) on users to authenticated;
    create table shado_tv_channels(id uuid primary key, slug text, visibility_status text, deleted_at timestamptz);
    create table shado_tv_videos(id uuid primary key, channel_id uuid, visibility_status text, deleted_at timestamptz,
      release_status text, upload_status text, released_at timestamptz, embed_url text);
    insert into shado_tv_channels values ('${id(40)}','will-kirk','published',null), ('${id(41)}','elsewhere','published',null);
    insert into shado_tv_videos values
      ('${film}','${id(40)}','published',null,'released','ready',now(),'url'),
      ('${locked}','${id(40)}','published',null,'locked','ready',now() + interval '1 day',null),
      ('${other}','${id(41)}','published',null,'released','ready',now(),'url');
    create table messages(id uuid primary key, visible boolean);
    create table message_reactions(message_id uuid,dm_message_id uuid,user_id uuid,emoji text);
    create table message_hypes(message_id uuid,actor_id uuid);
    create table dm_conversations(id uuid primary key, participants uuid[]);
    create table dm_messages(id uuid primary key, conversation_id uuid);
    create table shadow_pin_categories(id uuid primary key, visible boolean);
    create table shadow_pin_images(id uuid primary key, visible boolean);
    create table shadow_pin_comments(id uuid primary key, visible boolean);
    create table shadow_pin_category_hearts(category_id uuid,user_id uuid);
    create table shadow_pin_image_hearts(image_id uuid,user_id uuid);
    create table shadow_pin_comment_reactions(comment_id uuid,user_id uuid,emoji text);
    create table live_room_messages(id uuid primary key, room_id uuid, sender_user_id uuid, deleted_at timestamptz);
    create table live_room_message_reactions(message_id uuid,room_id uuid,user_id uuid,emoji text);
    grant select on messages, message_reactions, message_hypes, dm_messages, dm_conversations,
      shadow_pin_categories, shadow_pin_images, shadow_pin_comments, shadow_pin_category_hearts,
      shadow_pin_image_hearts, shadow_pin_comment_reactions to authenticated;
    insert into messages values ('${post}',true);
    insert into message_reactions values ('${post}',null,'${bob}','❤'), ('${post}',null,'${bob}','❤️'),
      ('${post}',null,'${bob}','🔥'), (null,'${thread}','${bob}','🔥');
    insert into message_hypes values ('${post}','${bob}');
    insert into dm_conversations values ('${id(39)}', array['${alice}','${bob}']::uuid[]);
    insert into dm_messages values ('${thread}','${id(39)}');
    insert into shadow_pin_categories values ('${category}',true);
    insert into shadow_pin_images values ('${pin}',true);
    insert into shadow_pin_comments values ('${comment}',true);
    insert into shadow_pin_category_hearts values ('${category}','${bob}');
    insert into shadow_pin_image_hearts values ('${pin}','${bob}');
    insert into shadow_pin_comment_reactions values ('${comment}','${bob}','🔥');
    insert into live_room_messages values ('${post}','${room}','${alice}',null);
    insert into live_room_message_reactions values ('${post}','${room}','${bob}','🔥');
  `)
  for (const name of ['messages', 'shadow_pin_images', 'shadow_pin_categories', 'shadow_pin_comments']) {
    await db.exec(`alter table ${name} enable row level security;
      create policy visible on ${name} for select to authenticated using (visible)`)
  }
  await db.exec(migration)
  const as = uid => db.exec(`reset role; set app.test_uid = '${uid}'; set role authenticated`)
  const feedback = async () => (await db.query('select * from get_story_feedback($1::uuid[], auth.uid())', [[film, locked, other]])).rows
  const vote = async (field, value, chapter = film) => (await db.query(
    'select set_story_feedback($1,$2,$3,auth.uid()) as result', [chapter, field, value])).rows[0].result[0]
  const list = async (kind, item, cursor = null) =>
    (await db.query('select * from list_reaction_people($1,$2,auth.uid(),$3)', [kind, item, cursor])).rows

  await db.exec('set role anon')
  await assert.rejects(feedback, /permission denied/)
  await assert.rejects(() => vote('heart', 1), /permission denied/)
  await assert.rejects(() => list('pin', pin), /permission denied/)
  await as(id(99))
  await assert.rejects(feedback, { code: '42501' })
  await assert.rejects(() => vote('rating', 4), { code: '42501' })
  await as(alice)
  await assert.rejects(() => db.query("select set_story_feedback($1,'rating',2,$2)", [film,bob]), { code: '42501' })
  await assert.rejects(() => db.query('select * from get_story_feedback($1::uuid[],$2)', [[film],bob]), { code: '42501' })
  assert.deepEqual((await db.query("select * from list_reaction_people('general',$1,$2)", [post,bob])).rows, [])
  await assert.rejects(() => db.query('select * from private.will_kirk_feedback'), /permission denied/)
  assert.deepEqual(await feedback(), [{
    story_id: film, my_rating: null, rating_average: null, rating_count: 0, heart_count: 0, hearted: false,
  }])
  for (const chapter of [other, locked, id(55)]) {
    await assert.rejects(() => vote('heart', 1, chapter), { code: '42501' })
  }
  for (const [field, value] of [['rating', -1], ['rating', 6], ['rating', 1.5], ['heart', 3], ['other', 1]]) {
    await assert.rejects(() => vote(field, value), { code: '22023' })
  }
  assert.equal((await vote('rating', 0)).my_rating, 0)
  assert.equal((await vote('rating', 0)).rating_count, 1)
  await as(bob)
  assert.equal((await vote('rating', 5)).rating_average, 2.5)
  assert.equal((await vote('heart', 1)).my_rating, 5)
  assert.equal((await vote('heart', 1)).heart_count, 1)
  await as(alice)
  assert.equal((await vote('rating', 4)).rating_average, 4.5)
  assert.equal((await vote('rating', null)).rating_count, 1)
  assert.equal((await feedback())[0].my_rating, null)
  const targets = { general: post, dm: thread, live: post, story: film, pin, category, comment, hype: post }
  for (const [kind, item] of Object.entries(targets)) {
    const rows = await list(kind, item)
    assert.deepEqual(rows.map(p => p.person_id), [bob], kind)
    assert.deepEqual(Object.keys(rows[0]).sort(), ['avatar_url','display_name','emojis','person_id','username'])
    assert.deepEqual(await list(kind, item, bob), [])
    if (kind === 'general') assert.deepEqual(rows[0].emojis.sort(), ['❤️', '🔥'].sort())
  }
  await as(eve)
  assert.deepEqual(await list('dm', thread), [])
  assert.deepEqual(await list('live', post), [])
  await db.exec(`reset role; insert into muted values ('${bob}','${alice}')`)
  await as(alice)
  for (const [kind, item] of Object.entries(targets)) assert.deepEqual(await list(kind, item), [], kind)
  assert.equal((await feedback())[0].rating_count, 0)
  await db.exec(`reset role; delete from muted; update messages set visible=false;
    update shadow_pin_images set visible=false; update shadow_pin_categories set visible=false;
    update shadow_pin_comments set visible=false; update live_room_messages set deleted_at=now();
    update shado_tv_videos set visibility_status='draft'`)
  await as(alice)
  for (const [kind, item] of Object.entries(targets)) {
    if (kind !== 'dm') assert.deepEqual(await list(kind, item), [], kind)
  }
  assert.deepEqual(await feedback(), [])
})

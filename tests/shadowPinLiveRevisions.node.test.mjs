import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const migration = await readFile(new URL('../supabase/migrations/20261201090000_shadow_pin_live_revisions.sql', import.meta.url), 'utf8')
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const [reader, blocked, category, privateCategory, image, hiddenImage, comment] = Array.from({ length: 7 }, (_, i) => uuid(i + 1))

test('revision triggers and logical publication expose only caller-visible subjects and anonymous changes', async () => {
  const db = await PGlite.create()
  try {
    await db.exec(`
      create schema private; create schema auth;
      create role anon; create role authenticated;
      grant usage on schema private, auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select '${reader}'::uuid $$;
      create function private.users_have_block(uuid,uuid) returns boolean language sql stable as $$ select $2 = '${blocked}'::uuid $$;
      create table shadow_pin_categories(id uuid primary key, deleted_at timestamptz, readable boolean, title text, description text, url text, image_url text, thumbnail_url text, medium_url text, processing_status text, heart_count int, latest_image_created_at timestamptz);
      create table shadow_pin_images(id uuid primary key, category_id uuid, deleted_at timestamptz, creator_id uuid, readable boolean, title text, description text, image_url text, thumbnail_url text, medium_url text, processing_status text, media_type text, source_url text, video_preview_url text, video_playback_url text, video_hls_url text, video_embed_url text, duration_seconds int, tags text[], heart_count int);
      create table shadow_pin_comments(id uuid primary key, image_id uuid, readable boolean, author_id uuid);
      create table shadow_pin_comment_reactions(comment_id uuid, user_id uuid);
      alter table shadow_pin_categories enable row level security;
      alter table shadow_pin_images enable row level security;
      alter table shadow_pin_comments enable row level security;
      create policy visible on shadow_pin_categories for select to authenticated using (readable);
      create policy visible on shadow_pin_images for select to authenticated using (readable);
      create policy visible on shadow_pin_comments for select to authenticated using (readable);
      grant select on shadow_pin_categories, shadow_pin_images, shadow_pin_comments to authenticated;
      create publication supabase_realtime;
    `)
    await db.exec(migration)
    await db.exec(`
      insert into shadow_pin_categories(id,deleted_at,readable) values ('${category}',null,true),('${privateCategory}',null,false);
      insert into shadow_pin_images(id,category_id,deleted_at,creator_id,readable) values ('${image}','${category}',null,'${reader}',true),('${hiddenImage}','${category}',null,'${blocked}',false);
      insert into shadow_pin_comments values ('${comment}','${image}',true,'${reader}');
      insert into shadow_pin_comment_reactions values ('${comment}','${reader}');
    `)
    const read = async () => {
      await db.exec('set role authenticated')
      try { return (await db.query('select id,category_id,image_id,comment_id from shadow_pin_revisions')).rows }
      finally { await db.exec('reset role') }
    }
    const initial = await read()
    assert.equal(initial.length, 3)
    assert.ok(initial.every(row => row.category_id === category && row.image_id !== hiddenImage))
    const publication = (await db.query("select attnames::text as columns from pg_publication_tables where pubname='supabase_realtime' and tablename='shadow_pin_revisions'")).rows
    assert.deepEqual(publication, [{ columns: '{id,category_id,image_id,comment_id,changed_at}' }])
    await db.exec('set role authenticated')
    await assert.rejects(db.query('select subject_actor from shadow_pin_revisions'), /permission denied/)
    await assert.rejects(db.query('insert into shadow_pin_revisions default values'), /permission denied/)
    await db.exec('reset role')
    await db.exec(`insert into shadow_pin_comment_reactions values ('${comment}','${blocked}')`)
    assert.equal((await read()).length, 2)
    await db.exec(`delete from shadow_pin_comment_reactions where user_id='${reader}'`)
    assert.equal((await read()).length, 3)
    const hiddenComment = uuid(9)
    await db.exec(`insert into shadow_pin_comments values ('${hiddenComment}','${image}',false,'${blocked}')`)
    assert.ok((await read()).every(row => row.image_id !== image || row.comment_id !== null))
    await db.exec(`delete from shadow_pin_comments where id='${hiddenComment}'`)
    assert.ok((await read()).every(row => row.image_id !== image || row.comment_id !== null))
    const originalMarker = (await db.query(`select changed_at::text as v from shadow_pin_revisions where image_id is null and category_id='${category}'`)).rows[0].v
    await db.exec(`update shadow_pin_images set category_id='${privateCategory}' where id='${image}'`)
    const newMarker = (await db.query(`select changed_at::text as v from shadow_pin_revisions where image_id is null and category_id='${category}'`)).rows[0].v
    assert.equal(originalMarker, newMarker)
    assert.ok((await read()).every(row => row.image_id === null))
    await db.exec(`update shadow_pin_categories set latest_image_created_at=now() where id='${category}'`)
    assert.equal((await db.query(`select changed_at::text as v from shadow_pin_revisions where image_id is null and category_id='${category}'`)).rows[0].v, originalMarker)
    await db.exec(`update shadow_pin_images set deleted_at=now() where id='${image}'`)
    assert.ok((await read()).every(row => row.image_id === null))
  } finally { await db.close() }
})

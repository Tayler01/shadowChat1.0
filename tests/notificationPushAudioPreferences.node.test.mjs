import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('push audio defaults preserve existing choices and tone changes invalidate only the owner delivery snapshot', async () => {
  const db = await PGlite.create()
  const own = '10000000-0000-4000-8000-000000000001'
  const other = '10000000-0000-4000-8000-000000000002'
  const revision = async user => (await db.query('select updated_at::text from notification_preferences where user_id=$1',[user])).rows[0].updated_at
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema private;
      create table notification_preferences(user_id uuid primary key, updated_at timestamptz default '2026-01-01');
      create table notification_event_presentation_preferences(user_id uuid, event_type text, sound_id text);
      create table notification_category_presentation_preferences(user_id uuid, category_key text, sound_id text);
      insert into notification_preferences(user_id) values('${own}'),('${other}');
      insert into notification_event_presentation_preferences values('${own}','dm_message','silent');
      grant usage on schema private to authenticated;
      grant select,update on notification_preferences to authenticated;
      alter table notification_preferences enable row level security;
      create policy own_policy on notification_preferences to authenticated using (user_id='${own}');
      grant select,insert,update,delete on notification_event_presentation_preferences,notification_category_presentation_preferences to authenticated;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20261125203000_notification_push_audio_preferences.sql',import.meta.url),'utf8'))
    const defaults = (await db.query('select notification_push_sounds_enabled,notification_push_vibration_enabled from notification_preferences where user_id=$1',[own])).rows[0]
    assert.deepEqual(defaults,{notification_push_sounds_enabled:true,notification_push_vibration_enabled:true})
    assert.equal((await db.query('select sound_id from notification_event_presentation_preferences')).rows[0].sound_id,'silent')
    const sibling = await revision(other)
    let captured = await revision(own)
    await db.exec('set role authenticated')
    for (const sql of [
      "update notification_event_presentation_preferences set sound_id='low_glass' where user_id=$1",
      'delete from notification_event_presentation_preferences where user_id=$1',
      "insert into notification_category_presentation_preferences values($1,'dm','silent')",
      "update notification_category_presentation_preferences set sound_id='system_default' where user_id=$1",
      'delete from notification_category_presentation_preferences where user_id=$1',
      "insert into notification_event_presentation_preferences values($1,'dm_message','shadow_whisper')",
    ]) {
      await db.query(sql,[own])
      const changed = await revision(own)
      assert.notEqual(changed,captured)
      captured=changed
    }
    await db.query('update notification_preferences set notification_push_sounds_enabled=false where user_id=$1',[own])
    assert.deepEqual((await db.query('select notification_push_sounds_enabled,notification_push_vibration_enabled from notification_preferences')).rows[0],
      {notification_push_sounds_enabled:false,notification_push_vibration_enabled:true})
    assert.equal((await db.query("select has_function_privilege('authenticated','private.touch_notification_audio_policy_v1()','EXECUTE') as allowed")).rows[0].allowed,false)
    await db.exec('reset role')
    assert.equal(await revision(other),sibling)
  } finally { await db.close() }
})

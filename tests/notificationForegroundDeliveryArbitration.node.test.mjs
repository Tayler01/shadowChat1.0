import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('web leases reserve every enabled target and suppress only a confirmed presentation on that device', async () => {
  const db = new PGlite()
  const sql = file => readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8')
  const user = randomUUID()
  const [leased, background] = [randomUUID(), randomUUID()]
  const [firstInstallation, secondInstallation] = [randomUUID(), randomUUID()]
  const first = randomUUID()
  const second = randomUUID()
  const claim = async eventId => {
    const result = await db.query('select public.claim_notification_delivery_targets($1,$2,$3) devices', [
      eventId, [leased,background], randomUUID(),
    ])
    return result.rows[0].devices
  }
  const insertEvent = id => db.query('insert into public.notification_events(id,user_id,type) values($1,$2,$3)', [id,user,'dm_message'])
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema private;
      create function auth.jwt() returns jsonb language sql as $$ select '{"role":"service_role"}'::jsonb $$;
      create table public.notification_events(id uuid primary key,user_id uuid,type text,
        created_at timestamptz default now(), presentation_expires_at timestamptz default now()+interval '2 minutes',
        read_at timestamptz,resolved_at timestamptz,sent_at timestamptz);
      create table public.push_subscriptions(id uuid primary key,user_id uuid,installation_id uuid,
        enabled boolean default true,foreground_until timestamptz);
      create table public.notification_preferences(user_id uuid,notifications_enabled boolean default true,
        dm_enabled boolean default true,group_enabled boolean,general_chat_muted boolean,mention_enabled boolean,
        reply_enabled boolean,reaction_enabled boolean,hype_enabled boolean,shadow_pin_new_post_enabled boolean,
        shadow_pin_comment_enabled boolean,shadow_pin_reply_enabled boolean,connection_notifications_enabled boolean,
        presence_push_enabled boolean,checkers_turn_enabled boolean);
      create table public.notification_delivery_attempts(notification_event_id uuid,subscription_id uuid,delivered boolean);
      create table public.notification_presentation_receipts_v2(event_id uuid,user_id uuid,installation_id uuid,
        presentation_family text,presented_at timestamptz);
      create table public.notification_delivery_jobs(notification_event_id uuid primary key,user_id uuid,
        status text default 'pending',available_at timestamptz,expires_at timestamptz,updated_at timestamptz,completed_at timestamptz,last_error text);
    `)
    const previous = await sql('20260930114836_notification_delivery_policy_and_recovery.sql')
    await db.exec(previous.slice(previous.indexOf('create table public.notification_delivery_targets'),
      previous.indexOf('create or replace function private.sync_notification_delivery_job')))
    await db.exec(await sql('20261125144600_notification_foreground_delivery_arbitration.sql'))
    await db.exec('create trigger fixture_queue after insert on public.notification_events for each row execute function private.sync_notification_delivery_job()')
    await db.query('insert into public.notification_preferences(user_id) values($1)',[user])
    await db.query("insert into public.push_subscriptions(id,user_id,installation_id,foreground_until) values($1,$2,$3,now()+interval '90 seconds')",
      [leased,user,firstInstallation])
    await insertEvent(first)
    assert.equal((await db.query('select status from public.notification_delivery_jobs where notification_event_id=$1',[first])).rows[0].status,'pending')
    assert.deepEqual(await claim(first), [])
    await db.query('insert into public.push_subscriptions(id,user_id,installation_id) values($1,$2,$3)',[background,user,secondInstallation])
    assert.deepEqual(await claim(first), [background])
    await db.query("update public.notification_delivery_targets set status='delivered' where notification_event_id=$1 and subscription_id=$2",[first,background])
    await db.query("insert into public.notification_presentation_receipts_v2 values($1,$2,$3,'foreground',null),($1,$2,$4,'foreground',now())",
      [first,user,firstInstallation,secondInstallation])
    await db.query("update public.notification_events set created_at=now()-interval '15 seconds' where id=$1",[first])
    assert.deepEqual(await claim(first), [leased])
    assert.deepEqual(await claim(first), [])
    await insertEvent(second)
    await db.query("insert into public.notification_presentation_receipts_v2 values($1,$2,$3,'foreground',now())",[second,user,firstInstallation])
    assert.deepEqual(await claim(second), [background])
    assert.equal((await db.query('select status from public.notification_delivery_targets where notification_event_id=$1 and subscription_id=$2',[second,leased])).rows[0].status,'suppressed')
  } finally { await db.close() }
})

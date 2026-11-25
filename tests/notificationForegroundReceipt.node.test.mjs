import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('foreground reservation, display and native confirmation are installation- and recipient-scoped', async () => {
  const db = await PGlite.create()
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const recipient = id(1), other = id(2), conversation = id(3), actor = id(4)
  const web = id(10), secondWeb = id(11), phone = id(12), secondPhone = id(13)
  const regular = id(20), muted = id(21), foreign = id(22)
  const credential = 'c'.repeat(64)
  const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0]
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role; create schema auth; create schema private;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
      create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
      create table notification_events(id uuid primary key, user_id uuid, actor_id uuid, conversation_id uuid, presented_at timestamptz,
        read_at timestamptz, resolved_at timestamptz, presentation_expires_at timestamptz default now() + interval '2 minutes');
      create table notification_installations(id uuid primary key, installation_key uuid, user_id uuid, platform text, revoked_at timestamptz);
      create table notification_presentation_receipts_v2(event_id uuid, user_id uuid, installation_id uuid, presentation_family text,
        claimed_at timestamptz default now(), presented_at timestamptz, primary key (event_id, installation_id, presentation_family));
      create table notification_conversation_mutes(user_id uuid, conversation_id uuid, muted_until timestamptz);
      create table private.blocks(a uuid, b uuid);
      create function private.users_have_block(x uuid, y uuid) returns boolean language sql as $$
        select exists(select 1 from private.blocks where (a=x and b=y) or (a=y and b=x)) $$;
      create function private.resolve_notification_installation_credential_v2(k uuid, c text)
        returns table(installation_id uuid,user_id uuid) language sql as $$
        select i.id, i.user_id from public.notification_installations i
        where i.installation_key=k and c=repeat('c',64) and i.revoked_at is null $$;
    `)
    await db.exec(readFileSync(new URL('../supabase/migrations/20261125150100_confirm_foreground_notification_presentation.sql', import.meta.url), 'utf8'))
    for (const [installation, platform] of [[web, 'web'], [secondWeb, 'web'], [phone, 'ios'], [secondPhone, 'ios']]) {
      await db.query('insert into notification_installations(id, installation_key, user_id, platform) values($1,$1,$2,$3)', [installation, recipient, platform])
    }
    for (const [event, owner, target] of [[regular, recipient, null], [muted, recipient, conversation], [foreign, other, null]]) {
      await db.query('insert into notification_events(id,user_id,actor_id,conversation_id) values($1,$2,$3,$4)', [event, owner, actor, target])
    }
    await db.query('insert into notification_conversation_mutes values($1,$2,null)', [recipient, conversation])
    await db.query("select set_config('test.uid',$1,false)", [recipient])
    const claim = (event, installation) => scalar("select claim_my_notification_presentation_v2($1,$2,'foreground')", [event, installation])
    const confirmWeb = (event, installation) => db.query('select confirm_my_notification_foreground_display($1,array[$2::uuid])', [installation, event])
    const confirmed = key => scalar('select count(*)::int from notification_presentation_receipts_v2 where installation_id=$1 and presented_at is not null', [key])
    assert.equal(await claim(regular, web), true)
    assert.equal(await claim(regular, web), false)
    assert.equal(await confirmed(web), 0)
    assert.equal(await claim(foreign, web), false)
    assert.equal(await claim(muted, web), false)
    assert.equal(await scalar('select claim_my_notification_event($1)', [muted]), false)
    await db.query('update notification_conversation_mutes set muted_until=now()-interval \'1 minute\'')
    await db.query('insert into private.blocks values($1,$2)', [actor, recipient])
    assert.equal(await claim(muted, web), false)
    await db.exec('delete from private.blocks')
    assert.equal(await claim(muted, web), true)
    await confirmWeb(regular, secondWeb)
    assert.equal(await confirmed(secondWeb), 0)
    await confirmWeb(regular, web)
    await confirmWeb(regular, web)
    assert.equal(await confirmed(web), 1)
    const confirmPhone = (events, secret) => scalar('select confirm_notification_foreground_display_by_credential_v2($1,$2,$3::uuid[])', [phone, secret, events])
    assert.equal(await confirmPhone([regular], 'd'.repeat(64)), false)
    assert.equal(await confirmPhone(Array(33).fill(regular), credential), false)
    await confirmPhone([regular, regular, foreign], credential)
    assert.equal(await confirmed(phone), 1)
    assert.equal(await confirmed(secondPhone), 0)
    assert.equal(await scalar('select count(*)::int from notification_events where read_at is not null'), 0)
    assert.equal(await scalar("select has_function_privilege('anon', 'public.confirm_my_notification_foreground_display(uuid,uuid[])', 'execute')"), false)
    assert.equal(await scalar("select has_function_privilege('anon', 'public.confirm_notification_foreground_display_by_credential_v2(uuid,text,uuid[])', 'execute')"), true)
    assert.equal(await scalar("select has_function_privilege('service_role', 'public.confirm_notification_foreground_display_by_credential_v2(uuid,text,uuid[])', 'execute')"), false)
  } finally { await db.close() }
})

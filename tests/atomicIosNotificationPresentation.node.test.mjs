import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('native presentation gives one surface the event per actual iPhone, through handoff, retry and upgrade', async () => {
  const db = new PGlite()
  const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12,'0')
  const credential = 'a'.repeat(64)
  const scalar = async (sql, params=[]) => Object.values((await db.query(sql,params)).rows[0])[0]
  const enable = (key,user=1,proof=credential) =>
    scalar('select public.enable_notification_presentation_arbitration_v1($1,$2,$3)',[id(key),proof,id(user)])
  const foreground = (n, { key=11,proof=credential,suppressed=false,request=null }={}) =>
    scalar('select public.claim_notification_foreground_by_credential_v1($1,$2,$3,$4,$5)',[id(key),proof,id(n),suppressed,request])
  const start = async (n,targets=[{ id:id(n+60),attempt:0 }],lease=id(999)) =>
    (await db.query('select * from public.begin_native_notification_submissions_v1($1,$2,$3::jsonb)',[id(n+30),lease,JSON.stringify(targets)])).rows
  const state = n => scalar('select status from public.notification_delivery_targets_v2 where id=$1',[id(n+60)])
  try {
    await db.exec(await readFile(new URL('./sql/atomic-ios-presentation-harness.sql',import.meta.url),'utf8'))
    await db.exec(await readFile(new URL('../supabase/migrations/20261125161000_atomic_ios_notification_presentation.sql',import.meta.url),'utf8'))
    const reservation = async () => (await db.query(`select prosrc, proacl, proowner, prosecdef, proconfig
      from pg_proc where oid='public.begin_native_notification_submissions_v1(uuid,uuid,jsonb)'::regprocedure`)).rows[0]
    const before = await reservation()
    await db.exec(await readFile(new URL('../supabase/migrations/20261230025905_native_notification_locked_ids_type.sql',import.meta.url),'utf8'))
    const expected = before.prosrc.replace("locked_ids uuid[] := '{}';", 'locked_ids uuid[] := array[]::uuid[];')
    assert.notEqual(expected, before.prosrc)
    assert.deepEqual(await reservation(), { ...before, prosrc: expected })
    await db.exec("set request.jwt.claim.role='service_role'")
    assert.equal(await enable(11,2),false)
    assert.equal(await enable(17),false)
    assert.equal(await enable(11,1,'d'.repeat(64)),false)
    assert.equal(await foreground(20),'unavailable')
    assert.equal(await enable(11),true)
    assert.equal(await enable(13),true)
    assert.equal(await foreground(20,{proof:'f'.repeat(64)}),'unavailable')
    assert.equal(await foreground(20,{key:15}),'unavailable')

    // Foreground wins on A, B remains eligible, and repeated presentation cannot paint again.
    assert.equal(await foreground(20),'granted')
    assert.deepEqual(await start(20,[{id:id(80),attempt:0},{id:id(110),attempt:0}]),[
      {target_id:id(80),disposition:'foreground'},{target_id:id(110),disposition:'submit_managed'}])
    assert.equal(await state(20),'cancelled')
    assert.equal(await foreground(20),'already_claimed')
    assert.equal(await foreground(20,{key:13}),'push_owned')

    // Push wins. Repeated starts, including an unknown provider outcome, never submit again.
    assert.equal((await start(21))[0].disposition,'submit_managed')
    assert.equal(await foreground(21),'push_owned')
    assert.equal((await start(21))[0].disposition,'stale')
    assert.equal(await foreground(21),'push_owned')
    // Positive native willPresent suppression transfers exactly once to this device's UI.
    assert.equal(await foreground(21,{suppressed:true}),'granted')
    assert.equal(await foreground(21,{suppressed:true}),'already_claimed')

    // Explicit retryable rejection permits a real transfer; a prior timeout does not.
    await start(22)
    await db.query("update public.notification_delivery_targets_v2 set status='pending',presentation_retry_safe=true where id=$1",[id(82)])
    assert.equal(await foreground(22),'granted')
    assert.equal((await start(22,[{id:id(82),attempt:1}]))[0].disposition,'foreground')
    // If no foreground takes over, the regular bounded retry still works.
    await start(23)
    await db.query("update public.notification_delivery_targets_v2 set status='pending',presentation_retry_safe=true where id=$1",[id(83)])
    assert.equal((await start(23,[{id:id(83),attempt:1}]))[0].disposition,'submit_managed')

    // An older worker left an ambiguous HTTP 503 pending. It cannot hand off or be replayed after upgrade.
    await db.exec("update public.notification_installations set ios_presentation_arbitration_version=null where id=fixture_id(10)")
    await db.query("update public.notification_delivery_targets_v2 set status='failed',attempt_count=1 where id=$1",[id(92)])
    await db.query("update public.notification_delivery_targets_v2 set status='pending',last_status_code=503 where id=$1",[id(92)])
    assert.equal(await enable(11),true)
    assert.equal(await foreground(32),'push_owned')
    assert.equal((await start(32,[{id:id(92),attempt:1}]))[0].disposition,'ambiguous')
    assert.equal(await state(32),'failed')

    // A lost response can recover only the exact native document/request grant until a real display receipt.
    assert.equal(await foreground(33,{request:id(998)}),'granted')
    assert.equal(await foreground(33,{request:id(998)}),'granted')
    assert.equal(await foreground(33,{request:id(997)}),'already_claimed')
    await db.query("insert into public.notification_presentation_receipts_v2 values($1,$2,$3,'foreground',now())",[id(33),id(10),id(1)])
    assert.equal(await foreground(33,{request:id(998)}),'already_claimed')
    // No status code is also an unknown outcome on a historically attempted target.
    await db.exec("update public.notification_installations set ios_presentation_arbitration_version=null where id=fixture_id(10)")
    await db.query("update public.notification_delivery_targets_v2 set status='failed',attempt_count=1 where id=$1",[id(94)])
    await db.query("update public.notification_delivery_targets_v2 set status='pending' where id=$1",[id(94)])
    assert.equal(await enable(11),true)
    assert.equal(await foreground(34),'push_owned')
    assert.equal((await start(34,[{id:id(94),attempt:1}]))[0].disposition,'ambiguous')
    // Re-registering an older binary cannot undo a prior grant for this specific event.
    assert.equal(await foreground(35),'granted')
    await db.exec("update public.notification_installations set ios_presentation_arbitration_version=null where id=fixture_id(10)")
    assert.equal((await start(35))[0].disposition,'foreground')
    assert.equal((await start(36))[0].disposition,'submit')
    assert.equal(await enable(11),true)
    // A previous worker's direct CAS gets no row to submit once the foreground wins.
    assert.equal(await foreground(24),'granted')
    assert.deepEqual((await db.query("update public.notification_delivery_targets_v2 set status='failed',attempt_count=1 where id=$1 returning id",[id(84)])).rows,[])
    // A legacy provider submission before native capability enable still excludes a new foreground banner.
    await db.exec("update public.notification_installations set ios_presentation_arbitration_version=null where id=fixture_id(10)")
    await db.query("update public.notification_delivery_targets_v2 set status='failed',attempt_count=1 where id=$1 returning id",[id(85)])
    assert.equal(await enable(11),true)
    assert.equal(await foreground(25),'push_owned')

    await db.query("insert into public.notification_presentation_receipts_v2 values($1,$2,$3,'foreground',now())",[id(26),id(10),id(1)])
    assert.equal((await start(26))[0].disposition,'foreground')
    assert.equal(await foreground(26),'already_claimed')
    await db.exec("update public.notification_events set read_at=now() where id=fixture_id(27)")
    assert.equal(await foreground(27),'unavailable')
    assert.deepEqual(await start(28,undefined,id(9999)),[])
    assert.equal(await state(28),'pending')
    await assert.rejects(start(28,[{id:id(88),attempt:0},{id:id(88),attempt:0}]),/duplicate/)
    await assert.rejects(start(28,[{id:id(88),attempt:0},{id:id(89),attempt:0}]),/outside/)
    assert.equal(await state(28),'pending')
    await db.exec("insert into private.fixture_blocks values(fixture_id(1),fixture_id(2))")
    assert.equal(await foreground(29),'unavailable')
    await db.exec("delete from private.fixture_blocks; update private.fixture_credentials set revoked_at=now() where installation_id=fixture_id(10)")
    assert.equal(await foreground(30),'unavailable')

    await db.exec("set role anon")
    assert.equal(await scalar("select has_function_privilege('anon','public.begin_native_notification_submissions_v1(uuid,uuid,jsonb)','EXECUTE')"),false)
    assert.equal(await scalar("select has_table_privilege('anon','private.native_notification_presentation_owners','SELECT')").catch(()=>false),false)
    await assert.rejects(start(31))
    await db.exec("reset role; delete from public.notification_events where id=fixture_id(20)")
    assert.equal(await scalar('select count(*)::int from private.native_notification_presentation_owners where event_id=$1',[id(20)]),0)
  } finally { await db.close() }
})

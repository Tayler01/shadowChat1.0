import assert from 'node:assert/strict'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { creatorCleanupFixtureSchema } from './helpers/shadowPinCleanupPgFixture.mjs'

// Exercise the migrated SQL and its real member/service grants on every Node
// regression run. The separate two-session Docker check covers actual locks.
test('reserved Pin uploads enforce the member, service and terminal-state boundaries', async () => {
  const db = await PGlite.create()
  try {
    await db.exec(creatorCleanupFixtureSchema())
    await db.exec(readFileSync('supabase/migrations/20261117204157_shadow_pin_transient_upload_cleanup.sql', 'utf8'))
    await db.exec(readFileSync('tests/fixtures/shadowPinTransientCleanup.sql', 'utf8'))
    await db.exec(readFileSync('tests/fixtures/shadowPinClosedPublication.sql', 'utf8'))
  } finally {
    await db.close()
  }
})

// Explicit opt-in: no Docker actions from the regular unit test command.
test('real Postgres newflow role/state fences and concurrent cancellation commit', { skip: process.env.SHADOW_PIN_CLEANUP_SQL !== '1', timeout: 60000 }, async () => {
  const name='codex-create-pin-cleanup-test-'+process.pid
  const label='codex.task=create-pin-cleanup-sql'
  const image='public.ecr.aws/supabase/postgres:17.6.1.143'
  const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:15000,stdio:['pipe','pipe','pipe']})
  const before=docker('ps','--format','{{.ID}} {{.Names}}').trim().split('\n').filter(Boolean)
  const out='output/group5-cleanup/sql-'+new Date().toISOString().replace(/[:.]/g,'-')
  mkdirSync(out,{recursive:true})
  let id,created
  const assertOwned=()=>{
    const details=JSON.parse(docker('inspect',name))[0]
    assert.equal(details.Id,id);assert.equal(details.Created,created)
    assert.equal(details.Config.Labels['codex.task'],'create-pin-cleanup-sql')
    assert.equal(details.HostConfig.NetworkMode,'none')
    assert.equal(details.HostConfig.PortBindings && Object.keys(details.HostConfig.PortBindings).length||0,0)
  }
  let sqlSequence=0
  const psql=(sql)=> {
    try { return execFileSync('docker',['exec','-i',name,'psql','-U','supabase_admin','-d','creator_cleanup','-v','ON_ERROR_STOP=1','-X','-qAt'],{input:sql,encoding:'utf8',timeout:20000,stdio:['pipe','pipe','pipe']}) }
    catch(error) {
      const evidence=out+'/sql-error-'+(++sqlSequence)+'.log'
      writeFileSync(evidence,String(error.stdout||'')+'\n'+String(error.stderr||''))
      throw Object.assign(new Error('SQL fixture failed; '+evidence+'\n'+String(error.stderr||'').slice(0,1200)),{stderr:error.stderr,stdout:error.stdout})
    }
  }
  const receipt={databaseOnly:true,physicalBytesProven:false,checks:[],cleanup:false}
  try {
    id=docker('run','--pull','never','--network','none','--name',name,'--label',label,'-e','POSTGRES_PASSWORD=local-fixture-only','-e','PGDATA=/tmp/creator-test-data','-d',image,'postgres','-D','/tmp/creator-test-data','-c',"listen_addresses=",'-c','shared_preload_libraries=').trim()
    created=JSON.parse(docker('inspect',name))[0].Created
    assertOwned()
    writeFileSync(out+'/ownership.json',JSON.stringify({id,name,created,label,network:'none',before},null,2))
    let ready=false
    for(let i=0;i<40;i++){
      try { if (!docker('logs',name).includes('PostgreSQL init process complete')) throw new Error('initializing'); docker('exec',name,'pg_isready','-U','supabase_admin');ready=true;break } catch { await new Promise(r=>setTimeout(r,200)) }
    }
    assert.ok(ready,'owned postgres ready')
    docker('exec',name,'createdb','-U','supabase_admin','creator_cleanup')
    psql(creatorCleanupFixtureSchema())
    const migration=readdirSync('supabase/migrations').find(f=>f.endsWith('_shadow_pin_transient_upload_cleanup.sql'))
    const baseline = process.env.SHADOW_PIN_SQL_PUBLICATION_BASELINE === '1'
    psql(baseline ? execFileSync('git',['show','a768761a500335d3ef9576c9a31d00bc4c339fc2:supabase/migrations/'+migration],{encoding:'utf8'}) : readFileSync('supabase/migrations/'+migration,'utf8'))
    if (!baseline) {
      const result=psql(readFileSync('tests/fixtures/shadowPinTransientCleanup.sql','utf8'))
      writeFileSync(out+'/state-role.log',result)
      assert.match(result,/SQL_STATE_AND_ROLE_ASSERTIONS_PASSED/)
      receipt.checks.push('actual migration state and authenticated role assertions')
    }
    const invariant=psql(readFileSync('tests/fixtures/shadowPinClosedPublication.sql','utf8'))
    writeFileSync(out+'/closed-publication.log',invariant)
    assert.match(invariant,/CLOSED_PUBLICATION_INVARIANT_PASSED/)
    receipt.checks.push('closed active newflow asset cannot publish; existing published idempotence preserved')
    // A Storage statement starts while the old authenticated discard RPC still
    // holds the owner lock. Its post-lock volatile read must see committed abandon.
    const blocker=spawn('docker',['exec','-i',name,'psql','-U','supabase_admin','-d','creator_cleanup','-v','ON_ERROR_STOP=1','-X','-qAt'],{stdio:['pipe','pipe','pipe']})
    let blockedOutput='',blockedError=''
    blocker.stdout.on('data',chunk=>{blockedOutput+=chunk});blocker.stderr.on('data',chunk=>{blockedError+=chunk})
    const done=new Promise((resolve,reject)=>{blocker.on('error',reject);blocker.on('exit',code=>code===0?resolve():reject(new Error(blockedError)))})
    blocker.stdin.end(`begin; select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true); select public.delete_shadow_pin_creator_draft('40000000-0000-4000-8000-000000000005',1); select 'OWNER_LOCK_HELD'; select pg_sleep(1.3); commit;`)
    for(let i=0;i<80 && !blockedOutput.includes('OWNER_LOCK_HELD');i++)await new Promise(r=>setTimeout(r,20))
    assert.match(blockedOutput,/OWNER_LOCK_HELD/)
    const writerSql=`set role authenticated; select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false); insert into storage.objects(bucket_id,name,owner) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000005/transient-v1/50000000-0000-4000-8000-000000000005/original','10000000-0000-4000-8000-000000000001');`
    const start=Date.now();let failure
    try{psql(writerSql)}catch(error){failure=String(error.stderr)}
    await done
    assert.match(failure,/Transient upload reservation is closed/)
    assert.ok(Date.now()-start>700,'writer waited behind the owner transaction')
    assert.equal(psql(`select count(*) from storage.objects where name like '%50000000-0000-4000-8000-000000000005%';`).trim(),'0')
    receipt.checks.push('late authenticated Storage writer waits then sees committed abandonment, no deadlock/no row')
    // Publisher begins before expiry but waits behind the owner/cleanup lock.
    // Its transaction now() still passes the old expiry check after the wait;
    // the committed irreversible closed marker must independently reject publish.
    psql(`insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values('40000000-0000-4000-8000-000000000019','10000000-0000-4000-8000-000000000001','image_upload','transient-v1');
      select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000019',1,'50000000-0000-4000-8000-000000000019','image','image/jpeg',16);
      select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000019','50000000-0000-4000-8000-000000000019','ready');`)
    const cleaner=spawn('docker',['exec','-i',name,'psql','-U','supabase_admin','-d','creator_cleanup','-v','ON_ERROR_STOP=1','-X','-qAt'],{stdio:['pipe','pipe','pipe']})
    let cleanerOutput='',cleanerError=''
    cleaner.stdout.on('data',c=>{cleanerOutput+=c});cleaner.stderr.on('data',c=>{cleanerError+=c})
    const cleaned=new Promise((resolve,reject)=>{cleaner.on('error',reject);cleaner.on('exit',code=>code===0?resolve():reject(new Error(cleanerError)))})
    cleaner.stdin.end(`begin; select private.lock_shadow_pin_creator_owner('40000000-0000-4000-8000-000000000019');
      update public.shadow_pin_creator_drafts set expires_at=clock_timestamp()+interval '1.2 seconds' where id='40000000-0000-4000-8000-000000000019';
      update public.shadow_pin_draft_assets set expires_at=(select expires_at from public.shadow_pin_creator_drafts where id='40000000-0000-4000-8000-000000000019') where id='50000000-0000-4000-8000-000000000019';
      select 'CLEANUP_OWNER_LOCK_HELD';select pg_sleep(1.6);
      select public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000019');commit;`)
    for(let i=0;i<80&&!cleanerOutput.includes('CLEANUP_OWNER_LOCK_HELD');i++)await new Promise(r=>setTimeout(r,20))
    assert.match(cleanerOutput,/CLEANUP_OWNER_LOCK_HELD/)
    let publishFailure
    try { psql(`begin;select now();select private.lock_shadow_pin_creator_owner('40000000-0000-4000-8000-000000000019');
      select case when now()<expires_at then 'OLD_TRANSACTION_EXPIRY_CHECK_TRUE' else 'OLD_TRANSACTION_EXPIRY_CHECK_FALSE' end from public.shadow_pin_creator_drafts where id='40000000-0000-4000-8000-000000000019';
      update public.shadow_pin_creator_drafts set state='published' where id='40000000-0000-4000-8000-000000000019';commit;`) }
    catch(error) {publishFailure=error}
    await cleaned
    assert.match(String(publishFailure?.stderr),/Closed creation asset cannot be published/)
    assert.match(String(publishFailure?.stdout),/OLD_TRANSACTION_EXPIRY_CHECK_TRUE/)
    assert.equal(psql(`select state from public.shadow_pin_creator_drafts where id='40000000-0000-4000-8000-000000000019';`).trim(),'ready')
    receipt.checks.push('pre-expiry publisher waits for cleanup; stale transaction expiry check true but closed-marker publish rejected')
    receipt.passed=true
  } finally {
    if(id){assertOwned();docker('stop','--time','5',name);assertOwned();docker('rm','-v',name)}
    const after=docker('ps','--format','{{.ID}} {{.Names}}').trim().split('\n').filter(Boolean)
    // Other concurrent jobs may start or finish their own containers.
    assert.ok(after.every(row => row.split(' ')[1] !== name),'removed the exact owned fixture container')
    receipt.remainingContainers = after
    receipt.cleanup=true
    writeFileSync(out+'/receipt.json',JSON.stringify(receipt,null,2))
  }
})

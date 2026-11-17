import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { creatorCleanupFixtureSchema } from './helpers/shadowPinCleanupPgFixture.mjs'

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
      throw Object.assign(new Error('SQL fixture failed; '+evidence+'\n'+String(error.stderr||'').slice(0,1200)),{stderr:error.stderr})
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
    psql(readFileSync('supabase/migrations/'+migration,'utf8'))
    const result=psql(readFileSync('tests/fixtures/shadowPinTransientCleanup.sql','utf8'))
    writeFileSync(out+'/state-role.log',result)
    assert.match(result,/SQL_STATE_AND_ROLE_ASSERTIONS_PASSED/)
    receipt.checks.push('actual migration state and authenticated role assertions')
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
    receipt.passed=true
  } finally {
    if(id){assertOwned();docker('stop','--time','5',name);assertOwned();docker('rm','-v',name)}
    const after=docker('ps','--format','{{.ID}} {{.Names}}').trim().split('\n').filter(Boolean)
    assert.deepEqual(after.sort(),before.sort(),'preserved all other running containers')
    receipt.cleanup=true
    writeFileSync(out+'/receipt.json',JSON.stringify(receipt,null,2))
  }
})

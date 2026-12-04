-- Real Postgres state/role tests. Run only in the isolated scaffold created by
-- shadowPinTransientSql.node.test.mjs; never against a linked application DB.
create trigger enforce_shadow_pin_draft_asset_caps before insert on public.shadow_pin_draft_assets
  for each row execute function private.enforce_shadow_pin_draft_asset_caps();
create function pg_temp.check_true(value boolean,label text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'ASSERTION: %',label; end if; end $$;
create function pg_temp.denied(command text,label text) returns void language plpgsql as $$
begin
  begin execute command; exception when others then return; end;
  raise exception 'EXPECTED DENIAL: %',label;
end $$;
-- Definition/entry-order proof includes the two actual finalizers. This minimal
-- scaffold does not claim an end-to-end canonical publication transaction proof.
select pg_temp.check_true((select count(*)=7 and bool_and(prosrc ~* 'begin[[:space:]]+perform (private.lock_shadow_pin_creator_owner|pg_advisory_xact_lock)')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in
  ('create_shadow_pin_creator_draft','update_shadow_pin_creator_draft','delete_shadow_pin_creator_draft',
   'claim_shadow_pin_image_promotion','release_shadow_pin_image_promotion','finalize_shadow_pin_creator_draft','finalize_shadow_pin_creator_bunny_draft')),'all seven actual mutators acquire owner lock at entry');
insert into public.users values('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into public.shadow_pin_categories(id) values('20000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
-- Twenty-five old, untouched drafts do not prevent a bounded new attempt.
insert into public.shadow_pin_creator_drafts(creator_id,source_kind,client_mutation_id)
select '10000000-0000-4000-8000-000000000001','image_upload',md5('legacy-'||i)::uuid from generate_series(1,25) i;
select pg_temp.denied($q$select public.create_shadow_pin_creator_draft(null,'',null,'{}','image_upload',null,'30000000-0000-4000-8000-000000000099')$q$,'legacy cap remains');
select public.create_shadow_pin_transient_draft(null,'',null,'{}','image_upload',null,'30000000-0000-4000-8000-000000000001');
update public.shadow_pin_creator_drafts set id='40000000-0000-4000-8000-000000000001' where client_mutation_id='30000000-0000-4000-8000-000000000001';
select pg_temp.check_true((select creation_workflow='transient-v1' and expires_at<now()+interval '25 hours' from public.shadow_pin_creator_drafts where id='40000000-0000-4000-8000-000000000001'),'new draft enrollment and TTL');
select pg_temp.check_true((select count(*)=25 from public.list_my_shadow_pin_creator_drafts(50)),'legacy restore isolation');
select pg_temp.check_true(public.find_shadow_pin_transient_draft(null,'30000000-0000-4000-8000-000000000001')->'draft'->>'id'='40000000-0000-4000-8000-000000000001','exact mutation reconciliation');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
select pg_temp.check_true(public.find_shadow_pin_transient_draft('40000000-0000-4000-8000-000000000001',null) is null,'cross-owner lookup denied');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select pg_temp.denied($q$select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000001',2,'50000000-0000-4000-8000-000000000001','image')$q$,'cross-owner reservation');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',2,'50000000-0000-4000-8000-000000000001','image','image/jpeg',15);
-- Check actual authenticated namespace guard under the legacy owner policy.
set role authenticated;
insert into storage.objects(bucket_id,name,owner) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/transient-v1/50000000-0000-4000-8000-000000000001/original','10000000-0000-4000-8000-000000000001');
select pg_temp.denied($q$insert into storage.objects(bucket_id,name,owner) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/transient-v1/50000000-0000-4000-8000-000000000001/thumbnail.webp','10000000-0000-4000-8000-000000000001')$q$,'client derivative write');
select pg_temp.denied($q$insert into storage.objects(bucket_id,name,owner) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/transient-v1/50000000-0000-4000-8000-000000000099/original','10000000-0000-4000-8000-000000000001')$q$,'no reservation fallback');
select pg_temp.denied($q$update storage.objects set name='10000000-0000-4000-8000-000000000001/legacy/renamed'$q$,'rename out of guarded namespace');
insert into storage.objects(bucket_id,name,owner) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/legacy/original','10000000-0000-4000-8000-000000000001');
select pg_temp.denied($q$select public.reserve_shadow_pin_transient_asset(null,null,1,null,'image')$q$,'service RPC denied to browser');
reset role;
-- Activation is atomic; terminal and older-generation completion cannot win.
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','ready');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',3,'50000000-0000-4000-8000-000000000002','image','image/jpeg',15);
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','ready');
select pg_temp.denied($q$select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','ready')$q$,'superseded callback');
select pg_temp.check_true((select state='ready' from public.shadow_pin_draft_assets where id='50000000-0000-4000-8000-000000000002'),'losing activation did not supersede current');
select public.delete_shadow_pin_creator_draft('40000000-0000-4000-8000-000000000001',4);
select pg_temp.denied($q$select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','failed')$q$,'late failure after abandonment');
set role authenticated;
select pg_temp.denied($q$insert into storage.objects(bucket_id,name,owner) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/transient-v1/50000000-0000-4000-8000-000000000002/original','10000000-0000-4000-8000-000000000001')$q$,'late original after abandonment');
reset role;
select pg_temp.check_true((select count(*)=2 from public.list_shadow_pin_transient_cleanup(50)),'all abandoned generations selected');
select public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000001');
select public.record_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000001','Storage returned error');
select pg_temp.check_true((select deleted_at is null and original_path is not null and provider_payload->'cleanup_v1'->>'lastError'='Storage returned error' from public.shadow_pin_draft_assets where id='50000000-0000-4000-8000-000000000001'),'failed removal retained identity');
select public.record_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000001',null);
select pg_temp.check_true((select state='deleted' and original_path is not null and provider_payload->'cleanup_v1' ? 'closedAt' from public.shadow_pin_draft_assets where id='50000000-0000-4000-8000-000000000001'),'success retains reconciliation tombstone');
-- Published active video and in-progress encoding cannot be claimed by time.
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,state,creation_workflow) values
 ('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','video_upload','editing','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000003',1,'50000000-0000-4000-8000-000000000003','video');
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000003','processing');
update public.shadow_pin_draft_assets set expires_at=now()-interval '1 second' where id='50000000-0000-4000-8000-000000000003';
select pg_temp.check_true(public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000003') is null,'encoding retained after TTL');
update public.shadow_pin_creator_drafts set state='published' where id='40000000-0000-4000-8000-000000000003';
select pg_temp.check_true(public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000003',true) is null,'published video retained even settled');
select pg_temp.denied($q$select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000003','ready')$q$,'published late callback');
-- A copied inherited marker cannot enroll another identity into the sweep.
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,state) values
 ('40000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','image_upload','abandoned');
insert into public.shadow_pin_draft_assets(id,draft_id,creator_id,asset_kind,provider,state,provider_payload)
select '50000000-0000-4000-8000-000000000004','40000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','image','shadow_pin_storage','ready',provider_payload from public.shadow_pin_draft_assets where id='50000000-0000-4000-8000-000000000001';
select pg_temp.check_true(public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000004') is null,'inherited copied marker excluded');
-- Hold a fresh live namespace for the two-session cancellation commit test.
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values
 ('40000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','image_upload','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000005',1,'50000000-0000-4000-8000-000000000005','image','image/jpeg',15);
-- Same-asset workers are single flight; an expired worker cannot mutate a
-- newer worker's ready output or a promotion with a different lease token.
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values
 ('40000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000001','image_upload','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000006',1,'50000000-0000-4000-8000-000000000006','image','image/jpeg',15);
create temp table worker_tokens(old_token uuid,new_token uuid);
insert into worker_tokens(old_token) select public.claim_shadow_pin_creator_processing('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006');
select pg_temp.denied($q$select public.claim_shadow_pin_creator_processing('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006')$q$,'duplicate same-asset worker');
select pg_temp.denied($q$select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006','ready')$q$,'worker result without token');
update public.shadow_pin_draft_assets set provider_payload=jsonb_set(provider_payload,'{processing_v1,expiresAt}',to_jsonb((now()-interval '1 second')::text)) where id='50000000-0000-4000-8000-000000000006';
update worker_tokens set new_token=public.claim_shadow_pin_creator_processing('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006');
select pg_temp.denied(format($q$select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006','failed','{}',true,'%s')$q$,old_token),'stale worker cannot fail new lease') from worker_tokens;
grant select on worker_tokens to service_role;
set role service_role;
select pg_temp.denied(format($q$insert into storage.objects(bucket_id,name,user_metadata) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000006/transient-v1/50000000-0000-4000-8000-000000000006/thumbnail.webp','{"creatorWorkerToken":"%s"}')$q$,old_token),'stale service derivative metadata denied') from worker_tokens;
insert into storage.objects(bucket_id,name,user_metadata) select 'shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000006/transient-v1/50000000-0000-4000-8000-000000000006/thumbnail.webp',jsonb_build_object('creatorWorkerToken',new_token) from worker_tokens;
reset role;
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006','ready','{}',true,new_token) from worker_tokens;
set role service_role;
select pg_temp.denied(format($q$insert into storage.objects(bucket_id,name,user_metadata) values('shadow-pin-drafts','10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000006/transient-v1/50000000-0000-4000-8000-000000000006/medium.webp','{"creatorWorkerToken":"%s"}')$q$,new_token),'late metadata after worker ready denied') from worker_tokens;
reset role;
select public.claim_shadow_pin_image_promotion('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000006',2,'50000000-0000-4000-8000-000000000006','60000000-0000-4000-8000-000000000006',180);
select pg_temp.denied($q$select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006','failed')$q$,'unrelated late failure cannot alter live promotion');
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000006','publish_ready','{"final_image_url":"https://fixture.invalid/original","final_image_path":"public/exact"}',true,null,'60000000-0000-4000-8000-000000000006');
-- Fairness: more than a page of held videos cannot block the image lane. Held
-- provider rows are deferred, allowing the following eligible row next time.
do $$ declare n int; d uuid; a uuid; begin
 for n in 10..39 loop
  d:=md5('held-draft-'||n)::uuid; a:=md5('held-asset-'||n)::uuid;
  insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,state,creation_workflow)
    values(d,'10000000-0000-4000-8000-000000000002','video_upload','abandoned','transient-v1');
  insert into public.shadow_pin_draft_assets(id,draft_id,creator_id,asset_kind,provider,state,provider_payload)
    values(a,d,'10000000-0000-4000-8000-000000000002','video','bunny_stream','processing',jsonb_build_object('cleanup_v1',jsonb_build_object(
      'version','transient-v1','assetId',a,'draftId',d,'ownerId','10000000-0000-4000-8000-000000000002','nextAttemptAt',now()-interval '1 hour')));
 end loop;
end $$;
select pg_temp.check_true(not exists(select 1 from public.list_shadow_pin_transient_cleanup(25,'images') where provider<>'shadow_pin_storage'),'provider-scoped selection cannot be video-starved');
select public.record_shadow_pin_transient_cleanup(id,'Held: encoding') from public.list_shadow_pin_transient_cleanup(25,'videos');
select pg_temp.check_true((select count(*)<=5 from public.list_shadow_pin_transient_cleanup(25,'videos')),'held prefix backoff advances bounded page');
-- Symmetric draft quota: 24 historical legacy + many transient still allows
-- the 25th legacy; the 26th remains blocked. Existing new attempt replays at cap.
delete from public.shadow_pin_creator_drafts where client_mutation_id=md5('legacy-25')::uuid;
select public.create_shadow_pin_creator_draft(null,'',null,'{}','image_upload',null,'30000000-0000-4000-8000-000000000099');
select pg_temp.denied($q$select public.create_shadow_pin_creator_draft(null,'',null,'{}','image_upload',null,'30000000-0000-4000-8000-000000000098')$q$,'legacy limit remains 25 without transient charging');
-- Asset cap isolation in BOTH directions. Fill the legacy lane to exactly40
-- while transient assets already exist, then reserve new media without charging
-- those old retained assets. The 41st legacy asset is still refused.
update public.shadow_pin_draft_assets set state='superseded' where id='50000000-0000-4000-8000-000000000004';
do $$ declare n int; d uuid; a uuid; begin
 for n in 1..40 loop
  select id into d from public.shadow_pin_creator_drafts where creation_workflow is null and state='editing'
    and creator_id='10000000-0000-4000-8000-000000000001' order by id offset ((n-1)/4) limit 1;
  a:=md5('legacy-asset-'||n)::uuid;
  insert into public.shadow_pin_draft_assets(id,draft_id,creator_id,generation,asset_kind,provider)
    values(a,d,'10000000-0000-4000-8000-000000000001',((n-1)%4)+1,'image','shadow_pin_storage');
 end loop;
end $$;
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values
 ('40000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000001','image_upload','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000007',1,'50000000-0000-4000-8000-000000000007','image','image/jpeg',15);
select pg_temp.denied(format($q$insert into public.shadow_pin_draft_assets(draft_id,creator_id,asset_kind,provider) values('%s','10000000-0000-4000-8000-000000000001','image','shadow_pin_storage')$q$,(select id from public.shadow_pin_creator_drafts where creation_workflow is null order by id offset 15 limit 1)),'legacy asset41 remains blocked');
-- Fill transient draft quota by direct fixture setup, then prove exact retry
-- works at the cap while an eleventh genuinely new attempt is refused.
do $$ declare n int:=0; begin
 while (select count(*) from public.shadow_pin_creator_drafts where creator_id='10000000-0000-4000-8000-000000000001' and creation_workflow='transient-v1' and state not in ('published','abandoned') and expires_at>now())<10 loop
  insert into public.shadow_pin_creator_drafts(creator_id,source_kind,creation_workflow) values('10000000-0000-4000-8000-000000000001','image_upload','transient-v1');
 end loop;
end $$;
select pg_temp.check_true(public.create_shadow_pin_transient_draft(null,'',null,'{}','image_upload',null,'30000000-0000-4000-8000-000000000001')->'draft'->>'state'='abandoned','at-cap exact attempt replay retains terminal receipt');
select pg_temp.denied($q$select public.create_shadow_pin_transient_draft(null,'',null,'{}','image_upload',null,'30000000-0000-4000-8000-000000000097')$q$,'newflow cap10 enforced');
-- Server-issued exact native TUS receipt is single-flight, immutable and can
-- reconcile a late known response after cancellation without reactivation.
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values
 ('40000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000001','video_upload','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000009',1,'50000000-0000-4000-8000-000000000009','video');
insert into private.bunny_media_assets(source_type,source_id,owner_id,asset_id) values('shadow_pin_draft_asset','50000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000009');
select public.record_shadow_pin_transient_provider('50000000-0000-4000-8000-000000000009','70000000-0000-4000-8000-000000000009','{"bunny_stream":{"fileSize":16}}');
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000009','50000000-0000-4000-8000-000000000009','uploading','{"size_bytes":16}');
select public.claim_shadow_pin_transient_tus('50000000-0000-4000-8000-000000000009','80000000-0000-4000-8000-000000000009','123',16);
select pg_temp.denied($q$select public.claim_shadow_pin_transient_tus('50000000-0000-4000-8000-000000000009','80000000-0000-4000-8000-000000000099','123',16)$q$,'unknown TUS POST cannot be retried');
select pg_temp.denied($q$select public.record_shadow_pin_transient_tus('50000000-0000-4000-8000-000000000009','80000000-0000-4000-8000-000000000009','https://untrusted.invalid/tus/other')$q$,'wrong TUS Location');
select public.delete_shadow_pin_creator_draft('40000000-0000-4000-8000-000000000009',2);
select public.record_shadow_pin_transient_tus('50000000-0000-4000-8000-000000000009','80000000-0000-4000-8000-000000000009','https://video.bunnycdn.com/tusupload/fixture-known-resource');
select pg_temp.check_true((select state='abandoned' from public.shadow_pin_creator_drafts where id='40000000-0000-4000-8000-000000000009'),'late TUS receipt cannot reactivate abandoned draft');
select pg_temp.denied($q$select public.record_shadow_pin_transient_tus('50000000-0000-4000-8000-000000000009','80000000-0000-4000-8000-000000000009','https://video.bunnycdn.com/tusupload/another-resource')$q$,'known TUS URL immutable');
select pg_temp.denied($q$select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000009','50000000-0000-4000-8000-000000000009','ready')$q$,'late native callback after cancellation');
-- Closed marker alone prevents acquiring a first TUS intent after sealing.
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values
 ('40000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000001','video_upload','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000010',1,'50000000-0000-4000-8000-000000000010','video');
insert into private.bunny_media_assets(source_type,source_id,owner_id,asset_id) values('shadow_pin_draft_asset','50000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000010');
select public.record_shadow_pin_transient_provider('50000000-0000-4000-8000-000000000010','70000000-0000-4000-8000-000000000010','{"bunny_stream":{"fileSize":16}}');
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000010','50000000-0000-4000-8000-000000000010','uploading','{"size_bytes":16}');
update public.shadow_pin_draft_assets set expires_at=now()-interval '1 second' where id='50000000-0000-4000-8000-000000000010';
select public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000010',false,true);
update public.shadow_pin_draft_assets set expires_at=now()+interval '1 day' where id='50000000-0000-4000-8000-000000000010';
select pg_temp.denied($q$select public.claim_shadow_pin_transient_tus('50000000-0000-4000-8000-000000000010','80000000-0000-4000-8000-000000000010','123',16)$q$,'sealed no-intent video cannot start a TUS POST');
select pg_temp.check_true((select not (provider_payload ? 'tus_v1') from public.shadow_pin_draft_assets where id='50000000-0000-4000-8000-000000000010'),'sealed known GUID remains provably no TUS intent');
select 'SQL_STATE_AND_ROLE_ASSERTIONS_PASSED';

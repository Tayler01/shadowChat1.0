-- Actual trigger invariant, not a claim of full canonical finalizer integration.
-- The baseline a768 trigger permits this publish; corrected trigger rejects it.
create or replace function pg_temp.expect_closed_publish_denial(command text) returns void language plpgsql as $$
begin
  begin execute command; exception when others then
    if sqlerrm='Closed creation asset cannot be published' then return; end if;
    raise exception 'Unexpected publication failure: %',sqlerrm;
  end;
  raise exception 'BASELINE ADMITTED CLOSED ASSET PUBLICATION';
end $$;
insert into public.users values('10000000-0000-4000-8000-000000000001') on conflict do nothing;
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values
 ('40000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000001','image_upload','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000008',1,'50000000-0000-4000-8000-000000000008','image','image/jpeg',16);
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000008','50000000-0000-4000-8000-000000000008','ready');
update public.shadow_pin_draft_assets set expires_at=now()-interval '1 second' where id='50000000-0000-4000-8000-000000000008';
select public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000008');
select pg_temp.expect_closed_publish_denial($q$update public.shadow_pin_creator_drafts set state='published' where id='40000000-0000-4000-8000-000000000008'$q$);
-- A live unrelated active image can publish, and its idempotent published state
-- remains valid after private staging is closed by later cleanup.
insert into public.shadow_pin_creator_drafts(id,creator_id,source_kind,creation_workflow) values
 ('40000000-0000-4000-8000-000000000018','10000000-0000-4000-8000-000000000001','image_upload','transient-v1');
select public.reserve_shadow_pin_transient_asset('10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000018',1,'50000000-0000-4000-8000-000000000018','image','image/jpeg',16);
select public.transition_shadow_pin_creator_asset('40000000-0000-4000-8000-000000000018','50000000-0000-4000-8000-000000000018','ready');
update public.shadow_pin_creator_drafts set state='published' where id='40000000-0000-4000-8000-000000000018';
select public.claim_shadow_pin_transient_cleanup('50000000-0000-4000-8000-000000000018');
update public.shadow_pin_creator_drafts set state='published' where id='40000000-0000-4000-8000-000000000018';
select 'CLOSED_PUBLICATION_INVARIANT_PASSED';

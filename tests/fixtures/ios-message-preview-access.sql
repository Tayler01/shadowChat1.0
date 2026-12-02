-- Disposable local PostgreSQL only. Rollback removes all generated records.
begin;
set local session_replication_role=replica;
do $test$
declare
  recipient uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); install uuid:=gen_random_uuid();
  generation uuid:=gen_random_uuid(); event uuid:=gen_random_uuid(); msg uuid:=gen_random_uuid();
  kind text; source_text text; expected text; surface text;
  room uuid:=gen_random_uuid(); outbox uuid:=gen_random_uuid(); actual text;
begin
  insert into auth.users(id) values(recipient),(actor);
  insert into public.users(id) values(recipient),(actor);
  insert into public.notification_preferences(user_id) values(recipient);
  insert into public.notification_installations(id,user_id,installation_key,platform,environment,app_id,build_number,community_scope_version,rich_notification_version)
    values(install,recipient,generation,'ios','production','test.fixture','44',1,1);
  insert into private.notification_installation_credentials(installation_id,user_id,credential_hash) values(install,recipient,repeat('a',64));
  insert into private.notification_native_tokens(installation_id,user_id,environment,provider,token,token_hash)
    values(install,recipient,'production','expo','ExpoPushToken[fictional-fixture]',repeat('b',64));
  insert into public.messages(id,user_id,content) values(msg,actor,repeat('地',3500));
  insert into public.notification_events(id,user_id,type,entity_id,message_id,actor_id,dedupe_key)
    values(event,recipient,'group_message',msg,msg,actor,event::text);
  insert into public.notification_outbox_v2(id,user_id,event_id,expires_at,lease_expires_at,delivery_mode,status)
    values(outbox,recipient,event,now()+interval '90 seconds',now()+interval '60 seconds','active','processing');
  insert into public.notification_delivery_targets_v2(outbox_id,event_id,installation_id,transport,status)
    values(outbox,event,install,'expo','pending');
  actual:=public.get_ios_notification_message_text_v1(recipient,install,generation,event,false);
  assert actual=repeat('地',3500) and actual is not null,'full group';
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is null,'unaccepted';
  update public.notification_delivery_targets_v2 set status='accepted' where event_id=event;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is not distinct from actual,'read accepted';
  update public.notification_installations set build_number='42' where id=install;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is null,'pre-rich build';
  update public.notification_installations set build_number='43', rich_notification_version=null where id=install;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is null,'missing rich capability';
  update public.notification_installations set rich_notification_version=1 where id=install;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is not distinct from actual,'reused build 43 registration';
  assert public.get_ios_notification_message_text_v1(recipient,install,gen_random_uuid(),event,true) is null,'wrong generation';
  update public.notification_delivery_targets_v2 set created_at=now()-interval '8 days' where event_id=event;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is null,'stale';
  update public.notification_delivery_targets_v2 set status='pending',created_at=now() where event_id=event;
  update public.notification_preferences set notification_preview_mode='sender_only' where user_id=recipient;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is null,'sender-only text';
  assert public.ios_notification_sender_visible_v1(recipient,install,generation,event),'sender-only identity';
  update public.notification_preferences set notification_preview_mode='private' where user_id=recipient;
  assert not public.ios_notification_sender_visible_v1(recipient,install,generation,event),'private identity';
  update public.notification_preferences set notification_preview_mode='full' where user_id=recipient;
  insert into public.dm_conversations(id,participants) values(room,array[least(recipient,actor),greatest(recipient,actor)]);
  insert into public.dm_messages(id,sender_id,conversation_id,content) values(msg,actor,room,'Current edited DM');
  update public.notification_events set type='dm_message',message_id=null,dm_message_id=msg,conversation_id=room where id=event;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is not distinct from 'Current edited DM','dm';
  foreach surface in array array['dm_message','group_message'] loop
    update public.notification_events set type=surface, message_id=case when surface='group_message' then msg end,
      dm_message_id=case when surface='dm_message' then msg end, conversation_id=case when surface='dm_message' then room end where id=event;
    for kind,source_text,expected in values
      ('image',' 海辺の猫 🌺 ','海辺の猫 🌺'), ('image','https://storage.invalid/private.jpg','Sent an image'),
      ('image','{"url":"https://storage.invalid/private.jpg"}','Sent an image'),('image','','Sent an image'),
      ('image','Our cat https://storage.invalid/private.jpg','Our cat'),
      ('video','{"name":"private.mov","caption":"On the dock 🌊"}','On the dock 🌊'),
      ('video','{"name":"private.mov"}','Sent a video'), ('video','{malformed','Sent a video'),
      ('file','{"name":"report.pdf","caption":"First draft"}','First draft'),
      ('file','{"caption":{"path":"secret"}}','Sent a file'),('file','chat-uploads/private.pdf','Sent a file'),
      ('file','{"caption":"chat-uploads/secret.pdf"}','Sent a file'),
      ('audio','https://storage.invalid/secret.m4a','Sent a voice message')
    loop
      if surface='group_message' then update public.messages set message_type=kind,content=source_text where id=msg;
      else update public.dm_messages set message_type=kind,content=source_text where id=msg; end if;
      update public.notification_delivery_targets_v2 set status='pending' where event_id=event;
      assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is not distinct from expected,'compact caption '||kind;
      update public.notification_delivery_targets_v2 set status='delivered' where event_id=event;
      assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is not distinct from expected,'expanded caption '||kind;
      update public.notification_preferences set notification_preview_mode='private' where user_id=recipient;
      assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,true) is null,'expanded OFF';
      update public.notification_delivery_targets_v2 set status='pending' where event_id=event;
      assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is null,'compact OFF';
      update public.notification_preferences set notification_preview_mode='full' where user_id=recipient;
    end loop;
  end loop;
  update public.notification_events set type='dm_message',message_id=null,dm_message_id=msg,conversation_id=room where id=event;
  update public.notification_delivery_targets_v2 set status='pending' where event_id=event;
  update public.dm_conversations set participants=array(select u from unnest(array[actor,gen_random_uuid()]) u order by u) where id=room;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is null,'removed participant';
  update public.dm_conversations set participants=array[least(recipient,actor),greatest(recipient,actor)] where id=room;
  insert into public.user_blocks(blocker_id,blocked_id) values(actor,recipient);
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is null,'reciprocal block';
  delete from public.user_blocks where blocker_id=actor and blocked_id=recipient;
  update public.notification_installations set revoked_at=now() where id=install;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is null,'revoked';
  update public.notification_installations set revoked_at=null where id=install;
  delete from public.dm_messages where id=msg;
  assert public.get_ios_notification_message_text_v1(recipient,install,generation,event,false) is null,'deleted message';
end
$test$;
rollback;

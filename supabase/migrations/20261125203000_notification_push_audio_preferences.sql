begin;

-- Keep the existing audible push behavior until the member changes it.
-- Foreground app cues have their own, already persisted preference.
alter table public.notification_preferences
  add column notification_push_sounds_enabled boolean not null default true,
  add column notification_push_vibration_enabled boolean not null default true;

-- Workers recheck the parent's updated_at before sending. Include a saved
-- event/category sound change in that check, even when no master toggle changed.
create function private.touch_notification_audio_policy_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op <> 'INSERT' then
    update public.notification_preferences set updated_at=clock_timestamp() where user_id=old.user_id;
  end if;
  if tg_op='INSERT' or (tg_op='UPDATE' and new.user_id<>old.user_id) then
    update public.notification_preferences set updated_at=clock_timestamp() where user_id=new.user_id;
  end if;
  return null;
end;
$$;

revoke all on function private.touch_notification_audio_policy_v1() from public,anon,authenticated,service_role;
create trigger touch_notification_audio_event_policy after insert or update or delete
on public.notification_event_presentation_preferences for each row execute function private.touch_notification_audio_policy_v1();
create trigger touch_notification_audio_category_policy after insert or update or delete
on public.notification_category_presentation_preferences for each row execute function private.touch_notification_audio_policy_v1();

commit;

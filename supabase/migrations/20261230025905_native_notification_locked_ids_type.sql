-- Forward-only fix for plpgsql_check 42804. Keep the existing implementation,
-- settings and grants on the service-only native notification reservation.
begin;
do $fix$
declare
  routine constant regprocedure := 'public.begin_native_notification_submissions_v1(uuid,uuid,jsonb)'::regprocedure;
  original constant text := $old$locked_ids uuid[] := '{}';$old$;
  corrected constant text := 'locked_ids uuid[] := array[]::uuid[];';
  body text;
  definition text;
begin
  select prosrc, pg_get_functiondef(oid) into strict body, definition
    from pg_proc where oid = routine;
  -- Both hosted copies have CRLF. Match the exact 20261125161000 body
  -- after normalizing newlines and fail closed on any other change.
  if encode(sha256(convert_to(replace(body, E'\r\n', E'\n'), 'UTF8')), 'hex') <>
     '6ece57b003f9982af1cf63c256d0cbb9c0dc54bb9cedf01c3513abdf3901c675'
     or position(original in body) = 0 then
    raise exception 'Unrecognized native notification reservation function';
  end if;
  execute replace(definition, original, corrected);
end
$fix$;
commit;

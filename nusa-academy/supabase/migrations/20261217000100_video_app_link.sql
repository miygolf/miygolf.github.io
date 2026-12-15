-- =============================================================================
-- Link to an outside swing-video app (for example CoachNow or Skillest).
-- When the academy sets a link, coaches, students and parents get a menu tab
-- that opens it. The app's own video upload stays as it is.
-- =============================================================================

insert into public.system_settings (key, value, description, is_public) values
  ('videos.app_name', '""', 'Name of the outside video app shown in the menu (for example CoachNow). Empty: no tab.', true),
  ('videos.app_url',  '""', 'Link the menu tab opens (https://…). Empty: no tab.', true)
on conflict (key) do nothing;

-- The link is shown to every coach, student and parent, so only a plain
-- https:// address (or nothing) is accepted, and the name stays short.
alter table public.system_settings
  add constraint system_settings_video_app_url check (
    key <> 'videos.app_url'
    or value = '""'::jsonb
    or (jsonb_typeof(value) = 'string' and value #>> '{}' ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]{2,5})?(/[^\s"<>\\]*)?$' and length(value #>> '{}') <= 300)
  ),
  add constraint system_settings_video_app_name check (
    key <> 'videos.app_name'
    or (jsonb_typeof(value) = 'string' and length(value #>> '{}') <= 30)
  );

-- Settings may not be emptied, except these two: empty means "no tab".
create or replace function app_private.guard_system_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(new.value) is distinct from jsonb_typeof(old.value) then
    raise exception 'Setting % must stay a %', old.key, jsonb_typeof(old.value)
      using errcode = 'P0001', hint = 'SETTING_TYPE';
  end if;
  if jsonb_typeof(new.value) = 'number' and (new.value)::numeric < 0 then
    raise exception 'Setting % cannot be negative', old.key using errcode = 'P0001', hint = 'SETTING_RANGE';
  end if;
  if jsonb_typeof(new.value) = 'string' and char_length(new.value #>> '{}') = 0
     and old.key not in ('videos.app_name', 'videos.app_url') then
    raise exception 'Setting % cannot be empty', old.key using errcode = 'P0001', hint = 'SETTING_RANGE';
  end if;
  new.updated_by := auth.uid();
  return new;
end;
$$;

notify pgrst, 'reload schema';

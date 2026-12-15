-- =============================================================================
-- Outside video app link: public to signed-in people, https only.
-- People from suite 10: …01 Ada (Super Admin), …06 Siti (adult student).
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

begin;
select tests.login('a0000000-0000-0000-0000-000000000006');  -- Siti
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.system_settings where key in ('videos.app_name', 'videos.app_url') and value = '""') = 2,
    'students read both settings, empty by default');
end $$;
do $$ declare n int; begin
  with u as (update public.system_settings set value = '"https://evil.example.com"' where key = 'videos.app_url' returning 1)
  select count(*) into n from u;
  perform tests.assert(n = 0, 'students cannot change the link');
end $$;
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
set local role authenticated;
update public.system_settings set value = '"CoachNow"' where key = 'videos.app_name';
update public.system_settings set value = '"https://app.coachnow.io/"' where key = 'videos.app_url';
do $$ begin
  perform tests.assert((select value #>> '{}' from public.system_settings where key = 'videos.app_url') = 'https://app.coachnow.io/', 'the Super Admin sets an https link');
end $$;
select tests.expect_fail($$update public.system_settings set value = '"javascript:alert(1)"' where key = 'videos.app_url'$$, '23514', 'a script link is refused');
select tests.expect_fail($$update public.system_settings set value = '"http://coachnow.io"' where key = 'videos.app_url'$$, '23514', 'a plain http link is refused');
select tests.expect_fail($$update public.system_settings set value = '"https://coach now.io"' where key = 'videos.app_url'$$, '23514', 'a link with a space is refused');
select tests.expect_fail($$update public.system_settings set value = to_jsonb(repeat('x', 31)) where key = 'videos.app_name'$$, '23514', 'a long name is refused');
update public.system_settings set value = '""' where key = 'videos.app_url';
update public.system_settings set value = '""' where key = 'videos.app_name';
do $$ begin
  perform tests.assert((select count(*) from public.system_settings where key in ('videos.app_name', 'videos.app_url') and value = '""') = 2,
    'emptying both removes the tab');
end $$;
select tests.expect_fail($$update public.system_settings set value = '""' where key = 'academy.name'$$, 'SETTING_RANGE', 'other settings still cannot be emptied');
commit;

select 'video app link suite passed' as result;

-- =============================================================================
-- Public website: who may switch things on, what visitors' queries return, and
-- that signed-out and signed-in people cannot call the web server's functions.
-- People from suite 10: …01 Ada (Super Admin), …03 Coach Aiman, …04 Coach Bella,
-- …05 Sam (student).
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

do $$ begin
  perform tests.assert(not exists (select 1 from public.coaches where show_on_website), 'no coach is on the website until someone says so');
  perform tests.assert(not has_function_privilege('anon', 'public.website_free_times(uuid,date,date,uuid,uuid)', 'execute'), 'signed-out API callers cannot ask for times');
  perform tests.assert(not has_function_privilege('authenticated', 'public.website_free_times(uuid,date,date,uuid,uuid)', 'execute'), 'nor can signed-in people');
  perform tests.assert(not has_function_privilege('anon', 'public.website_package_prices()', 'execute'), 'nor for package prices');
  perform tests.assert(has_function_privilege('service_role', 'public.website_free_times(uuid,date,date,uuid,uuid)', 'execute'), 'the web server can');
  perform tests.assert(not has_function_privilege('anon', 'public.get_available_slots(uuid,uuid,uuid,date,date)', 'execute'), 'get_available_slots is still for signed-in people only');
end $$;
select tests.expect_fail($$select * from public.get_available_slots(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), current_date, current_date)$$, '42501', 'and still refuses a caller without a user');

-- A coach may not put themselves (or anyone) on the website, nor point the photo elsewhere.
begin;
select tests.login('a0000000-0000-0000-0000-000000000003');
set local role authenticated;
select tests.expect_fail($$update public.coaches set show_on_website = true where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '42501', 'a coach cannot put themselves on the website');
select tests.expect_fail($$select public.set_website_visibility('coaches', (select id from public.coaches limit 1), true)$$, '42501', 'nor through the switch');
select tests.expect_fail($$update public.coaches set photo_path = 'https://evil.example.com/x.jpg' where profile_id = 'a0000000-0000-0000-0000-000000000003'$$, '23514', 'a photo must be a file in the coach''s own folder');
select tests.expect_fail($$select public.set_coach_photo((select id from public.coaches limit 1), null)$$, '42501', 'a coach cannot use the staff photo function');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
select tests.expect_fail($$select public.set_website_visibility('packages', gen_random_uuid(), false)$$, '42501', 'a student cannot change the website');
commit;

-- Staff switch coaches on, set links, and only safe links are accepted.
begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
select public.set_website_visibility('coaches', (select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000003'), true);
do $$ begin
  perform tests.assert((select count(*) from public.coaches where show_on_website) = 1, 'staff put one coach on the website');
end $$;
select tests.expect_fail($$select public.set_website_visibility('profiles', gen_random_uuid(), true)$$, '22023', 'only the four website lists have a switch');
select tests.expect_fail($$select public.set_website_visibility('coaches', gen_random_uuid(), true)$$, 'P0002', 'an unknown coach is reported');
update public.system_settings set value = '"60123456789"' where key = 'website.whatsapp';
update public.system_settings set value = '""' where key = 'website.whatsapp';
select tests.expect_fail($$update public.system_settings set value = '"012-345 6789"' where key = 'website.whatsapp'$$, '23514', 'WhatsApp needs digits with the country code');
select tests.expect_fail($$update public.system_settings set value = '"javascript:alert(1)"' where key = 'website.instagram'$$, '23514', 'a script link is refused');
select tests.expect_fail($$update public.system_settings set value = '""' where key = 'academy.name'$$, 'P0001', 'other settings still cannot be emptied');
do $$
declare c uuid := (select id from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000003');
begin
  perform public.set_coach_photo(c, c || '/photo-1.webp');
  perform tests.assert(public.set_coach_photo(c, null) = c || '/photo-1.webp', 'changing the photo returns the old file');
end $$;
select tests.expect_fail($$select public.set_coach_photo((select id from public.coaches limit 1), '../x.jpg')$$, '22023', 'a photo path outside the folder is refused');
commit;

-- The website sees exactly the times the booking page would offer, for shown coaches only.
begin;
do $$
declare
  c uuid; c2 uuid; l uuid; p uuid;
  d date := (now() at time zone 'Asia/Kuala_Lumpur')::date + 5;
  web jsonb; app timestamptz[];
begin
  select id into c from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000003';
  select id into c2 from public.coaches where profile_id = 'a0000000-0000-0000-0000-000000000004';
  insert into public.locations (name, slug, address_line1, city, state) values ('Web Range', 'web-range', '1 Road', 'Shah Alam', 'Selangor') returning id into l;
  insert into public.location_operating_hours (location_id, weekday, opens_at, closes_at) select l, w, '07:00', '22:00' from generate_series(0, 6) w;
  insert into public.programmes (name, slug, category, base_price_myr) values ('Web Lesson', 'web-lesson', 'private', 200) returning id into p;
  insert into public.programme_locations (programme_id, location_id) values (p, l);
  insert into public.coach_locations (coach_id, location_id) values (c, l), (c2, l);
  insert into public.coach_availability (coach_id, location_id, weekday, start_time, end_time)
    select x, l, extract(dow from d), '20:00', '22:00' from unnest(array[c, c2]) x;

  web := public.website_free_times(p, d, d);
  select array_agg(starts_at order by starts_at) into app from app_private.free_slots(c, l, p, d, d, false);
  perform tests.assert(array_length(app, 1) >= 1, 'the coach has free times that day');
  perform tests.assert(jsonb_array_length(web) = array_length(app, 1), 'the website shows the same times as the booking page');
  perform tests.assert(not exists (select 1 from jsonb_array_elements(web) e where e ->> 'c' = c2::text), 'and nothing for a coach who is not on the website');
  perform tests.assert((select array_agg(k order by k) from jsonb_object_keys(web -> 0) k) = array['auto', 'c', 'l', 'left', 't'], 'and no other detail');

  update public.locations set show_on_website = false where id = l;
  perform tests.assert(public.website_free_times(p, d, d) = '[]'::jsonb, 'a hidden location shows no times');
  update public.locations set show_on_website = true where id = l;
  update public.programmes set show_on_website = false where id = p;
  perform tests.assert(public.website_free_times(p, d, d) = '[]'::jsonb, 'a hidden lesson shows no times');
end $$;
select tests.expect_fail($$select public.website_free_times(gen_random_uuid(), current_date, current_date + 30)$$, '22023', 'at most two weeks at a time');
rollback;

update public.coaches set show_on_website = false;

-- Phase 12: Google Calendar busy times keep slots from being booked.
\set coach '''00000000-0000-0000-0000-0000000000c1'''
\set coach2 '''00000000-0000-0000-0000-0000000000c2'''
\set alice '''00000000-0000-0000-0000-00000000a11c'''
\set bob '''00000000-0000-0000-0000-0000000000b0'''
\set url '''https://calendar.google.com/calendar/ical/iqbal%40example.com/private-abc123DEF456/basic.ics'''
\set url2 '''https://calendar.google.com/calendar/ical/iqbal%40example.com/private-zzz999/basic.ics'''

create function test.slot(p_days int, p_hhmm text) returns timestamptz language sql stable as $$
  select ((now() at time zone 'Asia/Kuala_Lumpur')::date + p_days + p_hhmm::time) at time zone 'Asia/Kuala_Lumpur'
$$;
create function test.day(p_days int) returns date language sql stable as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date + p_days
$$;
-- one busy interval as the Edge Function would send it
create function test.busy(p_from timestamptz, p_to timestamptz) returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object('s', p_from, 'e', p_to))
$$;

insert into public.coach_links (coach_id, student_id, status) values (:coach, :alice, 'approved'), (:coach, :bob, 'approved');
begin;
select test.as_user(:coach);
insert into public.booking_settings (coach_id) values (:coach);
insert into public.coach_availability (weekday, start_time, end_time, location)
  select d, '09:00', '12:00', 'Range A' from generate_series(0, 6) d;
commit;

-- 1. Only Google Calendar links are accepted, and only the coach can see or change their own row.
begin;
select test.as_user(:coach);
select test.throws('plain http link is refused', $$insert into public.coach_calendar (coach_id, ical_url) values ('00000000-0000-0000-0000-0000000000c1', 'http://calendar.google.com/calendar/ical/a%40b.com/private-abc/basic.ics')$$);
select test.throws('another host is refused', $$insert into public.coach_calendar (coach_id, ical_url) values ('00000000-0000-0000-0000-0000000000c1', 'https://example.com/calendar/ical/a%40b.com/private-abc/basic.ics')$$);
select test.throws('look-alike host is refused', $$insert into public.coach_calendar (coach_id, ical_url) values ('00000000-0000-0000-0000-0000000000c1', 'https://calendar.google.com.evil.com/calendar/ical/a%40b.com/private-abc/basic.ics')$$);
select test.throws('a link with a query string is refused', $$insert into public.coach_calendar (coach_id, ical_url) values ('00000000-0000-0000-0000-0000000000c1', 'https://calendar.google.com/calendar/ical/a%40b.com/private-abc/basic.ics?x=1')$$);
select test.throws('a link with spaces is refused', $$insert into public.coach_calendar (coach_id, ical_url) values ('00000000-0000-0000-0000-0000000000c1', 'https://calendar.google.com/calendar/ical/a b/private-abc/basic.ics')$$);
select test.throws('coach cannot save a link for someone else', $$insert into public.coach_calendar (coach_id, ical_url) values ('00000000-0000-0000-0000-0000000000c2', 'https://calendar.google.com/calendar/ical/a%40b.com/private-abc/basic.ics')$$);
insert into public.coach_calendar (coach_id, ical_url) values (:coach, :url);
select test.eq('coach reads own row', (select count(*) from public.coach_calendar), 1::bigint);
commit;

begin;
select test.as_user(:alice);
select test.eq('student cannot read the coach''s calendar link', (select count(*) from public.coach_calendar), 0::bigint);
select test.throws('student cannot read busy times', $$select * from public.calendar_busy$$, '42501');
select test.throws('student cannot write busy times', format($$insert into public.calendar_busy (coach_id, starts_at, ends_at) values (%L, now(), now() + interval '1 hour')$$, :coach), '42501');
select test.throws('student cannot run calendar_claim', format($$select * from public.calendar_claim(%L, interval '5 minutes')$$, :coach), '42501');
select test.throws('student cannot run calendar_apply', format($$select public.calendar_apply(%L, %L, '[]', null)$$, :coach, 'x'), '42501');
commit;
begin;
select test.as_anon();
select test.throws('visitor cannot read busy times', $$select * from public.calendar_busy$$, '42501');
select test.throws('visitor cannot run calendar_apply', format($$select public.calendar_apply(%L, %L, '[]', null)$$, :coach, 'x'), '42501');
commit;

-- 2. calendar_claim: first caller gets the link, a second one soon after is told it is fresh; no link means none.
select test.eq('claim hands over the link', (select st || '|' || url from public.calendar_claim(:coach, interval '5 minutes')), 'claimed|' || :url);
select test.eq('claim reports the coach time zone', (select zone from public.calendar_claim(:coach, interval '0 seconds')), 'Asia/Kuala_Lumpur');
select test.eq('a second claim soon after is "fresh"', (select st from public.calendar_claim(:coach, interval '5 minutes')), 'fresh');
select test.eq('a coach without a link is "none"', (select st from public.calendar_claim(:coach2, interval '5 minutes')), 'none');

-- 3. Busy times hide slots. Busy 09:30-10:30 on day 3 touches the 09:00 and 10:00 slots, leaving 11:00.
select test.eq('apply stores the busy times', public.calendar_apply(:coach, :url, test.busy(test.slot(3, '09:30'), test.slot(3, '10:30')), null), 1);
select test.eq('status is recorded', (select busy_count::text || '|' || (last_synced_at is not null)::text || '|' || coalesce(last_error, '-') from public.coach_calendar), '1|true|-');
begin;
select test.as_user(:alice);
select test.eq('student sees only the free slot', (select string_agg(to_char(starts_at at time zone 'Asia/Kuala_Lumpur', 'HH24:MI'), ',') from public.open_slots(:coach, test.day(3), test.day(3))), '11:00');
select test.eq('another day is untouched', (select count(*) from public.open_slots(:coach, test.day(4), test.day(4))), 3::bigint);
select test.throws('request over a busy time is refused', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(3, '10:00')), 'P0001');
select test.throws('request touching a busy time is refused', format($$select public.request_booking(%L, %L, 'Range A', '')$$, :coach, test.slot(3, '09:00')), 'P0001');
select public.request_booking(:coach, test.slot(3, '11:00'), 'Range A', 'free slot');
select public.request_booking(:coach, test.slot(4, '11:00'), 'Range A', 'will clash later');
commit;
begin;
select test.as_user(:coach);
select test.eq('coach slots also skip busy times', (select count(*) from public.open_slots(:coach, test.day(3), test.day(3))), 0::bigint);
commit;

-- 4. A busy time that appears after a request was made stops the coach confirming it (declining still works).
select public.calendar_apply(:coach, :url, test.busy(test.slot(4, '10:45'), test.slot(4, '11:15')) , null);
begin;
select test.as_user(:coach);
select test.throws('confirming over a calendar event is refused', format($$select public.respond_booking(id, 'confirm') from public.bookings where starts_at = %L$$, test.slot(4, '11:00')), 'P0001');
select test.eq('the other request still confirms', (select public.respond_booking(id, 'confirm') from public.bookings where starts_at = test.slot(3, '11:00')), 'confirmed');
select test.eq('declining the clashing one works', (select public.respond_booking(id, 'decline', 'Sorry, busy') from public.bookings where starts_at = test.slot(4, '11:00')), 'declined');
commit;

-- 5. A failed read keeps the old times and records why; a wrong link changes nothing; a new read replaces everything.
select public.calendar_apply(:coach, :url, null, 'Google answered 500');
select test.eq('failed read keeps old busy times', (select count(*) from public.calendar_busy), 1::bigint);
select test.eq('failed read is recorded', (select last_error from public.coach_calendar), 'Google answered 500');
select test.eq('apply for a link that is no longer saved does nothing', public.calendar_apply(:coach, :url2, test.busy(test.slot(5, '09:00'), test.slot(5, '10:00')), null), 0);
select test.eq('...and left the times alone', (select count(*) from public.calendar_busy), 1::bigint);
select test.eq('a new read replaces the old times', public.calendar_apply(:coach, :url, test.busy(test.slot(6, '09:00'), test.slot(6, '09:30')), null), 1);
select test.eq('...and clears the error', (select coalesce(last_error, '-') from public.coach_calendar), '-');
select test.eq('only the new time is stored', (select count(*) from public.calendar_busy), 1::bigint);
select test.throws('zero-length list entries are dropped, bad list is refused', format($$select public.calendar_apply(%L, %L, '{"a":1}', null)$$, :coach, :url), '22023');
select test.eq('empty/zero-length entries are not stored', public.calendar_apply(:coach, :url, test.busy(test.slot(7, '09:00'), test.slot(7, '09:00')), null), 0);

-- 6. Changing the link throws the old times away; removing it does too.
select public.calendar_apply(:coach, :url, test.busy(test.slot(6, '09:00'), test.slot(6, '09:30')), null);
begin;
select test.as_user(:coach);
update public.coach_calendar set ical_url = 'https://calendar.google.com/calendar/ical/iqbal%40example.com/private-zzz999/basic.ics';
commit;
select test.eq('new link clears old busy times', (select count(*) from public.calendar_busy), 0::bigint);
select test.eq('new link clears the status', (select coalesce(last_synced_at::text, '-') || '|' || busy_count from public.coach_calendar), '-|0');
select test.eq('new link can be read straight away', (select st from public.calendar_claim(:coach, interval '5 minutes')), 'claimed');
select public.calendar_apply(:coach, :url2, test.busy(test.slot(6, '09:00'), test.slot(6, '09:30')), null);
begin;
select test.as_user(:coach);
delete from public.coach_calendar;
commit;
select test.eq('removing the link clears busy times', (select count(*) from public.calendar_busy), 0::bigint);
begin;
select test.as_user(:alice);
select test.eq('slots are back after removal', (select count(*) from public.open_slots(:coach, test.day(6), test.day(6))), 3::bigint);
commit;
select 'PASSED' as result;

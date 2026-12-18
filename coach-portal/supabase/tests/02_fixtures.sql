-- Shared fixtures (loaded into a fresh database before each phase-2 test file).
-- coach c1 | active clients alice, bob | pending client carol
-- Two locations open every day 08:00-18:00: Range A (instant booking), Range B (needs approval).
-- 60-minute lesson type, 30-minute buffer, 12-hour minimum notice (defaults).
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'coach@example.com', '{"full_name":"Iqbal Yusoff"}'),
  ('00000000-0000-0000-0000-00000000a11c', 'alice@example.com', '{"full_name":"Alice"}'),
  ('00000000-0000-0000-0000-0000000000b0', 'bob@example.com', '{"full_name":"Bob"}'),
  ('00000000-0000-0000-0000-0000000000ca', 'carol@example.com', '{"full_name":"Carol"}');
do $$ begin perform app_private.promote_to_coach('coach@example.com'); end $$;
update public.profiles set status = 'active' where email in ('alice@example.com', 'bob@example.com');

insert into public.locations (id, name) values
  ('00000000-0000-0000-0000-000000000001', 'Range A'),
  ('00000000-0000-0000-0000-000000000002', 'Range B');
insert into public.lesson_types (id, name, duration_minutes, price_sen) values
  ('00000000-0000-0000-0000-0000000000a1', 'Private lesson', 60, 25000);
insert into public.availability_rules (location_id, weekday, start_time, end_time, booking_mode)
select '00000000-0000-0000-0000-000000000001', d, '08:00', '18:00', 'instant' from generate_series(0, 6) d;
insert into public.availability_rules (location_id, weekday, start_time, end_time, booking_mode)
select '00000000-0000-0000-0000-000000000002', d, '08:00', '18:00', 'approval' from generate_series(0, 6) d;
insert into public.packages (id, name, price_sen, total_credits, validity_days) values
  ('00000000-0000-0000-0000-0000000000b1', '5-lesson package', 125000, 5, 180);

-- Local-time helper: a start time `p_days` days from today at `p_time` in the coach's time zone.
create function test.slot(p_days integer, p_time time) returns timestamptz language sql stable security definer set search_path = '' as $$
  select (((now() at time zone tz)::date + p_days) + p_time) at time zone tz
  from (select timezone as tz from public.coach_settings) s
$$;

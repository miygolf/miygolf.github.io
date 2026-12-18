-- =============================================================================
-- DEVELOPMENT / STAGING SEED ONLY — never run against production.
-- Sample catalogue so the app has something to show while building.
-- Prices and places are placeholders, not the academy's real rate card.
-- Accounts are created by signing up in the app (see DEPLOYMENT.md).
-- =============================================================================

insert into public.locations (id, name, slug, description, address_line1, city, state, postcode, phone, max_concurrent_sessions) values
  ('5eed0000-0000-0000-0000-000000000001', 'NUSA Range — Shah Alam', 'shah-alam', 'Flagship range with simulator studio.', 'Sample Road 1', 'Shah Alam', 'Selangor', '40000', '+60 3-0000 0001', 4),
  ('5eed0000-0000-0000-0000-000000000002', 'NUSA Hills — Kuala Lumpur', 'kuala-lumpur', 'Course-side short game academy.', 'Sample Road 2', 'Kuala Lumpur', 'WP Kuala Lumpur', '50000', '+60 3-0000 0002', 2),
  ('5eed0000-0000-0000-0000-000000000003', 'NUSA Studio — Putrajaya', 'putrajaya', 'Indoor simulator studio.', 'Sample Road 3', 'Putrajaya', 'WP Putrajaya', '62000', '+60 3-0000 0003', 1);

-- Tue–Sun, closed Monday.
insert into public.location_operating_hours (location_id, weekday, opens_at, closes_at)
select l.id, d.weekday, d.opens, d.closes
from public.locations l
cross join (values (0, time '08:00', time '18:00'), (2, '07:00', '21:00'), (3, '07:00', '21:00'),
                   (4, '07:00', '21:00'), (5, '09:00', '18:00'), (6, '08:00', '18:00')) as d(weekday, opens, closes)
where l.id::text like '5eed0000%';

insert into public.location_facilities (location_id, name, facility_type, capacity, is_bookable) values
  ('5eed0000-0000-0000-0000-000000000001', 'Range bays', 'driving_range_bay', 20, false),
  ('5eed0000-0000-0000-0000-000000000001', 'Simulator Studio 1', 'simulator', 1, true),
  ('5eed0000-0000-0000-0000-000000000001', 'Putting green', 'putting_green', 12, false),
  ('5eed0000-0000-0000-0000-000000000002', 'Short game area', 'short_game_area', 8, false),
  ('5eed0000-0000-0000-0000-000000000002', 'Practice bunker', 'bunker', 4, false),
  ('5eed0000-0000-0000-0000-000000000003', 'Simulator Bay A', 'simulator', 1, true);

insert into public.programmes (id, name, slug, description, category, audience, nusa_focus, default_duration_minutes, max_participants, base_price_myr, sort_order) values
  ('5eed1000-0000-0000-0000-000000000001', 'Private Lesson', 'private-lesson', 'One-to-one coaching on the NUSA Journey.', 'private', 'all', null, 60, 1, 250, 1),
  ('5eed1000-0000-0000-0000-000000000002', 'NUSA Initial Assessment', 'initial-assessment', 'Nurture stage: goals, experience and swing baseline.', 'assessment', 'all', 'nurture', 90, 1, 300, 2),
  ('5eed1000-0000-0000-0000-000000000003', 'Junior Development', 'junior-development', 'Small-group junior pathway.', 'junior', 'junior', 'strengthen', 90, 6, 120, 3),
  ('5eed1000-0000-0000-0000-000000000004', 'Adult Group Clinic', 'adult-group', 'Group clinic for adults.', 'group', 'adult', 'strengthen', 90, 6, 100, 4),
  ('5eed1000-0000-0000-0000-000000000005', 'Performance Programme', 'performance', 'For competitive players.', 'performance', 'all', 'achieve', 120, 1, 400, 5),
  ('5eed1000-0000-0000-0000-000000000006', 'Playing Lesson', 'playing-lesson', 'On-course coaching and evaluation.', 'playing_lesson', 'all', 'achieve', 240, 3, 450, 6);

insert into public.programme_locations (programme_id, location_id, price_myr)
select p.id, l.id, null::numeric
from public.programmes p cross join public.locations l
where p.id::text like '5eed1000%' and l.id::text like '5eed0000%'
  and not (p.slug = 'playing-lesson' and l.slug = 'putrajaya');

insert into public.packages (id, name, description, audience, price_myr, credits, validity_days, is_transferable, transfer_rules, sort_order) values
  ('5eed2000-0000-0000-0000-000000000001', 'Single Lesson', 'One private lesson.', 'all', 250, 1, 30, false, null, 1),
  ('5eed2000-0000-0000-0000-000000000002', '5-Session Package', 'Five private lessons.', 'all', 1190, 5, 90, false, null, 2),
  ('5eed2000-0000-0000-0000-000000000003', '10-Session Package', 'Ten private lessons.', 'all', 2200, 10, 180, true, 'Transferable once to an immediate family member, with manager approval.', 3),
  ('5eed2000-0000-0000-0000-000000000004', 'Junior Development Term', '12 junior group sessions.', 'junior', 1200, 12, 120, false, null, 4),
  ('5eed2000-0000-0000-0000-000000000005', 'Adult Group Programme', '8 adult group clinics.', 'adult', 720, 8, 90, false, null, 5),
  ('5eed2000-0000-0000-0000-000000000006', 'Performance Programme', '12 performance sessions.', 'all', 4500, 12, 180, false, null, 6);

insert into public.package_programmes (package_id, programme_id) values
  ('5eed2000-0000-0000-0000-000000000001', '5eed1000-0000-0000-0000-000000000001'),
  ('5eed2000-0000-0000-0000-000000000002', '5eed1000-0000-0000-0000-000000000001'),
  ('5eed2000-0000-0000-0000-000000000003', '5eed1000-0000-0000-0000-000000000001'),
  ('5eed2000-0000-0000-0000-000000000004', '5eed1000-0000-0000-0000-000000000003'),
  ('5eed2000-0000-0000-0000-000000000005', '5eed1000-0000-0000-0000-000000000004'),
  ('5eed2000-0000-0000-0000-000000000006', '5eed1000-0000-0000-0000-000000000005');

insert into public.drills (title, category, description, difficulty, objectives, repetitions, duration_minutes, nusa_stage) values
  ('Alignment stick gate', 'full_swing', 'Swing through two sticks to groove club path.', 'beginner', 'Neutral path', 20, 15, 'strengthen'),
  ('Tee-height ladder', 'driving', 'Hit drives from three tee heights and compare strike.', 'intermediate', 'Centred strike', 15, 20, 'understand'),
  ('Divot line', 'iron_play', 'Paint a line; divots must start after it.', 'beginner', 'Ball-first contact', 30, 15, 'strengthen'),
  ('Clock wedges', 'wedge_play', '7:30, 9:00, 10:30 backswings to three targets.', 'intermediate', 'Distance control', 30, 20, 'strengthen'),
  ('Up-and-down challenge', 'short_game', 'Nine chips from different lies; finish every hole.', 'intermediate', 'Scoring under pressure', 9, 25, 'achieve'),
  ('Gate putting', 'putting', 'Two tees just wider than the ball, 1 m from ball.', 'beginner', 'Start line', 20, 10, 'strengthen'),
  ('Metronome tempo', 'tempo', '3:1 backswing-to-downswing with a metronome app.', 'beginner', 'Consistent tempo', 20, 10, 'understand'),
  ('Feet-together swings', 'balance', 'Half swings with feet together, hold finish 3 s.', 'beginner', 'Balance and centred pivot', 15, 10, 'strengthen'),
  ('Three-club strategy', 'course_management', 'Play 9 holes choosing targets and writing the plan.', 'advanced', 'Decision making', 1, 120, 'achieve');

-- Development only: tests book several single lessons for one student in a month.
update public.system_settings set value = '0' where key = 'booking.single_lessons_per_month';
update public.system_settings set value = '0' where key = 'booking.pay_within_minutes';

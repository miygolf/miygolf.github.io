-- Availability, booking creation, conflicts, approval, change requests, status transitions.
do $$
declare
  coach uuid := '00000000-0000-0000-0000-0000000000c1';
  alice uuid := '00000000-0000-0000-0000-00000000a11c';
  bob   uuid := '00000000-0000-0000-0000-0000000000b0';
  carol uuid := '00000000-0000-0000-0000-0000000000ca';
  locA uuid := '00000000-0000-0000-0000-000000000001';
  locB uuid := '00000000-0000-0000-0000-000000000002';
  lt uuid := '00000000-0000-0000-0000-0000000000a1';
  d5 date; n int; b public.bookings; b2 public.bookings; b3 public.bookings;
begin
  d5 := (test.slot(5, '00:00') at time zone 'Asia/Kuala_Lumpur')::date;

  -- ---------- availability generation
  perform test.as_user(alice);
  perform test.eq('7 slots in a 10h window (60 min + 30 min buffer)', (select count(*)::int from public.get_available_slots(locA, lt, d5, d5)), 7);
  perform test.eq('first slot starts 08:00 local', (select min(starts_at) from public.get_available_slots(locA, lt, d5, d5)), test.slot(5, '08:00'));
  perform test.eq('slot mode follows the rule (instant)', (select min(booking_mode)::text from public.get_available_slots(locA, lt, d5, d5)), 'instant');
  perform test.eq('slot mode follows the rule (approval)', (select min(booking_mode)::text from public.get_available_slots(locB, lt, d5, d5)), 'approval');
  perform test.eq('client minimum notice hides near slots', (select count(*)::int from public.get_available_slots(locA, lt, d5 - 5, d5 - 5) where starts_at < now() + interval '12 hours'), 0);
  perform test.throws('range over 62 days refused', format('select * from public.get_available_slots(%L,%L,%L,%L)', locA, lt, d5, d5 + 90), '22023');
  perform test.reset();
  perform test.as_user(carol);
  perform test.throws('pending client cannot list slots', format('select * from public.get_available_slots(%L,%L,%L,%L)', locA, lt, d5, d5), '42501');
  perform test.reset();
  perform test.as_anon();
  perform test.throws('anon cannot list slots', format('select * from public.get_available_slots(%L,%L,%L,%L)', locA, lt, d5, d5), '42501');
  perform test.reset();

  -- blocked time removes slots; extra openings add them
  insert into public.availability_exceptions (kind, location_id, starts_at, ends_at, reason) values ('blocked', null, test.slot(5, '08:00'), test.slot(5, '10:00'), 'Tournament');
  perform test.as_user(alice);
  perform test.eq('blocked window removes the overlapping slots (08:00 and 09:30)', (select count(*)::int from public.get_available_slots(locA, lt, d5, d5)), 5);
  perform test.reset();
  delete from public.availability_exceptions;
  insert into public.availability_exceptions (kind, location_id, starts_at, ends_at, booking_mode) values ('extra', locA, test.slot(5, '19:00'), test.slot(5, '20:00'), 'approval');
  perform test.as_user(alice);
  perform test.eq('extra opening adds a slot', (select count(*)::int from public.get_available_slots(locA, lt, d5, d5)), 8);
  perform test.reset();
  delete from public.availability_exceptions;

  -- ---------- instant booking
  perform test.as_user(alice);
  b := public.create_booking(bob, lt, locA, test.slot(5, '08:00'));   -- tries to book "for bob": ignored
  perform test.eq('client booking is always for themselves', b.client_id, alice);
  perform test.eq('instant slot is confirmed at once', b.status::text, 'confirmed');
  perform test.eq('ends_at = start + lesson length', b.ends_at - b.starts_at, interval '60 minutes');
  perform test.eq('coach is notified of the new booking', (select count(*)::int from public.notifications where user_id = coach and type = 'booking_new'), 0); -- not visible to alice
  perform test.reset();
  perform test.eq('coach notification stored', (select count(*)::int from public.notifications where user_id = coach and type = 'booking_new'), 1);

  perform test.as_user(bob);
  perform test.throws('same slot cannot be booked twice', format('select public.create_booking(null,%L,%L,%L)', lt, locA, test.slot(5, '08:00')), 'P0001');
  perform test.eq('buffer: slot 09:30 stays bookable', (select count(*)::int from public.get_available_slots(locA, lt, d5, d5) where starts_at = test.slot(5, '09:30')), 1);
  perform test.eq('taken slot disappears from availability', (select count(*)::int from public.get_available_slots(locA, lt, d5, d5) where starts_at = test.slot(5, '08:00')), 0);
  perform test.throws('off-grid time refused (08:15)', format('select public.create_booking(null,%L,%L,%L)', lt, locA, test.slot(5, '08:15')), 'P0001');
  perform test.throws('inside the buffer refused (09:00)', format('select public.create_booking(null,%L,%L,%L)', lt, locA, test.slot(5, '09:00')), 'P0001');
  perform test.throws('outside opening hours refused (19:00)', format('select public.create_booking(null,%L,%L,%L)', lt, locA, test.slot(5, '19:00')), 'P0001');
  perform test.throws('less than 12 hours notice refused', format('select public.create_booking(null,%L,%L,%L)', lt, locA, now() + interval '1 hour'), 'P0001');
  perform test.throws('unknown lesson type refused', format('select public.create_booking(null,%L,%L,%L)', gen_random_uuid(), locA, test.slot(6, '08:00')), '22023');
  perform test.reset();
  perform test.as_user(carol);
  perform test.throws('pending client cannot book', format('select public.create_booking(null,%L,%L,%L)', lt, locA, test.slot(6, '08:00')), '42501');
  perform test.reset();
  perform test.as_anon();
  perform test.throws('anon cannot book', format('select public.create_booking(null,%L,%L,%L)', lt, locA, test.slot(6, '08:00')), '42501');
  perform test.reset();

  -- ---------- database-level overlap protection (bypassing every function)
  perform test.throws('DB rejects an overlapping confirmed booking', format($f$insert into public.bookings (client_id,lesson_type_id,location_id,starts_at,ends_at,duration_minutes,buffer_minutes,status,booking_mode)
     values (%L,%L,%L,%L,%L,60,30,'confirmed','instant')$f$, bob, lt, locA, test.slot(5, '08:30'), test.slot(5, '09:30')), '23P01');
  perform test.throws('DB enforces the buffer (09:15 start)', format($f$insert into public.bookings (client_id,lesson_type_id,location_id,starts_at,ends_at,duration_minutes,buffer_minutes,status,booking_mode)
     values (%L,%L,%L,%L,%L,60,30,'confirmed','instant')$f$, bob, lt, locA, test.slot(5, '09:15'), test.slot(5, '10:15')), '23P01');
  insert into public.bookings (client_id,lesson_type_id,location_id,starts_at,ends_at,duration_minutes,buffer_minutes,status,booking_mode)
     values (bob, lt, locA, test.slot(5, '09:30'), test.slot(5, '10:30'), 60, 30, 'confirmed', 'instant');
  perform test.eq('DB allows a booking exactly after the buffer', (select count(*)::int from public.bookings where client_id = bob), 1);
  delete from public.bookings where client_id = bob;

  -- ---------- approval flow and pending conflicts
  perform test.as_user(alice);
  b := public.create_booking(null, lt, locB, test.slot(6, '08:00'), 'pay_per_lesson', 'Focus on driver');
  perform test.eq('approval slot starts pending', b.status::text, 'pending');
  perform test.eq('client notes stored', b.client_notes, 'Focus on driver');
  perform test.throws('duplicate request by the same client refused', format('select public.create_booking(null,%L,%L,%L)', lt, locB, test.slot(6, '08:00')), 'P0001');
  perform test.reset();
  perform test.as_user(bob);
  b2 := public.create_booking(null, lt, locB, test.slot(6, '08:00'));
  perform test.eq('a second client may also request the same pending slot', b2.status::text, 'pending');
  perform test.eq('pending requests are visible to their owner only', (select count(*)::int from public.bookings), 1);
  perform test.throws('client cannot confirm', format('select public.confirm_booking(%L)', b2.id), '42501');
  perform test.reset();

  perform test.as_user(coach);
  perform test.eq('coach sees both pending requests', (select count(*)::int from public.bookings where status = 'pending'), 2);
  b := public.confirm_booking(b.id);
  perform test.eq('coach confirms the first request', b.status::text, 'confirmed');
  perform test.eq('overlapping pending request auto-rejected', (select status::text from public.bookings where id = b2.id), 'rejected');
  perform test.eq('rejected client is told why', (select count(*)::int from public.notifications where user_id = bob and type = 'booking_rejected'), 0); -- coach can't read bob's
  perform public.confirm_booking(b.id); -- idempotent
  perform test.throws('cannot confirm a rejected booking', format('select public.confirm_booking(%L)', b2.id), '22023');
  perform test.reset();
  perform test.eq('rejected client notified', (select count(*)::int from public.notifications where user_id = bob and type = 'booking_rejected'), 1);
  perform test.eq('approved client notified', (select count(*)::int from public.notifications where user_id = alice and type = 'booking_confirmed'), 2);

  -- coach reject
  perform test.as_user(bob);
  b3 := public.create_booking(null, lt, locB, test.slot(7, '08:00'));
  perform test.reset();
  perform test.as_user(coach);
  b3 := public.reject_booking(b3.id, 'Travelling that day');
  perform test.eq('reject stores reason', b3.decision_reason, 'Travelling that day');
  perform test.throws('cannot reject a confirmed booking', format('select public.reject_booking(%L)', b.id), '22023');
  perform test.throws('cannot cancel an already rejected booking', format('select public.cancel_booking(%L)', b3.id), '22023');
  perform test.reset();

  -- ---------- too many pending requests
  perform test.as_user(bob);
  for n in 8..12 loop perform public.create_booking(null, lt, locB, test.slot(n, '08:00')); end loop;
  perform test.throws('6th pending request refused', format('select public.create_booking(null,%L,%L,%L)', lt, locB, test.slot(13, '08:00')), 'P0001');
  perform test.reset();
  update public.bookings set status = 'rejected' where status = 'pending';

  -- ---------- coach creates and manages bookings
  perform test.as_user(coach);
  b := public.create_booking(bob, lt, locA, test.slot(9, '14:00'));
  perform test.eq('coach booking is confirmed for the chosen client', b.client_id || ':' || b.status, bob || ':confirmed');
  perform test.throws('coach cannot book a pending client', format('select public.create_booking(%L,%L,%L,%L)', carol, lt, locA, test.slot(9, '16:00')), '22023');
  perform test.throws('coach cannot double-book either', format('select public.create_booking(%L,%L,%L,%L)', alice, lt, locA, test.slot(9, '14:30')), 'P0001');
  -- reschedule
  b2 := public.create_booking(alice, lt, locA, test.slot(9, '16:30'));
  perform test.throws('reschedule onto a held time refused', format('select public.reschedule_booking(%L,%L)', b2.id, test.slot(9, '14:00')), 'P0001');
  b2 := public.reschedule_booking(b2.id, test.slot(9, '11:00'));
  perform test.eq('reschedule moves the lesson', b2.starts_at, test.slot(9, '11:00'));
  perform test.eq('reschedule moves the end too', b2.ends_at, test.slot(9, '12:00'));
  perform test.throws('cannot reschedule into the past', format('select public.reschedule_booking(%L,%L)', b2.id, now() - interval '1 day'), '22023');
  perform test.reset();
  perform test.as_user(alice);
  perform test.throws('client cannot reschedule directly', format('select public.reschedule_booking(%L,%L)', b2.id, test.slot(9, '12:30')), '42501');
  perform test.eq('client notified of the move', (select count(*)::int from public.notifications where type = 'booking_rejected' or type = 'booking_rescheduled'), 1);

  -- ---------- client change requests
  b2 := public.request_booking_change(b2.id, 'reschedule', 'Work meeting', test.slot(10, '09:30'));
  perform test.eq('request recorded on the booking', b2.change_request::text, 'reschedule');
  perform test.throws('client cannot cancel a confirmed lesson directly', format('select public.cancel_booking(%L)', b2.id), '42501');
  perform test.reset();
  perform test.as_user(bob);
  perform test.throws('another client cannot request a change', format('select public.request_booking_change(%L,%L)', b2.id, 'cancel'), 'P0002');
  perform test.throws('another client cannot cancel it', format('select public.cancel_booking(%L)', b2.id), '42501');
  perform test.reset();
  perform test.as_user(coach);
  perform test.eq('coach notified of the request', (select count(*)::int from public.notifications where type = 'booking_change_request'), 1);
  b2 := public.decline_booking_change(b2.id, 'Cannot move this week');
  perform test.eq('declining clears the request', b2.change_request is null, true);
  b2 := public.cancel_booking(b2.id, 'Coach unavailable');
  perform test.eq('coach cancels', b2.status::text, 'cancelled');
  perform public.cancel_booking(b2.id); -- idempotent
  perform test.throws('cannot confirm a cancelled booking', format('select public.confirm_booking(%L)', b2.id), '22023');
  perform test.reset();
  perform test.as_user(alice);
  b3 := public.create_booking(null, lt, locB, test.slot(14, '08:00'));
  b3 := public.cancel_booking(b3.id, 'Changed my mind');
  perform test.eq('client can withdraw their own pending request', b3.status::text, 'cancelled');
  perform test.reset();

  -- ---------- completion rules
  perform test.as_user(coach);
  perform test.throws('cannot complete a future lesson', format('select public.complete_booking(%L)', b.id), '22023');
  b := public.create_booking(alice, lt, locA, now() - interval '2 days');
  b := public.complete_booking(b.id);
  perform test.eq('lesson completed', b.status::text, 'completed');
  perform public.complete_booking(b.id); -- idempotent
  perform test.eq('completion creates exactly one draft lesson', (select count(*)::int from public.lessons where booking_id = b.id), 1);
  perform test.throws('completed lesson cannot be cancelled', format('select public.cancel_booking(%L)', b.id), '22023');
  perform test.throws('completed lesson cannot become a no-show', format('select public.complete_booking(%L,%L)', b.id, 'no_show'), '22023');
  perform test.throws('invalid outcome refused', format('select public.complete_booking(%L,%L)', b.id, 'cancelled'), '22023');
  perform test.reset();

  -- ---------- no direct writes
  perform test.as_user(coach);
  perform test.throws('even the coach cannot insert bookings directly', format($f$insert into public.bookings (client_id,lesson_type_id,location_id,starts_at,ends_at,duration_minutes,status,booking_mode) values (%L,%L,%L,now(),now(),60,'pending','instant')$f$, alice, lt, locA), '42501');
  perform test.throws('even the coach cannot update bookings directly', format($f$update public.bookings set status='confirmed' where id=%L$f$, b.id), '42501');
  perform test.reset();
  perform test.as_user(alice);
  perform test.throws('client cannot update bookings directly', format($f$update public.bookings set status='completed' where id=%L$f$, b.id), '42501');
end $$;

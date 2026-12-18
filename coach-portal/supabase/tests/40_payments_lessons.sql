-- Manual payments (status rules), lesson privacy, media and storage access, drills, notifications, settings.
do $$
declare
  coach uuid := '00000000-0000-0000-0000-0000000000c1';
  alice uuid := '00000000-0000-0000-0000-00000000a11c';
  bob   uuid := '00000000-0000-0000-0000-0000000000b0';
  carol uuid := '00000000-0000-0000-0000-0000000000ca';
  locA uuid := '00000000-0000-0000-0000-000000000001';
  lt uuid := '00000000-0000-0000-0000-0000000000a1';
  pk uuid := '00000000-0000-0000-0000-0000000000b1';
  p public.payments; p2 public.payments; cp public.client_packages; bk public.bookings;
  ls uuid; ls_bob uuid; m uuid; d uuid; cd public.client_drills; n int;
begin
  -- ================================================= payments
  perform test.as_user(coach);
  cp := public.assign_package(alice, pk);
  p := public.record_payment(alice, 10000, 0, 'bank_transfer', null, 'REF-1', 'Awaiting transfer', cp.id);
  perform test.eq('nothing received = pending', p.status::text, 'pending');
  perform test.eq('manual entry source is fixed', p.source, 'manual_entry');
  perform test.eq('no payment date while nothing received', p.paid_at is null, true);
  p := public.settle_payment(p.id, 4000);
  perform test.eq('part received = partially_paid', p.status::text || ':' || p.paid_sen, 'partially_paid:4000');
  perform test.throws('cannot over-collect', format('select public.settle_payment(%L,7000)', p.id), '22023');
  perform test.throws('amount must be positive', format('select public.settle_payment(%L,0)', p.id), '22023');
  p := public.settle_payment(p.id, 6000);
  perform test.eq('all received = paid', p.status::text || ':' || p.paid_sen, 'paid:10000');
  perform test.throws('a paid payment cannot be settled again', format('select public.settle_payment(%L,1)', p.id), '22023');
  p := public.refund_payment(p.id, 'Package cancelled');
  perform test.eq('refunded', p.status::text, 'refunded');
  perform public.refund_payment(p.id); -- idempotent
  perform test.throws('a refunded payment is final', format('select public.settle_payment(%L,1)', p.id), '22023');
  p2 := public.record_payment(alice, 5000, 0, 'cash');
  perform test.throws('cannot refund money never received', format('select public.refund_payment(%L)', p2.id), '22023');
  p2 := public.record_payment(alice, 5000, 5000, 'cash', date '2026-12-01', null, 'Paid at the range');
  perform test.eq('fully paid on entry', p2.status::text, 'paid');
  perform test.eq('payment date kept', p2.paid_at, date '2026-12-01');
  perform test.throws('amount due must be positive', format('select public.record_payment(%L,0,0,%L)', alice, 'cash'), '22023');
  perform test.throws('negative amount refused', format('select public.record_payment(%L,-5,0,%L)', alice, 'cash'), '22023');
  perform test.throws('received cannot exceed due', format('select public.record_payment(%L,100,200,%L)', alice, 'cash'), '22023');
  perform test.throws('cannot attach another client''s package', format('select public.record_payment(%L,100,0,%L,null,null,null,%L)', bob, 'cash', cp.id), '22023');
  perform test.throws('payment for an unknown client refused', format('select public.record_payment(%L,100,0,%L)', gen_random_uuid(), 'cash'), '22023');
  perform test.throws('no direct payment writes even for the coach', format($f$update public.payments set status='paid' where id=%L$f$, p2.id), '42501');
  perform test.reset();
  perform test.throws('DB rejects status/amount mismatch (paid but nothing received)', format($f$insert into public.payments (client_id,amount_sen,paid_sen,method,status) values (%L,100,0,'cash','paid')$f$, alice), '23514');
  perform test.eq('audit entries exist for payments', (select count(*)::int from public.activity_logs where entity_type = 'payment'), 6);

  perform test.as_user(alice);
  perform test.eq('client sees own payments', (select count(*)::int from public.payments), 3);
  perform test.throws('client cannot record payments', format('select public.record_payment(%L,100,100,%L)', alice, 'cash'), '42501');
  perform test.throws('client cannot mark a payment paid', format($f$update public.payments set status='paid' where id=%L$f$, p2.id), '42501');
  perform test.throws('client cannot refund', format('select public.refund_payment(%L)', p2.id), '42501');
  perform test.reset();
  perform test.as_user(bob);
  perform test.eq('other client sees no payments', (select count(*)::int from public.payments), 0);
  perform test.reset();

  -- ================================================= lessons: private vs client-visible
  perform test.as_user(coach);
  bk := public.create_booking(alice, lt, locA, now() - interval '2 days');
  bk := public.complete_booking(bk.id);
  select id into ls from public.lessons where booking_id = bk.id;
  update public.lessons set technical_observations = 'Early extension through impact', strengths = 'Tempo', improvement_areas = 'Hip rotation', next_session_goals = 'Wedge distance control' where id = ls;
  insert into public.lesson_private_notes (lesson_id, notes) values (ls, 'Tends to overthink; keep cues to one word.');
  insert into public.client_coach_notes (client_id, note) values (alice, 'Prefers morning lessons. Knee injury 2024.');
  perform test.reset();

  perform test.as_user(alice);
  perform test.eq('draft lesson is invisible to the client', (select count(*)::int from public.lessons), 0);
  perform test.reset();
  perform test.as_user(coach);
  update public.lessons set published_at = now() where id = ls;
  perform test.reset();
  perform test.as_user(alice);
  perform test.eq('published lesson is visible to its client', (select count(*)::int from public.lessons), 1);
  perform test.eq('client reads the feedback', (select technical_observations from public.lessons where id = ls), 'Early extension through impact');
  perform test.eq('client NEVER sees private lesson notes', (select count(*)::int from public.lesson_private_notes), 0);
  perform test.eq('client NEVER sees coach notes about them', (select count(*)::int from public.client_coach_notes), 0);
  perform test.eq('client notified of the published report', (select count(*)::int from public.notifications where type = 'lesson_published'), 1);
  update public.lessons set strengths = 'I wrote this' where id = ls;
  get diagnostics n = row_count;
  perform test.eq('client cannot edit lesson reports', n, 0);
  perform test.throws('client cannot create lesson reports', format($f$insert into public.lessons (client_id, lesson_at) values (%L, now())$f$, alice), '42501');
  perform test.throws('client cannot write private notes', format($f$insert into public.lesson_private_notes (lesson_id, notes) values (%L, 'x')$f$, ls), '42501');
  perform test.reset();
  perform test.eq('lesson untouched by the client', (select strengths from public.lessons where id = ls), 'Tempo');

  perform test.as_user(bob);
  perform test.eq('another client cannot see the lesson', (select count(*)::int from public.lessons), 0);
  perform test.reset();
  perform test.as_user(carol);
  perform test.eq('pending client sees no lessons', (select count(*)::int from public.lessons), 0);
  perform test.reset();

  -- ================================================= media + private storage
  perform test.as_user(coach);
  perform test.throws('media path must start with <client>/<lesson>/', format($f$insert into public.lesson_media (lesson_id,client_id,kind,view_label,storage_path,mime_type,size_bytes) values (%L,%L,'video','front',%L,'video/mp4',1000)$f$, ls, alice, bob || '/' || ls || '/a.mp4'), '23514');
  perform test.throws('media must belong to the lesson''s client', format($f$insert into public.lesson_media (lesson_id,client_id,kind,view_label,storage_path,mime_type,size_bytes) values (%L,%L,'video','front',%L,'video/mp4',1000)$f$, ls, bob, bob || '/' || ls || '/a.mp4'), '23514');
  perform test.throws('executables are not allowed as media', format($f$insert into public.lesson_media (lesson_id,client_id,kind,view_label,storage_path,mime_type,size_bytes) values (%L,%L,'video','front',%L,'application/x-msdownload',1000)$f$, ls, alice, alice || '/' || ls || '/a.exe'), '23514');
  perform test.throws('size limit enforced (600 MB)', format($f$insert into public.lesson_media (lesson_id,client_id,kind,view_label,storage_path,mime_type,size_bytes) values (%L,%L,'video','front',%L,'video/mp4',629145600)$f$, ls, alice, alice || '/' || ls || '/big.mp4'), '23514');
  perform test.throws('a photo cannot claim a video type', format($f$insert into public.lesson_media (lesson_id,client_id,kind,view_label,storage_path,mime_type,size_bytes) values (%L,%L,'photo','front',%L,'video/mp4',1000)$f$, ls, alice, alice || '/' || ls || '/p.mp4'), '23514');
  insert into public.lesson_media (lesson_id, client_id, kind, view_label, storage_path, mime_type, size_bytes)
    values (ls, alice, 'video', 'down_the_line', alice || '/' || ls || '/dtl.mp4', 'video/mp4', 5000000) returning id into m;
  perform test.reset();
  insert into storage.objects (bucket_id, name, owner_id) values ('swing-media', alice || '/' || ls || '/dtl.mp4', 'x');
  insert into storage.objects (bucket_id, name, owner_id) values ('swing-media', alice || '/' || ls || '/unrecorded.mp4', 'x');

  perform test.eq('buckets are private', (select count(*)::int from storage.buckets where id in ('swing-media','drill-media') and public), 0);
  perform test.as_user(alice);
  perform test.eq('client sees own published media record', (select count(*)::int from public.lesson_media), 1);
  perform test.eq('client can read their own swing file', (select count(*)::int from storage.objects where bucket_id = 'swing-media' and name = alice || '/' || ls || '/dtl.mp4'), 1);
  perform test.eq('client cannot read files that are not recorded against a lesson', (select count(*)::int from storage.objects where name like '%unrecorded%'), 0);
  perform test.throws('client cannot upload to the private bucket', format($f$insert into storage.objects (bucket_id,name,owner_id) values ('swing-media',%L,'x')$f$, alice || '/' || ls || '/mine.mp4'), '42501');
  perform test.reset();
  perform test.as_user(bob);
  perform test.eq('another client sees no media records', (select count(*)::int from public.lesson_media), 0);
  perform test.eq('another client cannot read the file', (select count(*)::int from storage.objects), 0);
  perform test.reset();
  perform test.as_anon();
  perform test.throws('anon cannot list storage', 'select * from storage.objects', '42501');
  perform test.reset();
  perform test.as_user(coach);
  perform test.eq('coach can read all swing files', (select count(*)::int from storage.objects where bucket_id = 'swing-media'), 2);
  update public.lessons set published_at = null where id = ls;     -- un-publish
  perform test.reset();
  perform test.as_user(alice);
  perform test.eq('un-published lesson hides its media record again', (select count(*)::int from public.lesson_media), 0);
  perform test.eq('...and its files', (select count(*)::int from storage.objects), 0);
  perform test.reset();
  perform test.as_user(coach);
  update public.lessons set published_at = now() where id = ls;    -- publish again
  perform test.reset();
  perform test.eq('publishing again does not notify the client twice', (select count(*)::int from public.notifications where type = 'lesson_published'), 1);

  -- ================================================= drills
  perform test.as_user(coach);
  insert into public.drills (title, instructions, repetitions, duration_minutes) values ('Gate drill', 'Putt through two tees', 20, 10) returning id into d;
  insert into public.client_drills (client_id, drill_id, due_date) values (alice, d, current_date + 7) returning * into cd;
  perform test.reset();
  perform test.as_user(alice);
  perform test.eq('client sees their assigned drill', (select count(*)::int from public.drills), 1);
  perform test.eq('client sees the assignment', (select count(*)::int from public.client_drills), 1);
  perform test.eq('client notified of the assignment', (select count(*)::int from public.notifications where type = 'drill_assigned'), 1);
  perform test.throws('client cannot create drills', $f$insert into public.drills (title) values ('x')$f$, '42501');
  update public.client_drills set due_date = current_date + 90 where id = cd.id;
  get diagnostics n = row_count;
  perform test.eq('client cannot change the due date (0 rows)', n, 0);
  update public.client_drills set status = 'completed', completed_at = now() where id = cd.id;
  get diagnostics n = row_count;
  perform test.eq('client cannot mark complete by direct update (0 rows)', n, 0);
  perform test.eq('assignment unchanged', (select status::text from public.client_drills where id = cd.id), 'assigned');
  cd := public.complete_drill(cd.id, 'Felt easier by the end');
  perform test.eq('client completes their drill', cd.status::text, 'completed');
  perform test.eq('feedback saved', cd.client_feedback, 'Felt easier by the end');
  perform public.complete_drill(cd.id, 'second call ignored');
  perform test.eq('completing twice keeps the first feedback', (select client_feedback from public.client_drills where id = cd.id), 'Felt easier by the end');
  perform test.reset();
  perform test.as_user(bob);
  perform test.eq('other client sees no drills', (select count(*)::int from public.drills), 0);
  perform test.eq('other client sees no assignments', (select count(*)::int from public.client_drills), 0);
  perform test.throws('other client cannot complete it', format('select public.complete_drill(%L)', cd.id), 'P0002');
  perform test.reset();
  perform test.as_user(coach);
  perform test.eq('coach is notified of completion', (select count(*)::int from public.notifications where type = 'drill_completed'), 1);
  perform test.reset();

  -- ================================================= notifications
  perform test.as_user(alice);
  perform test.eq('client sees only their own notifications', (select count(*)::int from public.notifications where user_id <> alice), 0);
  update public.notifications set read_at = now() where user_id = alice and type = 'drill_assigned';
  perform test.eq('client can mark own notification read', (select count(*)::int from public.notifications where read_at is not null), 1);
  perform test.throws('client cannot edit notification text', $f$update public.notifications set title = 'hacked'$f$, '42501');
  perform test.throws('client cannot forge notifications', format($f$insert into public.notifications (user_id,type,title) values (%L,'x','y')$f$, bob), '42501');
  update public.notifications set read_at = now() where user_id = coach;
  get diagnostics n = row_count;
  perform test.eq('client cannot touch the coach''s notifications', n, 0);
  perform test.reset();

  -- ================================================= settings and catalogue
  perform test.as_user(alice);
  perform test.eq('client can read coach settings', (select buffer_minutes from public.coach_settings), 30);
  update public.coach_settings set buffer_minutes = 0;
  get diagnostics n = row_count;
  perform test.eq('client cannot change settings', n, 0);
  perform test.eq('client cannot read availability rules', (select count(*)::int from public.availability_rules), 0);
  perform test.eq('client cannot read the package catalogue', (select count(*)::int from public.packages), 0);
  perform test.eq('client cannot read the audit log', (select count(*)::int from public.activity_logs), 0);
  perform test.throws('client cannot add locations', $f$insert into public.locations (name) values ('Mine')$f$, '42501');
  perform test.reset();
  perform test.as_user(carol);
  perform test.eq('pending client cannot read settings', (select count(*)::int from public.coach_settings), 0);
  perform test.eq('pending client cannot read locations', (select count(*)::int from public.locations), 0);
  perform test.reset();
  perform test.as_user(coach);
  update public.coach_settings set buffer_minutes = 45, default_duration_minutes = 90;
  perform test.eq('coach can change settings', (select buffer_minutes from public.coach_settings), 45);
  perform test.throws('settings validate their ranges', 'update public.coach_settings set buffer_minutes = 9999', '23514');
  perform test.throws('settings validate the time zone', $f$update public.coach_settings set timezone = 'Mars/Olympus'$f$, '22023');
  perform test.throws('settings cannot be duplicated', $f$insert into public.coach_settings (singleton) values (false)$f$, null);
  update public.locations set active = false where id = locA;
  perform test.reset();
  perform test.as_user(alice);
  perform test.eq('clients do not see inactive locations', (select count(*)::int from public.locations where id = locA), 0);
  perform test.reset();
end $$;

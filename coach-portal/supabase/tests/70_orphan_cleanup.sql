-- The daily cleanup finds only unrecorded, old files, and only the service role may ask.
do $$
declare
  coach uuid := '00000000-0000-0000-0000-0000000000c1';
  alice uuid := '00000000-0000-0000-0000-00000000a11c';
  ls uuid; d uuid;
  old_ts timestamptz := now() - interval '3 days';
begin
  perform test.as_user(coach);
  insert into public.lessons (client_id, lesson_at) values (alice, now() - interval '1 day') returning id into ls;
  insert into public.drills (title) values ('Gate drill') returning id into d;
  perform test.reset();

  -- recorded (must be kept)
  insert into public.lesson_media (lesson_id, client_id, kind, view_label, storage_path, mime_type, size_bytes)
    values (ls, alice, 'video', 'front', alice || '/' || ls || '/kept.mp4', 'video/mp4', 10);
  update public.drills set video_path = d || '/kept.mp4' where id = d;
  update public.profiles set avatar_path = alice || '/kept.jpg' where id = alice;
  insert into storage.objects (bucket_id, name, created_at) values
    ('swing-media', alice || '/' || ls || '/kept.mp4', old_ts),
    ('drill-media', d || '/kept.mp4', old_ts),
    ('avatars', alice || '/kept.jpg', old_ts),
  -- unrecorded and old (must be found)
    ('swing-media', alice || '/' || ls || '/orphan.mp4', old_ts),
    ('drill-media', d || '/orphan.mp4', old_ts),
    ('avatars', alice || '/orphan.jpg', old_ts),
  -- unrecorded but recent: an upload that may still be registering (must be left alone)
    ('swing-media', alice || '/' || ls || '/fresh.mp4', now());

  perform test.as_service();
  perform test.eq('finds exactly the three old unrecorded files', (select count(*)::int from public.orphan_storage_objects(24, 500)), 3);
  perform test.eq('recorded files are never listed', (select count(*)::int from public.orphan_storage_objects(24, 500) where name like '%kept%'), 0);
  perform test.eq('a recent upload is left alone', (select count(*)::int from public.orphan_storage_objects(24, 500) where name like '%fresh%'), 0);
  perform test.eq('the limit is respected', (select count(*)::int from public.orphan_storage_objects(24, 1)), 1);
  perform test.eq('a longer grace period hides them', (select count(*)::int from public.orphan_storage_objects(24 * 30, 500)), 0);
  perform test.reset();

  perform test.as_user(coach);
  perform test.throws('even the coach cannot call it', 'select * from public.orphan_storage_objects()', '42501');
  perform test.reset();
  perform test.as_user(alice);
  perform test.throws('a client cannot call it', 'select * from public.orphan_storage_objects()', '42501');
  perform test.reset();
  perform test.as_anon();
  perform test.throws('anonymous cannot call it', 'select * from public.orphan_storage_objects()', '42501');
  perform test.reset();
end $$;

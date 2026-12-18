-- Profile images: own folder only, coach can see all, strangers nothing.
do $$
declare
  coach uuid := '00000000-0000-0000-0000-0000000000c1';
  alice uuid := '00000000-0000-0000-0000-00000000a11c';
  bob   uuid := '00000000-0000-0000-0000-0000000000b0';
  carol uuid := '00000000-0000-0000-0000-0000000000ca';
  n int;
begin
  perform test.eq('avatars bucket is private', (select public from storage.buckets where id = 'avatars'), false);

  perform test.as_user(alice);
  insert into storage.objects (bucket_id, name, owner_id) values ('avatars', alice || '/avatar.jpg', 'x');
  perform test.throws('cannot upload into another client''s folder', format($f$insert into storage.objects (bucket_id,name,owner_id) values ('avatars',%L,'x')$f$, bob || '/avatar.jpg'), '42501');
  perform test.throws('cannot upload outside any personal folder', $f$insert into storage.objects (bucket_id,name,owner_id) values ('avatars','avatar.jpg','x')$f$, '42501');
  update public.profiles set avatar_path = alice || '/avatar.jpg' where id = alice;
  perform test.eq('profile points at own file', (select avatar_path from public.profiles where id = alice), alice || '/avatar.jpg');
  perform test.throws('profile cannot point at someone else''s file', format($f$update public.profiles set avatar_path = %L where id = %L$f$, bob || '/avatar.jpg', alice), '23514');
  perform test.eq('client reads own image', (select count(*)::int from storage.objects where bucket_id = 'avatars'), 1);
  perform test.reset();

  perform test.as_user(bob);
  perform test.eq('other client cannot see alice''s image', (select count(*)::int from storage.objects where bucket_id = 'avatars'), 0);
  delete from storage.objects where bucket_id = 'avatars' and name = alice || '/avatar.jpg';
  get diagnostics n = row_count;
  perform test.eq('other client cannot delete it', n, 0);
  perform test.reset();

  perform test.as_user(carol);
  perform test.throws('pending client cannot upload', format($f$insert into storage.objects (bucket_id,name,owner_id) values ('avatars',%L,'x')$f$, carol || '/avatar.jpg'), '42501');
  perform test.reset();

  perform test.as_user(coach);
  perform test.eq('coach sees all client images', (select count(*)::int from storage.objects where bucket_id = 'avatars'), 1);
  perform test.reset();

  perform test.as_anon();
  perform test.throws('anon cannot read images', 'select * from storage.objects', '42501');
  perform test.reset();
end $$;

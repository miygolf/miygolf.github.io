-- Files that reached private Storage but were never recorded (browser closed mid-way, rejected by the
-- server's type check and not deleted, a deleted row whose object delete failed). Only the service role
-- (the daily cleanup job) may call this. Files younger than the grace period are left alone so uploads
-- that are still being registered are never touched.
create or replace function public.orphan_storage_objects(p_older_than_hours integer default 24, p_limit integer default 500)
returns table (bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name
    from storage.objects o
   where o.created_at < now() - make_interval(hours => greatest(p_older_than_hours, 1))
     and (
       (o.bucket_id = 'swing-media' and not exists (select 1 from public.lesson_media m where m.storage_path = o.name))
    or (o.bucket_id = 'drill-media' and not exists (select 1 from public.drills d where d.video_path = o.name))
    or (o.bucket_id = 'avatars' and not exists (select 1 from public.profiles p where p.avatar_path = o.name))
     )
   order by o.created_at
   limit least(greatest(p_limit, 1), 1000)
$$;
revoke all on function public.orphan_storage_objects(integer, integer) from public, anon, authenticated;
grant execute on function public.orphan_storage_objects(integer, integer) to service_role;

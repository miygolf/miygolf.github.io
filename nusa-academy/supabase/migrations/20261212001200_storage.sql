-- =============================================================================
-- NUSA Golf Academy · Migration 0012 · Private storage buckets and policies.
-- Every bucket is PRIVATE. Files are served by short-lived signed URLs.
-- Path conventions (first folder decides access):
--   swing-videos/{student_id}/{video_id}.{ext}
--   payment-receipts/{student_id}/{payment_id}.{ext}
--   drill-media/{drill_id}/{file}
--   avatars/{profile_id}/{file}
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('swing-videos',     'swing-videos',     false, 524288000, array['video/mp4', 'video/quicktime', 'video/webm']),
  ('payment-receipts', 'payment-receipts', false, 10485760,  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']),
  ('drill-media',      'drill-media',      false, 209715200, array['video/mp4', 'video/quicktime', 'video/webm', 'image/jpeg', 'image/png', 'image/webp']),
  ('avatars',          'avatars',          false, 5242880,   array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Helper: first folder of an object path as uuid (null if it is not a uuid).
create or replace function app_private.path_uuid(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return (string_to_array(p_name, '/'))[1]::uuid;
exception when others then
  return null;
end;
$$;
grant execute on function app_private.path_uuid(text) to authenticated, service_role;

-- Swing videos ---------------------------------------------------------------
create policy "swing videos: read"
  on storage.objects for select to authenticated
  using (bucket_id = 'swing-videos' and exists (
    select 1 from public.swing_videos v
    where v.storage_path = storage.objects.name));   -- row RLS on swing_videos decides

create policy "swing videos: upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'swing-videos' and (
    (select app_private.has_permission('coaching.manage'))
    or app_private.path_uuid(name) = any ((select app_private.coach_student_ids())::uuid[])
    or app_private.path_uuid(name) = any ((select app_private.my_student_ids())::uuid[])));

create policy "swing videos: delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'swing-videos' and (
    owner_id = (select auth.uid())::text
    or (select app_private.has_permission('coaching.manage'))));

-- Payment receipts -----------------------------------------------------------
create policy "receipts: read"
  on storage.objects for select to authenticated
  using (bucket_id = 'payment-receipts' and (
    (select app_private.has_permission('payments.view'))
    or app_private.path_uuid(name) = any ((select app_private.my_student_ids())::uuid[])));

create policy "receipts: upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-receipts' and (
    (select app_private.has_permission('payments.manage'))
    or app_private.path_uuid(name) = any ((select app_private.my_student_ids())::uuid[])));

-- Drill media ----------------------------------------------------------------
create policy "drill media: read"
  on storage.objects for select to authenticated
  using (bucket_id = 'drill-media');

create policy "drill media: write"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'drill-media' and (
    (select app_private.has_permission('drills.manage'))
    or (select app_private.my_coach_id()) is not null));

create policy "drill media: delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'drill-media' and (
    owner_id = (select auth.uid())::text
    or (select app_private.has_permission('drills.manage'))));

-- Avatars --------------------------------------------------------------------
create policy "avatars: read"
  on storage.objects for select to authenticated
  using (bucket_id = 'avatars');

create policy "avatars: own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and app_private.path_uuid(name) = (select auth.uid()));

create policy "avatars: replace own"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and app_private.path_uuid(name) = (select auth.uid()))
  with check (bucket_id = 'avatars' and app_private.path_uuid(name) = (select auth.uid()));

create policy "avatars: delete own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and app_private.path_uuid(name) = (select auth.uid()));

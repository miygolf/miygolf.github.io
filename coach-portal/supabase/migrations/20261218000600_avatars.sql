-- Phase 3: profile images. Private bucket; a person's image lives under <profile_id>/ and
-- can be read by that person and the coach only. Shown through short-lived signed URLs.

-- A profile may only point at a file inside its own folder.
alter table public.profiles add constraint avatar_path_own_folder
  check (avatar_path is null or avatar_path like id::text || '/%');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Active clients manage only their own folder; the coach manages all; nobody else sees anything.
create policy avatars_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (app_private.is_coach()
    or (app_private.is_active_client() and (storage.foldername(name))[1] = auth.uid()::text)));
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (app_private.is_coach()
    or (app_private.is_active_client() and (storage.foldername(name))[1] = auth.uid()::text)));
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (app_private.is_coach()
    or (app_private.is_active_client() and (storage.foldername(name))[1] = auth.uid()::text)))
  with check (bucket_id = 'avatars' and (app_private.is_coach()
    or (app_private.is_active_client() and (storage.foldername(name))[1] = auth.uid()::text)));
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (app_private.is_coach()
    or (app_private.is_active_client() and (storage.foldername(name))[1] = auth.uid()::text)));

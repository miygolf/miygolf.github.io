-- Phase 2b: Row Level Security on every business table.
-- Rule of thumb: the coach reads/manages everything; an ACTIVE client reads only their own rows;
-- pending/rejected/suspended clients read none of it; anonymous visitors read nothing.
-- Bookings, credits and payments have NO direct write grants at all: they change only through
-- the audited SECURITY DEFINER functions in the next migrations.

do $$
declare t text;
begin
  foreach t in array array[
    'coach_settings','locations','lesson_types','availability_rules','availability_exceptions','packages',
    'client_packages','bookings','credit_transactions','payments','lessons','lesson_private_notes',
    'client_coach_notes','lesson_media','drills','client_drills','notifications'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ---- read access for signed-in users (RLS decides which rows)
grant select on public.coach_settings, public.locations, public.lesson_types, public.availability_rules,
  public.availability_exceptions, public.packages, public.client_packages, public.bookings,
  public.credit_transactions, public.payments, public.lessons, public.lesson_private_notes,
  public.client_coach_notes, public.lesson_media, public.drills, public.client_drills, public.notifications
  to authenticated;

-- ---- direct writes: only tables where the coach edits plain records (RLS limits writes to the coach)
grant update on public.coach_settings to authenticated;
grant insert, update, delete on public.locations, public.lesson_types, public.availability_rules,
  public.availability_exceptions, public.packages, public.lessons, public.lesson_private_notes,
  public.client_coach_notes, public.lesson_media, public.drills, public.client_drills to authenticated;
-- A user may only mark their own notifications as read.
grant update (read_at) on public.notifications to authenticated;

-- ---- coach settings: singleton, no insert/delete
create policy coach_settings_read on public.coach_settings for select to authenticated
  using (app_private.is_coach() or app_private.is_active_client());
create policy coach_settings_update on public.coach_settings for update to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

-- ---- catalogue: clients see only what is active
create policy locations_read on public.locations for select to authenticated
  using (app_private.is_coach() or (active and app_private.is_active_client()));
create policy locations_write on public.locations for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

create policy lesson_types_read on public.lesson_types for select to authenticated
  using (app_private.is_coach() or (active and app_private.is_active_client()));
create policy lesson_types_write on public.lesson_types for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

-- ---- coach-only configuration (clients learn availability through get_available_slots)
create policy availability_rules_coach on public.availability_rules for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());
create policy availability_exceptions_coach on public.availability_exceptions for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());
create policy packages_coach on public.packages for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());
create policy client_coach_notes_coach on public.client_coach_notes for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());
create policy lesson_private_notes_coach on public.lesson_private_notes for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

-- ---- own-or-coach read, no direct writes
create policy client_packages_read on public.client_packages for select to authenticated
  using (app_private.is_coach() or (client_id = auth.uid() and app_private.is_active_client()));
create policy bookings_read on public.bookings for select to authenticated
  using (app_private.is_coach() or (client_id = auth.uid() and app_private.is_active_client()));
create policy credit_transactions_read on public.credit_transactions for select to authenticated
  using (app_private.is_coach() or (client_id = auth.uid() and app_private.is_active_client()));
create policy payments_read on public.payments for select to authenticated
  using (app_private.is_coach() or (client_id = auth.uid() and app_private.is_active_client()));

-- ---- lessons: the coach manages; a client sees only their own PUBLISHED reports
create policy lessons_read on public.lessons for select to authenticated
  using (app_private.is_coach() or (client_id = auth.uid() and published_at is not null and app_private.is_active_client()));
create policy lessons_write on public.lessons for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

create policy lesson_media_read on public.lesson_media for select to authenticated
  using (app_private.is_coach() or (
    client_id = auth.uid() and app_private.is_active_client()
    and exists (select 1 from public.lessons l where l.id = lesson_id and l.published_at is not null)));
create policy lesson_media_write on public.lesson_media for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

-- ---- drills: a client sees only drills assigned to them
create policy drills_read on public.drills for select to authenticated
  using (app_private.is_coach() or (app_private.is_active_client()
    and exists (select 1 from public.client_drills cd where cd.drill_id = drills.id and cd.client_id = auth.uid())));
create policy drills_write on public.drills for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

create policy client_drills_read on public.client_drills for select to authenticated
  using (app_private.is_coach() or (client_id = auth.uid() and app_private.is_active_client()));
create policy client_drills_write on public.client_drills for all to authenticated
  using (app_private.is_coach()) with check (app_private.is_coach());

-- ---- notifications: your own, only while your account is active
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = auth.uid() and (app_private.is_coach() or app_private.is_active_client()));
create policy notifications_mark_read on public.notifications for update to authenticated
  using (user_id = auth.uid() and (app_private.is_coach() or app_private.is_active_client()))
  with check (user_id = auth.uid());

-- ---- private storage buckets (objects are addressed <client_id>/<lesson_id>/<file>)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('swing-media', 'swing-media', false, 524288000,
   array['video/mp4','video/quicktime','video/webm','image/jpeg','image/png','image/webp','image/heic']),
  ('drill-media', 'drill-media', false, 209715200,
   array['video/mp4','video/quicktime','video/webm','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy storage_coach_all on storage.objects for all to authenticated
  using (bucket_id in ('swing-media', 'drill-media') and app_private.is_coach())
  with check (bucket_id in ('swing-media', 'drill-media') and app_private.is_coach());
-- Clients may fetch (via signed URL) only files recorded against THEIR published lessons / assigned drills:
-- the sub-queries run with the client's own RLS, so they only match rows the client may already see.
create policy storage_client_swing_read on storage.objects for select to authenticated
  using (bucket_id = 'swing-media' and exists (select 1 from public.lesson_media m where m.storage_path = storage.objects.name));
create policy storage_client_drill_read on storage.objects for select to authenticated
  using (bucket_id = 'drill-media' and exists (select 1 from public.drills d where d.video_path = storage.objects.name));

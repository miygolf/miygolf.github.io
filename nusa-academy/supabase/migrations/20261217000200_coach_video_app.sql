-- =============================================================================
-- Each coach's own profile in the outside swing-video app (CoachNow, Skillest…).
-- The coach sets it in My account (or staff do, on the coach's page). Students
-- and parents then get a menu tab to their own coach's profile; a coach with
-- no link falls back to the academy-wide link (Settings → Swing videos).
-- Empty (null) means "not set". Coach rows are already readable by signed-in
-- people and a coach can already edit their own row (guard_coach_update keeps
-- status and booking fields staff-only), so no new policy is needed.
-- =============================================================================

alter table public.coaches
  add column video_app_name text,
  add column video_app_url  text;

-- Shown to students and parents as a link, so only a plain https:// address,
-- the same rule as the academy-wide setting.
alter table public.coaches
  add constraint coaches_video_app_url check (
    video_app_url is null
    or (video_app_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]{2,5})?(/[^\s"<>\\]*)?$' and length(video_app_url) <= 300)
  ),
  add constraint coaches_video_app_name check (
    video_app_name is null or char_length(video_app_name) between 1 and 30
  );

comment on column public.coaches.video_app_name is 'Name of the coach''s outside video app (for example CoachNow). Null: the academy''s name is used.';
comment on column public.coaches.video_app_url is 'The coach''s own profile link in that app (https://…). Null: the academy-wide link is used.';

notify pgrst, 'reload schema';

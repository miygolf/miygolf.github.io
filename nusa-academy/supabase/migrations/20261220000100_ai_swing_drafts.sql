-- =============================================================================
-- AI swing draft.
--
-- A coach asks for an AI draft of the feedback on a swing video. The app takes a
-- few still frames from the video in the coach's browser and sends them, with
-- no name, to Claude (Anthropic) from the server. The draft only fills the
-- coach's feedback form: nothing reaches the student until the coach saves it.
--
-- Each draft is counted here, against a monthly limit per academy
-- (setting videos.ai_monthly_limit; 0 turns the button off).
-- =============================================================================

insert into public.system_settings (key, value, description, is_public) values
  ('videos.ai_monthly_limit', '300', 'AI swing drafts a month for the whole academy. 0 turns AI drafts off.', false)
on conflict (key) do nothing;

create table public.ai_swing_drafts (
  id             uuid primary key default gen_random_uuid(),
  swing_video_id uuid references public.swing_videos (id) on delete set null,
  student_id     uuid references public.students (id) on delete set null,
  requested_by   uuid references public.profiles (id) on delete set null,
  status         text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  model          text check (char_length(model) <= 80),
  input_tokens   integer check (input_tokens is null or input_tokens >= 0),
  output_tokens  integer check (output_tokens is null or output_tokens >= 0),
  draft          jsonb,
  error          text check (char_length(error) <= 300),
  created_at     timestamptz not null default now(),
  finished_at    timestamptz
);
create index ai_swing_drafts_month_idx on public.ai_swing_drafts (created_at);
create index ai_swing_drafts_video_idx on public.ai_swing_drafts (swing_video_id, created_at desc);
create index ai_swing_drafts_student_idx on public.ai_swing_drafts (student_id);
create index ai_swing_drafts_requested_by_idx on public.ai_swing_drafts (requested_by);

alter table public.ai_swing_drafts enable row level security;
-- The coach who asked sees their drafts; Super Admin / Owner see all. Written only through the functions below.
create policy ai_swing_drafts_select on public.ai_swing_drafts for select to authenticated
  using (requested_by = (select auth.uid()) or (select app_private.is_admin()));
revoke all on public.ai_swing_drafts from anon;
revoke insert, update, delete on public.ai_swing_drafts from authenticated;
grant select on public.ai_swing_drafts to authenticated;

-- Drafts counted this month (Malaysia time); failed ones are not counted.
create or replace function app_private.ai_drafts_this_month()
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.ai_swing_drafts
  where status <> 'failed'
    and created_at >= (date_trunc('month', now() at time zone 'Asia/Kuala_Lumpur') at time zone 'Asia/Kuala_Lumpur');
$$;

-- Usage for the coach's button and the Settings page.
create or replace function public.ai_draft_usage()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if app_private.my_coach_id() is null and not app_private.has_permission('coaching.manage')
     and not app_private.has_permission('settings.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'used', app_private.ai_drafts_this_month(),
    'limit', greatest(app_private.setting_int('videos.ai_monthly_limit', 300), 0));
end;
$$;

-- Reserves one draft for a video the caller coaches. Refused past the monthly limit.
create or replace function public.ai_draft_reserve(p_video_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.swing_videos%rowtype;
  v_limit integer := greatest(app_private.setting_int('videos.ai_monthly_limit', 300), 0);
  v_used integer;
  v_id uuid;
begin
  select * into v from public.swing_videos where id = p_video_id;
  if v.id is null or not app_private.can_coach_student(v.student_id) then
    raise exception 'Only the student''s coach can ask for an AI draft' using errcode = '42501';
  end if;
  if v.status <> 'ready' then
    raise exception 'The video is not uploaded yet' using errcode = 'P0001', hint = 'VIDEO_NOT_UPLOADED';
  end if;
  if v_limit = 0 then
    raise exception 'AI drafts are turned off for this academy' using errcode = 'P0001', hint = 'AI_OFF';
  end if;
  -- One reservation at a time, so two coaches cannot both take the last draft.
  perform pg_advisory_xact_lock(hashtext('ai_swing_drafts'));
  v_used := app_private.ai_drafts_this_month();
  if v_used >= v_limit then
    raise exception 'This month''s AI drafts are used up (% of %)', v_used, v_limit using errcode = 'P0001', hint = 'AI_LIMIT';
  end if;
  insert into public.ai_swing_drafts (swing_video_id, student_id, requested_by)
  values (v.id, v.student_id, auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'used', v_used + 1, 'limit', v_limit);
end;
$$;

-- Records how a reserved draft ended. Only the coach who reserved it, only once.
create or replace function public.ai_draft_finish(
  p_id uuid, p_ok boolean, p_model text, p_input_tokens integer, p_output_tokens integer,
  p_draft jsonb default null, p_error text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.ai_swing_drafts
     set status = case when p_ok then 'done' else 'failed' end,
         model = left(p_model, 80),
         input_tokens = greatest(p_input_tokens, 0),
         output_tokens = greatest(p_output_tokens, 0),
         draft = case when p_ok then p_draft end,
         error = case when p_ok then null else left(p_error, 300) end,
         finished_at = now()
   where id = p_id and requested_by = auth.uid() and status = 'pending';
  if not found then
    raise exception 'Draft not found' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.ai_draft_usage() from public, anon;
revoke all on function public.ai_draft_reserve(uuid) from public, anon;
revoke all on function public.ai_draft_finish(uuid, boolean, text, integer, integer, jsonb, text) from public, anon;
grant execute on function public.ai_draft_usage() to authenticated;
grant execute on function public.ai_draft_reserve(uuid) to authenticated;
grant execute on function public.ai_draft_finish(uuid, boolean, text, integer, integer, jsonb, text) to authenticated;
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;

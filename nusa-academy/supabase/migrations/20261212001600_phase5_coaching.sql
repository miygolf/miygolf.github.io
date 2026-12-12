-- =============================================================================
-- NUSA Golf Academy · Migration 0016 · Phase 5: coaching records
-- Lesson notes (shared + coach-only), assessments, milestones, the student's
-- NUSA stage, drill library and assignments, practice logs, swing videos
-- (consent, upload tickets for resumable uploads, signed playback via RLS).
-- Every write goes through a function that checks who may do it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Lock-down: no direct writes from the app; functions below do the work.
-- -----------------------------------------------------------------------------
revoke insert, update, delete on public.coaching_notes from authenticated;
revoke insert, update, delete on public.coaching_private_notes from authenticated;
revoke insert, update, delete on public.assessments from authenticated;
revoke insert, update, delete on public.student_milestones from authenticated;
revoke insert, update, delete on public.drills from authenticated;
revoke insert, update, delete on public.student_drills from authenticated;
revoke insert, update, delete on public.practice_logs from authenticated;
revoke insert, update, delete on public.swing_videos from authenticated;

-- Coach-only notes stay hidden from managers who can only *view* coaching:
-- they are the coach's working notes. Staff who manage coaching can read them.
drop policy if exists coaching_private_select on public.coaching_private_notes;
create policy coaching_private_select on public.coaching_private_notes for select to authenticated
  using (exists (select 1 from public.coaching_notes n
                 where n.id = coaching_private_notes.coaching_note_id
                   and (coalesce(n.coach_id = (select app_private.my_coach_id()), false)
                        or (select app_private.has_permission('coaching.manage')))));

-- -----------------------------------------------------------------------------
-- 2. Schema additions
-- -----------------------------------------------------------------------------
-- Where the golfer is on the NUSA Journey, set by their coach.
alter table public.students
  add column if not exists nusa_stage public.nusa_stage not null default 'nurture',
  add column if not exists stage_changed_at timestamptz;

-- Notes and assessments record who wrote them (staff may write for a coach).
alter table public.coaching_notes add column if not exists created_by uuid references public.profiles (id) on delete set null;
alter table public.assessments add column if not exists created_by uuid references public.profiles (id) on delete set null;
alter table public.student_milestones add column if not exists achieved_by uuid references public.profiles (id) on delete set null;
alter table public.student_drills add column if not exists assigned_by uuid references public.profiles (id) on delete set null;

-- Text limits the Phase 1 tables did not have.
alter table public.assessments
  add constraint assessments_text_len check (
    char_length(coalesce(strengths, '')) <= 4000 and char_length(coalesce(weaknesses, '')) <= 4000
    and char_length(coalesce(goals, '')) <= 4000 and char_length(coalesce(summary, '')) <= 4000);
alter table public.student_milestones
  add constraint student_milestones_desc_len check (char_length(coalesce(description, '')) <= 2000);
alter table public.student_drills
  add constraint student_drills_text_len check (
    char_length(coalesce(instructions, '')) <= 2000 and char_length(coalesce(coach_review, '')) <= 2000);
alter table public.drills
  add constraint drills_text_len check (
    char_length(description) <= 4000 and char_length(coalesce(objectives, '')) <= 2000);
alter table public.swing_videos
  add constraint swing_videos_text_len check (
    char_length(coalesce(coach_feedback, '')) <= 4000 and char_length(coalesce(technical_observations, '')) <= 4000
    and char_length(coalesce(club, '')) <= 40);

create index if not exists coaching_notes_booking_idx on public.coaching_notes (booking_id);
create index if not exists assessments_coach_idx on public.assessments (coach_id, assessed_on desc);
create index if not exists student_drills_drill_idx on public.student_drills (drill_id);
create index if not exists swing_videos_note_idx on public.swing_videos (coaching_note_id);
create index if not exists swing_videos_uploading_idx on public.swing_videos (uploaded_by) where status = 'uploading';

-- The stage is a coaching field: only the student's coach or coaching staff change it.
create or replace function app_private.guard_student_stage()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.nusa_stage is distinct from old.nusa_stage or new.stage_changed_at is distinct from old.stage_changed_at)
     and auth.uid() is not null
     and not app_private.has_permission('coaching.manage')
     and not coalesce(old.id = any (app_private.coach_student_ids()), false) then
    raise exception 'Only the coach can change the NUSA stage' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists students_stage_guard on public.students;
create trigger students_stage_guard before update on public.students
  for each row execute function app_private.guard_student_stage();

-- Audit coaching records (practice logs are high-volume and student-owned: not audited).
do $$
declare
  t text;
begin
  foreach t in array array['coaching_notes', 'coaching_private_notes', 'assessments', 'student_milestones',
                           'drills', 'student_drills', 'swing_videos']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function app_private.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Helpers
-- -----------------------------------------------------------------------------
create or replace function app_private.kl_today()
returns date
language sql stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Kuala_Lumpur')::date; $$;

-- May the caller write coaching records for this student?
create or replace function app_private.can_coach_student(p_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(app_private.has_permission('coaching.manage')
      or (app_private.my_coach_id() is not null and p_student_id = any (app_private.coach_student_ids())), false);
$$;

-- The coach a record belongs to: the caller if they coach, else the one staff chose
-- (or the lesson's coach, or the student's primary coach).
create or replace function app_private.record_coach(p_student_id uuid, p_coach_id uuid, p_booking_id uuid)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_coach uuid;
begin
  if not app_private.has_permission('coaching.manage') then
    return app_private.my_coach_id();
  end if;
  v_coach := coalesce(
    p_coach_id,
    (select b.coach_id from public.bookings b where b.id = p_booking_id),
    app_private.my_coach_id(),
    (select sc.coach_id from public.student_coaches sc where sc.student_id = p_student_id order by sc.is_primary desc, sc.created_at limit 1));
  if v_coach is null then
    raise exception 'Choose the coach for this record' using errcode = 'P0001', hint = 'COACH_REQUIRED';
  end if;
  if not exists (select 1 from public.coaches c where c.id = v_coach) then
    raise exception 'Coach not found' using errcode = 'P0001', hint = 'COACH_REQUIRED';
  end if;
  return v_coach;
end;
$$;

-- A lesson linked to a record must be this student's (and, for coaches, their own).
create or replace function app_private.check_record_booking(p_booking_id uuid, p_student_id uuid, p_coach_id uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_booking_id is null then return; end if;
  if not exists (select 1 from public.bookings b
                 where b.id = p_booking_id and b.student_id = p_student_id
                   and (b.coach_id = p_coach_id or app_private.has_permission('coaching.manage'))) then
    raise exception 'That lesson is not this student''s lesson with this coach' using errcode = 'P0001', hint = 'RECORD_BOOKING';
  end if;
end;
$$;

-- Active video-recording consent for the student (own, or from a guardian / staff record).
create or replace function app_private.has_video_consent(p_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.consent_records c
    left join public.students s on s.id = p_student_id
    where c.consent_type = 'video_recording' and c.withdrawn_at is null
      and (c.student_id = p_student_id
           or (c.student_id is null and s.profile_id is not null and c.profile_id = s.profile_id)));
$$;

-- Who may delete a video (and its file): the family, the uploader, coaching staff.
create or replace function app_private.can_delete_video(p_path text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.swing_videos v
    where v.storage_path = p_path
      and (v.uploaded_by = auth.uid()
           or app_private.has_permission('coaching.manage')
           or v.student_id = any (app_private.my_student_ids())));
$$;

-- Notify the student's coaches (primary first), skipping the caller.
create or replace function app_private.notify_coaches(
  p_student_id uuid, p_type public.notification_type, p_title text, p_body text, p_link text, p_data jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (recipient_id, type, title, body, link, data)
  select distinct c.profile_id, p_type, left(p_title, 160), left(p_body, 1000), p_link, coalesce(p_data, '{}'::jsonb)
  from public.student_coaches sc
  join public.coaches c on c.id = sc.coach_id and c.is_active and c.profile_id is not null
  where sc.student_id = p_student_id and c.profile_id is distinct from auth.uid();
end;
$$;

create or replace function app_private.clean_text(p text, p_max integer)
returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  if char_length(btrim(p)) > p_max then
    raise exception 'Text is too long (max % characters)', p_max using errcode = '22001';
  end if;
  return btrim(p);
end;
$$;

create or replace function app_private.student_name(p_student_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$ select btrim(first_name || ' ' || last_name) from public.students where id = p_student_id; $$;

create or replace function app_private.coach_name(p_coach_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$ select display_name from public.coaches where id = p_coach_id; $$;

-- -----------------------------------------------------------------------------
-- 4. NUSA stage
-- -----------------------------------------------------------------------------
create or replace function public.set_student_stage(p_student_id uuid, p_stage public.nusa_stage)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old public.nusa_stage;
begin
  if not app_private.can_coach_student(p_student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  select nusa_stage into v_old from public.students where id = p_student_id for update;
  if not found then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  if v_old = p_stage then return; end if;
  update public.students set nusa_stage = p_stage, stage_changed_at = now() where id = p_student_id;
  if p_stage > v_old then
    perform app_private.notify_family(p_student_id, 'coaching_feedback',
      'New stage: ' || initcap(p_stage::text),
      'Your coach moved you to the ' || initcap(p_stage::text) || ' stage of the NUSA Journey.',
      'progress', jsonb_build_object('student_id', p_student_id, 'stage', p_stage));
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Lesson notes
-- -----------------------------------------------------------------------------
create or replace function public.save_coaching_note(
  p_id                 uuid,
  p_student_id         uuid,
  p_booking_id         uuid,
  p_stage              public.nusa_stage,
  p_lesson_date        date,
  p_objectives         text,
  p_observations       text,
  p_technical_feedback text,
  p_practice           text,
  p_progress_summary   text,
  p_progress_rating    integer,
  p_private_notes      text,
  p_publish            boolean,
  p_coach_id           uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  n public.coaching_notes%rowtype;
  v_coach uuid;
  v_id uuid;
  v_private text := app_private.clean_text(p_private_notes, 4000);
  v_first_publish boolean := false;
begin
  if p_id is not null then
    select * into n from public.coaching_notes where id = p_id for update;
    if n.id is null or not (app_private.has_permission('coaching.manage')
                            or coalesce(n.coach_id = app_private.my_coach_id(), false)) then
      raise exception 'You cannot edit this lesson note' using errcode = '42501';
    end if;
    if n.student_id <> p_student_id then
      raise exception 'A note cannot move to another student' using errcode = '42501';
    end if;
    v_coach := n.coach_id;
  else
    if not app_private.can_coach_student(p_student_id) then
      raise exception 'You do not coach this student' using errcode = '42501';
    end if;
    v_coach := app_private.record_coach(p_student_id, p_coach_id, p_booking_id);
  end if;
  if not exists (select 1 from public.students where id = p_student_id) then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  perform app_private.check_record_booking(p_booking_id, p_student_id, v_coach);
  if p_booking_id is not null and exists (
       select 1 from public.coaching_notes x where x.booking_id = p_booking_id and x.id is distinct from p_id) then
    raise exception 'This lesson already has notes' using errcode = 'P0001', hint = 'NOTE_EXISTS';
  end if;
  if p_lesson_date is null or p_lesson_date > app_private.kl_today() or p_lesson_date < app_private.kl_today() - 366 then
    raise exception 'The lesson date must be in the last year and not in the future' using errcode = 'P0001', hint = 'NOTE_DATE';
  end if;
  if p_progress_rating is not null and p_progress_rating not between 1 and 5 then
    raise exception 'Rating must be 1 to 5' using errcode = '22023';
  end if;
  if coalesce(p_publish, false) or n.published_at is not null then
    if app_private.clean_text(p_technical_feedback, 4000) is null
       and app_private.clean_text(p_practice, 4000) is null
       and app_private.clean_text(p_progress_summary, 4000) is null
       and app_private.clean_text(p_observations, 4000) is null then
      raise exception 'Write some feedback before sharing' using errcode = 'P0001', hint = 'NOTE_EMPTY';
    end if;
  end if;

  if p_id is null then
    insert into public.coaching_notes (booking_id, student_id, coach_id, stage, lesson_date, lesson_objectives,
      observations, technical_feedback, practice_recommendations, progress_summary, progress_rating,
      published_at, created_by)
    values (p_booking_id, p_student_id, v_coach, coalesce(p_stage, 'nurture'), p_lesson_date,
      app_private.clean_text(p_objectives, 4000), app_private.clean_text(p_observations, 4000),
      app_private.clean_text(p_technical_feedback, 4000), app_private.clean_text(p_practice, 4000),
      app_private.clean_text(p_progress_summary, 4000), p_progress_rating,
      case when coalesce(p_publish, false) then now() end, auth.uid())
    returning id into v_id;
    v_first_publish := coalesce(p_publish, false);
  else
    v_first_publish := coalesce(p_publish, false) and n.published_at is null;
    update public.coaching_notes set
      booking_id = p_booking_id, stage = coalesce(p_stage, n.stage), lesson_date = p_lesson_date,
      lesson_objectives = app_private.clean_text(p_objectives, 4000),
      observations = app_private.clean_text(p_observations, 4000),
      technical_feedback = app_private.clean_text(p_technical_feedback, 4000),
      practice_recommendations = app_private.clean_text(p_practice, 4000),
      progress_summary = app_private.clean_text(p_progress_summary, 4000),
      progress_rating = p_progress_rating,
      published_at = case when v_first_publish then now() else n.published_at end
    where id = p_id;
    v_id := p_id;
  end if;

  if v_private is null then
    delete from public.coaching_private_notes where coaching_note_id = v_id;
  else
    insert into public.coaching_private_notes (coaching_note_id, coach_notes) values (v_id, v_private)
    on conflict (coaching_note_id) do update set coach_notes = excluded.coach_notes;
  end if;

  if v_first_publish then
    perform app_private.notify_family(p_student_id, 'coaching_feedback',
      'Lesson notes from ' || coalesce(app_private.coach_name(v_coach), 'your coach'),
      'Your coach shared notes from the lesson on ' || to_char(p_lesson_date, 'DD Mon YYYY') || '.',
      'progress', jsonb_build_object('student_id', p_student_id, 'note_id', v_id));
  end if;
  return v_id;
end;
$$;

-- Drafts can be deleted by their coach; shared notes only by coaching staff.
create or replace function public.delete_coaching_note(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n public.coaching_notes%rowtype;
begin
  select * into n from public.coaching_notes where id = p_id for update;
  if n.id is null or not (app_private.has_permission('coaching.manage')
                          or (coalesce(n.coach_id = app_private.my_coach_id(), false) and n.published_at is null)) then
    raise exception 'Only a draft can be deleted by its coach' using errcode = 'P0001', hint = 'NOTE_SHARED';
  end if;
  delete from public.coaching_notes where id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Assessments (scores: up to 20 named areas, each a whole number 1–10)
-- -----------------------------------------------------------------------------
create or replace function app_private.check_scores(p jsonb)
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  k text;
  v jsonb;
  n integer := 0;
  out jsonb := '{}'::jsonb;
begin
  if p is null then return '{}'::jsonb; end if;
  if jsonb_typeof(p) <> 'object' then
    raise exception 'Scores must be named areas' using errcode = 'P0001', hint = 'SCORES_INVALID';
  end if;
  for k, v in select * from jsonb_each(p) loop
    n := n + 1;
    if n > 20 or char_length(btrim(k)) not between 1 and 40 or jsonb_typeof(v) <> 'number'
       or (v::text)::numeric <> trunc((v::text)::numeric) or (v::text)::numeric not between 1 and 10 then
      raise exception 'Each score is a whole number from 1 to 10' using errcode = 'P0001', hint = 'SCORES_INVALID';
    end if;
    out := out || jsonb_build_object(btrim(k), (v::text)::integer);
  end loop;
  return out;
end;
$$;

create or replace function public.save_assessment(
  p_id          uuid,
  p_student_id  uuid,
  p_booking_id  uuid,
  p_stage       public.nusa_stage,
  p_type        public.assessment_type,
  p_assessed_on date,
  p_scores      jsonb,
  p_strengths   text,
  p_weaknesses  text,
  p_goals       text,
  p_summary     text,
  p_handicap    numeric,
  p_share       boolean,
  p_coach_id    uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  a public.assessments%rowtype;
  v_coach uuid;
  v_id uuid;
  v_scores jsonb := app_private.check_scores(p_scores);
  v_first_share boolean;
begin
  if p_id is not null then
    select * into a from public.assessments where id = p_id for update;
    if a.id is null or not (app_private.has_permission('coaching.manage')
                            or coalesce(a.coach_id = app_private.my_coach_id(), false)) then
      raise exception 'You cannot edit this assessment' using errcode = '42501';
    end if;
    if a.student_id <> p_student_id then
      raise exception 'An assessment cannot move to another student' using errcode = '42501';
    end if;
    v_coach := a.coach_id;
  else
    if not app_private.can_coach_student(p_student_id) then
      raise exception 'You do not coach this student' using errcode = '42501';
    end if;
    v_coach := app_private.record_coach(p_student_id, p_coach_id, p_booking_id);
  end if;
  perform app_private.check_record_booking(p_booking_id, p_student_id, v_coach);
  if p_type is null then
    raise exception 'Choose the type of assessment' using errcode = '22023';
  end if;
  if p_assessed_on is null or p_assessed_on > app_private.kl_today() or p_assessed_on < app_private.kl_today() - 366 then
    raise exception 'The date must be in the last year and not in the future' using errcode = 'P0001', hint = 'NOTE_DATE';
  end if;
  if p_handicap is not null and p_handicap not between -10 and 54 then
    raise exception 'Handicap must be between -10 and 54' using errcode = 'P0001', hint = 'HANDICAP_RANGE';
  end if;
  if (coalesce(p_share, false) or a.shared_at is not null) and v_scores = '{}'::jsonb
     and app_private.clean_text(p_summary, 4000) is null and app_private.clean_text(p_strengths, 4000) is null then
    raise exception 'Add scores or a summary before sharing' using errcode = 'P0001', hint = 'NOTE_EMPTY';
  end if;

  if p_id is null then
    insert into public.assessments (student_id, coach_id, booking_id, stage, assessment_type, assessed_on, scores,
      strengths, weaknesses, goals, summary, handicap, shared_at, created_by)
    values (p_student_id, v_coach, p_booking_id, coalesce(p_stage, 'nurture'), p_type, p_assessed_on, v_scores,
      app_private.clean_text(p_strengths, 4000), app_private.clean_text(p_weaknesses, 4000),
      app_private.clean_text(p_goals, 4000), app_private.clean_text(p_summary, 4000), p_handicap,
      case when coalesce(p_share, false) then now() end, auth.uid())
    returning id into v_id;
    v_first_share := coalesce(p_share, false);
  else
    v_first_share := coalesce(p_share, false) and a.shared_at is null;
    update public.assessments set
      booking_id = p_booking_id, stage = coalesce(p_stage, a.stage), assessment_type = p_type,
      assessed_on = p_assessed_on, scores = v_scores,
      strengths = app_private.clean_text(p_strengths, 4000), weaknesses = app_private.clean_text(p_weaknesses, 4000),
      goals = app_private.clean_text(p_goals, 4000), summary = app_private.clean_text(p_summary, 4000),
      handicap = p_handicap,
      shared_at = case when v_first_share then now() else a.shared_at end
    where id = p_id;
    v_id := p_id;
  end if;

  -- A shared assessment with a handicap keeps the student's handicap current
  -- (only when it is the latest assessment that has one).
  if (coalesce(p_share, false) or a.shared_at is not null) and p_handicap is not null
     and not exists (select 1 from public.assessments x
                     where x.student_id = p_student_id and x.handicap is not null and x.shared_at is not null
                       and x.id <> v_id and x.assessed_on > p_assessed_on) then
    update public.students set handicap = p_handicap where id = p_student_id;
  end if;

  if v_first_share then
    perform app_private.notify_family(p_student_id, 'coaching_feedback',
      'New assessment from ' || coalesce(app_private.coach_name(v_coach), 'your coach'),
      'Your ' || replace(p_type::text, '_', ' ') || ' assessment is ready to read.',
      'progress', jsonb_build_object('student_id', p_student_id, 'assessment_id', v_id));
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_assessment(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  a public.assessments%rowtype;
begin
  select * into a from public.assessments where id = p_id for update;
  if a.id is null or not (app_private.has_permission('coaching.manage')
                          or (coalesce(a.coach_id = app_private.my_coach_id(), false) and a.shared_at is null)) then
    raise exception 'Only a draft can be deleted by its coach' using errcode = 'P0001', hint = 'NOTE_SHARED';
  end if;
  delete from public.assessments where id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Milestones
-- -----------------------------------------------------------------------------
create or replace function public.save_milestone(
  p_id uuid, p_student_id uuid, p_stage public.nusa_stage, p_title text, p_description text, p_target_date date)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  m public.student_milestones%rowtype;
  v_id uuid;
  v_title text := app_private.clean_text(p_title, 160);
begin
  if p_id is not null then
    select * into m from public.student_milestones where id = p_id for update;
    if m.id is null or m.student_id <> p_student_id then
      raise exception 'Milestone not found' using errcode = '42501';
    end if;
  end if;
  if not app_private.can_coach_student(p_student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  if v_title is null or char_length(v_title) < 2 then
    raise exception 'Give the milestone a title' using errcode = 'P0001', hint = 'TITLE_REQUIRED';
  end if;
  if p_target_date is not null and p_target_date > app_private.kl_today() + 1100 then
    raise exception 'Target date is too far ahead' using errcode = 'P0001', hint = 'TARGET_DATE';
  end if;
  if p_id is null then
    insert into public.student_milestones (student_id, coach_id, stage, title, description, target_date)
    values (p_student_id, app_private.my_coach_id(), coalesce(p_stage, 'nurture'), v_title,
            app_private.clean_text(p_description, 2000), p_target_date)
    returning id into v_id;
  else
    update public.student_milestones
    set stage = coalesce(p_stage, m.stage), title = v_title,
        description = app_private.clean_text(p_description, 2000), target_date = p_target_date
    where id = p_id;
    v_id := p_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.set_milestone_achieved(p_id uuid, p_achieved boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.student_milestones%rowtype;
begin
  select * into m from public.student_milestones where id = p_id for update;
  if m.id is null or not app_private.can_coach_student(m.student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  if coalesce(p_achieved, false) = (m.achieved_at is not null) then return; end if;
  update public.student_milestones
  set achieved_at = case when p_achieved then now() end,
      achieved_by = case when p_achieved then auth.uid() end
  where id = p_id;
  if p_achieved then
    perform app_private.notify_family(m.student_id, 'coaching_feedback',
      'Milestone reached: ' || m.title,
      'Well done! Your coach marked this milestone as achieved.',
      'progress', jsonb_build_object('student_id', m.student_id, 'milestone_id', m.id));
  end if;
end;
$$;

create or replace function public.delete_milestone(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m public.student_milestones%rowtype;
begin
  select * into m from public.student_milestones where id = p_id for update;
  if m.id is null or not app_private.can_coach_student(m.student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  if m.achieved_at is not null and not app_private.has_permission('coaching.manage') then
    raise exception 'An achieved milestone stays on the record' using errcode = 'P0001', hint = 'MILESTONE_ACHIEVED';
  end if;
  delete from public.student_milestones where id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Drill library
-- Staff with drills.manage keep the academy library; any coach can add their
-- own drills (not in the library, visible to coaches and to students they
-- assign it to).
-- -----------------------------------------------------------------------------
create or replace function public.save_drill(
  p_id               uuid,
  p_title            text,
  p_category         public.drill_category,
  p_description      text,
  p_difficulty       public.difficulty,
  p_objectives       text,
  p_repetitions      integer,
  p_duration_minutes integer,
  p_video_url        text,
  p_stage            public.nusa_stage,
  p_is_library       boolean,
  p_is_active        boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drills%rowtype;
  v_manage boolean := app_private.has_permission('drills.manage');
  v_title text := app_private.clean_text(p_title, 120);
  v_url text := nullif(btrim(coalesce(p_video_url, '')), '');
  v_id uuid;
begin
  if not v_manage and app_private.my_coach_id() is null then
    raise exception 'Only coaches and drill managers can add drills' using errcode = '42501';
  end if;
  if p_id is not null then
    select * into d from public.drills where id = p_id for update;
    if d.id is null or not (v_manage or d.created_by = auth.uid()) then
      raise exception 'You cannot edit this drill' using errcode = '42501';
    end if;
  end if;
  if v_title is null or char_length(v_title) < 2 then
    raise exception 'Give the drill a title' using errcode = 'P0001', hint = 'TITLE_REQUIRED';
  end if;
  if p_category is null then
    raise exception 'Choose a category' using errcode = '22023';
  end if;
  if v_url is not null and (v_url !~ '^https://[^\s]+$' or char_length(v_url) > 500) then
    raise exception 'The video link must start with https://' using errcode = 'P0001', hint = 'URL_INVALID';
  end if;
  if p_repetitions is not null and p_repetitions not between 1 and 1000 then
    raise exception 'Repetitions must be 1 to 1000' using errcode = '22023';
  end if;
  if p_duration_minutes is not null and p_duration_minutes not between 1 and 240 then
    raise exception 'Minutes must be 1 to 240' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.drills (title, category, description, difficulty, objectives, repetitions, duration_minutes,
      video_url, nusa_stage, is_library, is_active, created_by)
    values (v_title, p_category, coalesce(app_private.clean_text(p_description, 4000), ''), coalesce(p_difficulty, 'beginner'),
      app_private.clean_text(p_objectives, 2000), p_repetitions, p_duration_minutes, v_url,
      coalesce(p_stage, 'strengthen'), v_manage and coalesce(p_is_library, true), coalesce(p_is_active, true), auth.uid())
    returning id into v_id;
  else
    update public.drills set
      title = v_title, category = p_category, description = coalesce(app_private.clean_text(p_description, 4000), ''),
      difficulty = coalesce(p_difficulty, d.difficulty), objectives = app_private.clean_text(p_objectives, 2000),
      repetitions = p_repetitions, duration_minutes = p_duration_minutes, video_url = v_url,
      nusa_stage = coalesce(p_stage, d.nusa_stage),
      is_library = case when v_manage then coalesce(p_is_library, d.is_library) else d.is_library end,
      is_active = coalesce(p_is_active, d.is_active)
    where id = p_id;
    v_id := p_id;
  end if;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Drill assignments and practice
-- -----------------------------------------------------------------------------
create or replace function public.assign_drill(
  p_drill_id uuid, p_student_id uuid, p_instructions text, p_target_repetitions integer, p_due_on date,
  p_booking_id uuid default null, p_coach_id uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  d public.drills%rowtype;
  v_coach uuid;
  v_id uuid;
begin
  if not app_private.can_coach_student(p_student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  select * into d from public.drills where id = p_drill_id;
  if d.id is null or not d.is_active or not (d.is_library or d.created_by = auth.uid()
                                             or app_private.has_permission('drills.manage')) then
    raise exception 'This drill is not available' using errcode = 'P0001', hint = 'DRILL_UNAVAILABLE';
  end if;
  if exists (select 1 from public.students s where s.id = p_student_id and s.status <> 'active') then
    raise exception 'This student is not active' using errcode = 'P0001', hint = 'STUDENT_INACTIVE';
  end if;
  v_coach := app_private.record_coach(p_student_id, p_coach_id, p_booking_id);
  perform app_private.check_record_booking(p_booking_id, p_student_id, v_coach);
  if p_target_repetitions is not null and p_target_repetitions not between 1 and 10000 then
    raise exception 'Target must be 1 to 10,000' using errcode = '22023';
  end if;
  if p_due_on is not null and (p_due_on < app_private.kl_today() or p_due_on > app_private.kl_today() + 366) then
    raise exception 'The due date must be today or later (within a year)' using errcode = 'P0001', hint = 'DUE_DATE';
  end if;
  if exists (select 1 from public.student_drills x where x.drill_id = p_drill_id and x.student_id = p_student_id
             and x.status in ('assigned', 'in_progress')) then
    raise exception 'This drill is already assigned and open' using errcode = 'P0001', hint = 'DRILL_ALREADY_ASSIGNED';
  end if;
  insert into public.student_drills (drill_id, student_id, coach_id, booking_id, instructions, target_repetitions,
                                     due_on, assigned_by)
  values (p_drill_id, p_student_id, v_coach, p_booking_id, app_private.clean_text(p_instructions, 2000),
          p_target_repetitions, p_due_on, auth.uid())
  returning id into v_id;
  perform app_private.notify_family(p_student_id, 'drill_assigned', 'New drill: ' || d.title,
    coalesce('Due ' || to_char(p_due_on, 'DD Mon') || '. ', '') || 'Log your practice in the app.',
    'practice', jsonb_build_object('student_id', p_student_id, 'student_drill_id', v_id));
  return v_id;
end;
$$;

-- Coach edits the plan, cancels it, or reviews a finished drill.
create or replace function public.update_drill_assignment(
  p_id uuid, p_instructions text, p_target_repetitions integer, p_due_on date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  sd public.student_drills%rowtype;
begin
  select * into sd from public.student_drills where id = p_id for update;
  if sd.id is null or not app_private.can_coach_student(sd.student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  if sd.status in ('reviewed', 'cancelled') then
    raise exception 'This drill is closed' using errcode = 'P0001', hint = 'DRILL_CLOSED';
  end if;
  if p_target_repetitions is not null and p_target_repetitions not between 1 and 10000 then
    raise exception 'Target must be 1 to 10,000' using errcode = '22023';
  end if;
  if p_due_on is not null and p_due_on is distinct from sd.due_on
     and (p_due_on < app_private.kl_today() or p_due_on > app_private.kl_today() + 366) then
    raise exception 'The due date must be today or later (within a year)' using errcode = 'P0001', hint = 'DUE_DATE';
  end if;
  update public.student_drills
  set instructions = app_private.clean_text(p_instructions, 2000), target_repetitions = p_target_repetitions, due_on = p_due_on
  where id = p_id;
end;
$$;

create or replace function public.cancel_drill_assignment(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  sd public.student_drills%rowtype;
begin
  select * into sd from public.student_drills where id = p_id for update;
  if sd.id is null or not app_private.can_coach_student(sd.student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  if sd.status in ('reviewed', 'cancelled') then
    raise exception 'This drill is closed' using errcode = 'P0001', hint = 'DRILL_CLOSED';
  end if;
  update public.student_drills set status = 'cancelled' where id = p_id;
end;
$$;

create or replace function public.review_drill(p_id uuid, p_review text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  sd public.student_drills%rowtype;
  v_title text;
begin
  select * into sd from public.student_drills where id = p_id for update;
  if sd.id is null or not app_private.can_coach_student(sd.student_id) then
    raise exception 'You do not coach this student' using errcode = '42501';
  end if;
  if sd.status in ('reviewed', 'cancelled') then
    raise exception 'This drill is closed' using errcode = 'P0001', hint = 'DRILL_CLOSED';
  end if;
  if app_private.clean_text(p_review, 2000) is null then
    raise exception 'Write a short review' using errcode = 'P0001', hint = 'REVIEW_REQUIRED';
  end if;
  update public.student_drills
  set status = 'reviewed', coach_review = app_private.clean_text(p_review, 2000), reviewed_at = now(),
      completed_at = coalesce(completed_at, now())
  where id = p_id;
  select title into v_title from public.drills where id = sd.drill_id;
  perform app_private.notify_family(sd.student_id, 'coaching_feedback', 'Coach reviewed: ' || coalesce(v_title, 'drill'),
    left(app_private.clean_text(p_review, 2000), 300), 'practice',
    jsonb_build_object('student_id', sd.student_id, 'student_drill_id', p_id));
end;
$$;

-- The student (or guardian) logs practice; optionally marks the drill done.
create or replace function public.log_practice(
  p_student_drill_id uuid,
  p_practised_on     date,
  p_repetitions      integer,
  p_duration_minutes integer,
  p_success_rate     integer,
  p_feedback         text,
  p_mark_complete    boolean default false,
  p_rating           integer default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  sd public.student_drills%rowtype;
  v_id uuid;
  v_title text;
begin
  select * into sd from public.student_drills where id = p_student_drill_id for update;
  if sd.id is null or not coalesce(sd.student_id = any (app_private.my_student_ids()), false) then
    raise exception 'This drill is not yours' using errcode = '42501';
  end if;
  if sd.status in ('reviewed', 'cancelled') then
    raise exception 'This drill is closed' using errcode = 'P0001', hint = 'DRILL_CLOSED';
  end if;
  if p_practised_on is null or p_practised_on > app_private.kl_today() or p_practised_on < app_private.kl_today() - 60 then
    raise exception 'The practice date must be in the last 60 days' using errcode = 'P0001', hint = 'PRACTICE_DATE';
  end if;
  if p_repetitions is null and p_duration_minutes is null then
    raise exception 'Enter repetitions or minutes' using errcode = 'P0001', hint = 'PRACTICE_EMPTY';
  end if;
  if p_repetitions is not null and p_repetitions not between 0 and 10000
     or p_duration_minutes is not null and p_duration_minutes not between 0 and 600
     or p_success_rate is not null and p_success_rate not between 0 and 100
     or p_rating is not null and p_rating not between 1 and 5 then
    raise exception 'A number is out of range' using errcode = '22023';
  end if;
  insert into public.practice_logs (student_drill_id, practised_on, repetitions, duration_minutes, success_rate, feedback, logged_by)
  values (p_student_drill_id, p_practised_on, p_repetitions, p_duration_minutes, p_success_rate,
          app_private.clean_text(p_feedback, 2000), auth.uid())
  returning id into v_id;

  if coalesce(p_mark_complete, false) and sd.status <> 'completed' then
    update public.student_drills
    set status = 'completed', completed_at = now(), student_rating = coalesce(p_rating, student_rating),
        student_feedback = coalesce(app_private.clean_text(p_feedback, 2000), student_feedback)
    where id = sd.id;
    select title into v_title from public.drills where id = sd.drill_id;
    insert into public.notifications (recipient_id, type, title, body, link, data)
    select c.profile_id, 'system', left('Drill done: ' || coalesce(v_title, 'drill'), 160),
           left(app_private.student_name(sd.student_id) || ' finished this drill and is waiting for your review.', 1000),
           '/coach/students/' || sd.student_id || '?tab=drills', jsonb_build_object('student_drill_id', sd.id)
    from public.coaches c where c.id = sd.coach_id and c.profile_id is not null and c.profile_id is distinct from auth.uid();
  elsif sd.status = 'assigned' then
    update public.student_drills set status = 'in_progress' where id = sd.id;
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_practice_log(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_logged_by uuid;
  v_status public.drill_status;
begin
  select pl.logged_by, sd.status into v_logged_by, v_status
  from public.practice_logs pl join public.student_drills sd on sd.id = pl.student_drill_id
  where pl.id = p_id;
  if v_logged_by is null or v_logged_by <> auth.uid() then
    raise exception 'Only the person who logged it can delete it' using errcode = '42501';
  end if;
  if v_status in ('reviewed', 'cancelled') then
    raise exception 'This drill is closed' using errcode = 'P0001', hint = 'DRILL_CLOSED';
  end if;
  delete from public.practice_logs where id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 10. Video consent
-- -----------------------------------------------------------------------------
-- The student (adult) or a guardian gives it in the app; staff record one
-- given on paper / verbally / by email.
create or replace function public.give_video_consent(
  p_student_id uuid, p_method text default 'in_app', p_given_by text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_version text := (select value #>> '{}' from public.system_settings where key = 'privacy.policy_version');
  v_family boolean := coalesce(p_student_id = any (app_private.my_student_ids()), false);
begin
  if not exists (select 1 from public.students where id = p_student_id) then
    raise exception 'Student not found' using errcode = 'P0001', hint = 'STUDENT_NOT_FOUND';
  end if;
  if app_private.has_video_consent(p_student_id) then return; end if;
  if coalesce(p_method, 'in_app') = 'in_app' then
    if not v_family then
      raise exception 'Only the student or a guardian can give this consent in the app' using errcode = '42501';
    end if;
    if exists (select 1 from public.students s where s.id = p_student_id and s.is_junior)
       and app_private.my_parent_id() is null then
      raise exception 'A parent or guardian must give consent for a junior' using errcode = 'P0001', hint = 'CONSENT_REQUIRED';
    end if;
    insert into public.consent_records (profile_id, student_id, consent_type, policy_version)
    values (auth.uid(), p_student_id, 'video_recording', coalesce(v_version, 'unknown'));
  else
    if not app_private.has_permission('students.manage') then
      raise exception 'Recording consent for a student needs Manage students' using errcode = '42501';
    end if;
    if p_method not in ('paper_form', 'verbal', 'email') or app_private.clean_text(p_given_by, 120) is null
       or char_length(btrim(p_given_by)) < 2 then
      raise exception 'Say how consent was given and by whom' using errcode = 'P0001', hint = 'CONSENT_DETAILS';
    end if;
    insert into public.consent_records (student_id, consent_type, policy_version, recorded_by, consent_method, given_by_name)
    values (p_student_id, 'video_recording', coalesce(v_version, 'unknown'), auth.uid(), p_method, btrim(p_given_by));
  end if;
end;
$$;

-- Which of these students have video consent (only students the caller can see).
create or replace function public.video_consent_status(p_student_ids uuid[])
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select sid from unnest(coalesce(p_student_ids, '{}')) sid
  where coalesce(app_private.can_view_student(sid), false)
    and app_private.has_video_consent(sid);
$$;

-- -----------------------------------------------------------------------------
-- 11. Swing videos
-- Upload: start_video_upload makes the record (status uploading) and returns
-- the only path the caller may upload to; the browser uploads the file
-- (resumable, straight to private storage); finish_video_upload checks the
-- file is there and marks the video ready. Playback uses short-lived signed
-- links, which storage only signs for rows the caller can read.
-- -----------------------------------------------------------------------------
create or replace function public.start_video_upload(
  p_student_id  uuid,
  p_mime_type   text,
  p_size_bytes  bigint,
  p_title       text,
  p_camera_angle public.camera_angle,
  p_club        text,
  p_captured_on date,
  p_booking_id  uuid default null,
  p_note_id     uuid default null,
  p_shared      boolean default true)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_family boolean := coalesce(p_student_id = any (app_private.my_student_ids()), false);
  v_coach boolean := app_private.can_coach_student(p_student_id);
  v_max bigint := app_private.setting_int('videos.max_upload_mb', 500)::bigint * 1024 * 1024;
  v_id uuid := gen_random_uuid();
  v_ext text;
  v_path text;
begin
  if not (v_family or v_coach) then
    raise exception 'You cannot add videos for this student' using errcode = '42501';
  end if;
  if exists (select 1 from public.students s where s.id = p_student_id and s.status = 'archived') then
    raise exception 'This student is archived' using errcode = 'P0001', hint = 'STUDENT_INACTIVE';
  end if;
  if not app_private.has_video_consent(p_student_id) then
    raise exception 'Video consent is needed first' using errcode = 'P0001', hint = 'VIDEO_CONSENT_REQUIRED';
  end if;
  v_ext := case p_mime_type when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' end;
  if v_ext is null then
    raise exception 'Upload an MP4, MOV or WEBM video' using errcode = 'P0001', hint = 'VIDEO_TYPE';
  end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > v_max then
    raise exception 'The video is too large' using errcode = 'P0001', hint = 'VIDEO_TOO_LARGE';
  end if;
  if p_captured_on is not null and (p_captured_on > app_private.kl_today() or p_captured_on < app_private.kl_today() - 3660) then
    raise exception 'The recording date is not valid' using errcode = 'P0001', hint = 'VIDEO_DATE';
  end if;
  if p_booking_id is not null and not exists (
       select 1 from public.bookings b where b.id = p_booking_id and b.student_id = p_student_id) then
    raise exception 'That lesson is not this student''s' using errcode = 'P0001', hint = 'RECORD_BOOKING';
  end if;
  if p_note_id is not null and not exists (
       select 1 from public.coaching_notes n where n.id = p_note_id and n.student_id = p_student_id) then
    raise exception 'That lesson note is not this student''s' using errcode = 'P0001', hint = 'RECORD_BOOKING';
  end if;
  -- Unfinished uploads older than a day are failed; at most 5 open per person.
  update public.swing_videos set status = 'failed'
  where uploaded_by = auth.uid() and status = 'uploading' and created_at < now() - interval '1 day';
  if (select count(*) from public.swing_videos where uploaded_by = auth.uid() and status = 'uploading') >= 5 then
    raise exception 'Too many unfinished uploads' using errcode = 'P0001', hint = 'VIDEO_PENDING_LIMIT';
  end if;
  v_path := p_student_id || '/' || v_id || '.' || v_ext;
  insert into public.swing_videos (id, student_id, booking_id, coaching_note_id, uploaded_by, storage_path, mime_type,
                                   size_bytes, title, camera_angle, club, captured_on, is_shared, status)
  values (v_id, p_student_id, p_booking_id, p_note_id, auth.uid(), v_path, p_mime_type, p_size_bytes,
          app_private.clean_text(p_title, 120), p_camera_angle, app_private.clean_text(p_club, 40),
          coalesce(p_captured_on, app_private.kl_today()),
          case when v_coach and not v_family then coalesce(p_shared, true) else true end, 'uploading');
  return jsonb_build_object('id', v_id, 'path', v_path, 'bucket', 'swing-videos');
end;
$$;

create or replace function public.finish_video_upload(p_id uuid, p_duration_seconds numeric default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.swing_videos%rowtype;
  v_size bigint;
begin
  select * into v from public.swing_videos where id = p_id for update;
  if v.id is null or v.uploaded_by is distinct from auth.uid() then
    raise exception 'This upload is not yours' using errcode = '42501';
  end if;
  if v.status = 'ready' then return; end if;
  select coalesce((o.metadata ->> 'size')::bigint, v.size_bytes) into v_size
  from storage.objects o where o.bucket_id = 'swing-videos' and o.name = v.storage_path;
  if not found then
    raise exception 'The file has not arrived yet' using errcode = 'P0001', hint = 'VIDEO_NOT_UPLOADED';
  end if;
  update public.swing_videos
  set status = 'ready', size_bytes = greatest(v_size, 1),
      duration_seconds = case when p_duration_seconds > 0 and p_duration_seconds < 100000 then round(p_duration_seconds, 1) end
  where id = p_id;
  if coalesce(v.student_id = any (app_private.my_student_ids()), false) then
    perform app_private.notify_coaches(v.student_id, 'system',
      app_private.student_name(v.student_id) || ' uploaded a swing video',
      coalesce(v.title, 'New swing video') || ' — ready for your feedback.',
      '/coach/students/' || v.student_id || '?tab=videos', jsonb_build_object('video_id', v.id));
  elsif v.is_shared then
    perform app_private.notify_family(v.student_id, 'coaching_feedback', 'New swing video from your coach',
      coalesce(v.title, 'Swing video') || ' is ready to watch.', 'progress?tab=videos',
      jsonb_build_object('student_id', v.student_id, 'video_id', v.id));
  end if;
end;
$$;

create or replace function public.save_video_feedback(
  p_id uuid, p_feedback text, p_observations text, p_shared boolean,
  p_title text default null, p_camera_angle public.camera_angle default null, p_club text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.swing_videos%rowtype;
  v_first boolean;
begin
  select * into v from public.swing_videos where id = p_id for update;
  if v.id is null or not app_private.can_coach_student(v.student_id) then
    raise exception 'Only the student''s coach can give video feedback' using errcode = '42501';
  end if;
  if v.status <> 'ready' then
    raise exception 'The video is not uploaded yet' using errcode = 'P0001', hint = 'VIDEO_NOT_UPLOADED';
  end if;
  v_first := v.coach_feedback is null and app_private.clean_text(p_feedback, 4000) is not null;
  update public.swing_videos
  set coach_feedback = app_private.clean_text(p_feedback, 4000),
      technical_observations = app_private.clean_text(p_observations, 4000),
      -- A video the family uploaded always stays visible to them.
      is_shared = case when v.uploaded_by is not null
                        and exists (select 1 from public.students s where s.id = v.student_id and s.profile_id = v.uploaded_by)
                        or exists (select 1 from public.parent_students ps join public.parents pa on pa.id = ps.parent_id
                                   where ps.student_id = v.student_id and pa.profile_id = v.uploaded_by)
                       then true else coalesce(p_shared, v.is_shared) end,
      title = coalesce(app_private.clean_text(p_title, 120), v.title),
      camera_angle = coalesce(p_camera_angle, v.camera_angle),
      club = coalesce(app_private.clean_text(p_club, 40), v.club)
  where id = p_id;
  if v_first and coalesce(p_shared, v.is_shared) then
    perform app_private.notify_family(v.student_id, 'coaching_feedback', 'Coach feedback on your swing video',
      left(app_private.clean_text(p_feedback, 4000), 300), 'progress?tab=videos',
      jsonb_build_object('student_id', v.student_id, 'video_id', v.id));
  end if;
end;
$$;

-- Removes the record. The browser removes the file first (storage allows it
-- for the same people), so no file is left without a record.
create or replace function public.delete_swing_video(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_path text;
begin
  select storage_path into v_path from public.swing_videos where id = p_id;
  if v_path is null or not app_private.can_delete_video(v_path) then
    raise exception 'You cannot delete this video' using errcode = '42501';
  end if;
  delete from public.swing_videos where id = p_id;
end;
$$;

-- Storage: uploads only to a path handed out by start_video_upload (by the same
-- person, while uploading); deletes by the people allowed to delete the video.
drop policy if exists "swing videos: upload" on storage.objects;
create policy "swing videos: upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'swing-videos' and exists (
    select 1 from public.swing_videos v
    where v.storage_path = storage.objects.name
      and v.uploaded_by = (select auth.uid())
      and v.status = 'uploading'));

drop policy if exists "swing videos: delete" on storage.objects;
create policy "swing videos: delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'swing-videos' and (select app_private.can_delete_video(storage.objects.name)));

-- Resumable uploads (TUS) also need to read their own in-progress object.
drop policy if exists "swing videos: read" on storage.objects;
create policy "swing videos: read"
  on storage.objects for select to authenticated
  using (bucket_id = 'swing-videos' and exists (
    select 1 from public.swing_videos v
    where v.storage_path = storage.objects.name
      and (v.status = 'ready' or v.uploaded_by = (select auth.uid()))));

-- Family may see the coaching record of a video that belongs to them only
-- when shared; rows still uploading are visible only to the uploader.
drop policy if exists swing_videos_select on public.swing_videos;
create policy swing_videos_select on public.swing_videos for select to authenticated
  using (uploaded_by = (select auth.uid())
         or (status = 'ready' and (
              (select app_private.has_permission('coaching.view_all'))
              or student_id = any ((select app_private.coach_student_ids())::uuid[])
              or (is_shared and student_id = any ((select app_private.my_student_ids())::uuid[])))));

-- -----------------------------------------------------------------------------
-- 12. Grants
-- -----------------------------------------------------------------------------
revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated, service_role;

revoke all on function public.set_student_stage(uuid, public.nusa_stage) from public, anon;
revoke all on function public.save_coaching_note(uuid, uuid, uuid, public.nusa_stage, date, text, text, text, text, text, integer, text, boolean, uuid) from public, anon;
revoke all on function public.delete_coaching_note(uuid) from public, anon;
revoke all on function public.save_assessment(uuid, uuid, uuid, public.nusa_stage, public.assessment_type, date, jsonb, text, text, text, text, numeric, boolean, uuid) from public, anon;
revoke all on function public.delete_assessment(uuid) from public, anon;
revoke all on function public.save_milestone(uuid, uuid, public.nusa_stage, text, text, date) from public, anon;
revoke all on function public.set_milestone_achieved(uuid, boolean) from public, anon;
revoke all on function public.delete_milestone(uuid) from public, anon;
revoke all on function public.save_drill(uuid, text, public.drill_category, text, public.difficulty, text, integer, integer, text, public.nusa_stage, boolean, boolean) from public, anon;
revoke all on function public.assign_drill(uuid, uuid, text, integer, date, uuid, uuid) from public, anon;
revoke all on function public.update_drill_assignment(uuid, text, integer, date) from public, anon;
revoke all on function public.cancel_drill_assignment(uuid) from public, anon;
revoke all on function public.review_drill(uuid, text) from public, anon;
revoke all on function public.log_practice(uuid, date, integer, integer, integer, text, boolean, integer) from public, anon;
revoke all on function public.delete_practice_log(uuid) from public, anon;
revoke all on function public.give_video_consent(uuid, text, text) from public, anon;
revoke all on function public.start_video_upload(uuid, text, bigint, text, public.camera_angle, text, date, uuid, uuid, boolean) from public, anon;
revoke all on function public.finish_video_upload(uuid, numeric) from public, anon;
revoke all on function public.save_video_feedback(uuid, text, text, boolean, text, public.camera_angle, text) from public, anon;
revoke all on function public.delete_swing_video(uuid) from public, anon;
revoke all on function public.video_consent_status(uuid[]) from public, anon;

grant execute on function public.set_student_stage(uuid, public.nusa_stage) to authenticated;
grant execute on function public.save_coaching_note(uuid, uuid, uuid, public.nusa_stage, date, text, text, text, text, text, integer, text, boolean, uuid) to authenticated;
grant execute on function public.delete_coaching_note(uuid) to authenticated;
grant execute on function public.save_assessment(uuid, uuid, uuid, public.nusa_stage, public.assessment_type, date, jsonb, text, text, text, text, numeric, boolean, uuid) to authenticated;
grant execute on function public.delete_assessment(uuid) to authenticated;
grant execute on function public.save_milestone(uuid, uuid, public.nusa_stage, text, text, date) to authenticated;
grant execute on function public.set_milestone_achieved(uuid, boolean) to authenticated;
grant execute on function public.delete_milestone(uuid) to authenticated;
grant execute on function public.save_drill(uuid, text, public.drill_category, text, public.difficulty, text, integer, integer, text, public.nusa_stage, boolean, boolean) to authenticated;
grant execute on function public.assign_drill(uuid, uuid, text, integer, date, uuid, uuid) to authenticated;
grant execute on function public.update_drill_assignment(uuid, text, integer, date) to authenticated;
grant execute on function public.cancel_drill_assignment(uuid) to authenticated;
grant execute on function public.review_drill(uuid, text) to authenticated;
grant execute on function public.log_practice(uuid, date, integer, integer, integer, text, boolean, integer) to authenticated;
grant execute on function public.delete_practice_log(uuid) to authenticated;
grant execute on function public.give_video_consent(uuid, text, text) to authenticated;
grant execute on function public.start_video_upload(uuid, text, bigint, text, public.camera_angle, text, date, uuid, uuid, boolean) to authenticated;
grant execute on function public.finish_video_upload(uuid, numeric) to authenticated;
grant execute on function public.save_video_feedback(uuid, text, text, boolean, text, public.camera_angle, text) to authenticated;
grant execute on function public.delete_swing_video(uuid) to authenticated;
grant execute on function public.video_consent_status(uuid[]) to authenticated;

-- =============================================================================
-- NUSA Golf Academy · Migration 0007 · Coaching records (NUSA Journey),
-- assessments, milestones, drills, practice and swing videos.
-- =============================================================================

-- Lesson record. Shared with student/parent once published_at is set.
create table public.coaching_notes (
  id                       uuid primary key default gen_random_uuid(),
  booking_id               uuid references public.bookings (id) on delete set null,
  student_id               uuid not null references public.students (id) on delete cascade,
  coach_id                 uuid not null references public.coaches (id) on delete restrict,
  stage                    public.nusa_stage not null,
  lesson_date              date not null default current_date,
  lesson_objectives        text check (char_length(lesson_objectives) <= 4000),
  observations             text check (char_length(observations) <= 4000),
  technical_feedback       text check (char_length(technical_feedback) <= 4000),
  practice_recommendations text check (char_length(practice_recommendations) <= 4000),
  progress_summary         text check (char_length(progress_summary) <= 4000),
  progress_rating          smallint check (progress_rating between 1 and 5),
  published_at             timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index coaching_notes_student_idx on public.coaching_notes (student_id, lesson_date desc);
create index coaching_notes_coach_idx on public.coaching_notes (coach_id, lesson_date desc);
create unique index coaching_notes_one_per_booking on public.coaching_notes (booking_id) where booking_id is not null;
create trigger coaching_notes_updated_at before update on public.coaching_notes
  for each row execute function app_private.set_updated_at();

-- Coach-only notes, never visible to students or parents.
create table public.coaching_private_notes (
  coaching_note_id uuid primary key references public.coaching_notes (id) on delete cascade,
  coach_notes      text not null check (char_length(coach_notes) <= 4000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create trigger coaching_private_notes_updated_at before update on public.coaching_private_notes
  for each row execute function app_private.set_updated_at();

create table public.assessments (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references public.students (id) on delete cascade,
  coach_id        uuid not null references public.coaches (id) on delete restrict,
  booking_id      uuid references public.bookings (id) on delete set null,
  stage           public.nusa_stage not null,
  assessment_type public.assessment_type not null,
  assessed_on     date not null default current_date,
  scores          jsonb not null default '{}'::jsonb check (jsonb_typeof(scores) = 'object'),
  strengths       text,
  weaknesses      text,
  goals           text,
  summary         text,
  handicap        numeric(4, 1) check (handicap is null or handicap between -10 and 54),
  shared_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index assessments_student_idx on public.assessments (student_id, assessed_on desc);
create trigger assessments_updated_at before update on public.assessments
  for each row execute function app_private.set_updated_at();

create table public.student_milestones (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students (id) on delete cascade,
  coach_id    uuid references public.coaches (id) on delete set null,
  stage       public.nusa_stage not null,
  title       text not null check (char_length(title) between 2 and 160),
  description text,
  target_date date,
  achieved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index student_milestones_student_idx on public.student_milestones (student_id, stage);
create trigger student_milestones_updated_at before update on public.student_milestones
  for each row execute function app_private.set_updated_at();

create table public.drills (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (char_length(title) between 2 and 120),
  category         public.drill_category not null,
  description      text not null default '',
  difficulty       public.difficulty not null default 'beginner',
  objectives       text,
  repetitions      integer check (repetitions is null or repetitions between 1 and 1000),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 1 and 240),
  video_path       text,          -- drill-media bucket
  video_url        text check (video_url is null or video_url ~ '^https://'),
  nusa_stage       public.nusa_stage not null default 'strengthen',
  is_library       boolean not null default true,   -- false = coach's personal drill
  is_active        boolean not null default true,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index drills_category_idx on public.drills (category) where is_active;
create trigger drills_updated_at before update on public.drills
  for each row execute function app_private.set_updated_at();

create table public.student_drills (
  id                  uuid primary key default gen_random_uuid(),
  drill_id            uuid not null references public.drills (id) on delete restrict,
  student_id          uuid not null references public.students (id) on delete cascade,
  coach_id            uuid not null references public.coaches (id) on delete restrict,
  booking_id          uuid references public.bookings (id) on delete set null,
  instructions        text,
  target_repetitions  integer check (target_repetitions is null or target_repetitions between 1 and 10000),
  due_on              date,
  status              public.drill_status not null default 'assigned',
  completed_at        timestamptz,
  student_feedback    text check (char_length(student_feedback) <= 2000),
  student_rating      smallint check (student_rating between 1 and 5),
  coach_review        text,
  reviewed_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (status not in ('completed', 'reviewed') or completed_at is not null)
);
create index student_drills_student_idx on public.student_drills (student_id, status);
create index student_drills_coach_idx on public.student_drills (coach_id, status);
create trigger student_drills_updated_at before update on public.student_drills
  for each row execute function app_private.set_updated_at();

create table public.practice_logs (
  id               uuid primary key default gen_random_uuid(),
  student_drill_id uuid not null references public.student_drills (id) on delete cascade,
  practised_on     date not null default current_date,
  repetitions      integer check (repetitions is null or repetitions between 0 and 10000),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 0 and 600),
  success_rate     smallint check (success_rate between 0 and 100),
  feedback         text check (char_length(feedback) <= 2000),
  logged_by        uuid not null references public.profiles (id) on delete cascade,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index practice_logs_drill_idx on public.practice_logs (student_drill_id, practised_on desc);
create trigger practice_logs_updated_at before update on public.practice_logs
  for each row execute function app_private.set_updated_at();

create table public.swing_videos (
  id                     uuid primary key default gen_random_uuid(),
  student_id             uuid not null references public.students (id) on delete cascade,
  booking_id             uuid references public.bookings (id) on delete set null,
  coaching_note_id       uuid references public.coaching_notes (id) on delete set null,
  uploaded_by            uuid references public.profiles (id) on delete set null,
  storage_path           text not null unique,
  mime_type              text not null check (mime_type in ('video/mp4', 'video/quicktime', 'video/webm')),
  size_bytes             bigint not null check (size_bytes > 0 and size_bytes <= 2147483648),
  duration_seconds       numeric(6, 1) check (duration_seconds is null or duration_seconds > 0),
  title                  text check (char_length(title) <= 120),
  camera_angle           public.camera_angle,
  club                   text,
  captured_on            date,
  coach_feedback         text,
  technical_observations text,
  is_shared              boolean not null default true,  -- false = staff/coach only
  status                 public.video_status not null default 'uploading',
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index swing_videos_student_idx on public.swing_videos (student_id, created_at desc);
create index swing_videos_booking_idx on public.swing_videos (booking_id);
create trigger swing_videos_updated_at before update on public.swing_videos
  for each row execute function app_private.set_updated_at();

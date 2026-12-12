-- =============================================================================
-- NUSA Golf Academy · Migration 0001 · Foundation
-- Extensions, private schema, enums and shared trigger functions.
-- =============================================================================

create extension if not exists btree_gist with schema extensions;

-- Private schema: helper functions used by RLS. NOT exposed through the Data API.
create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Enums (closed vocabularies). Anything admins must extend is a table instead.
-- -----------------------------------------------------------------------------
create type public.profile_status        as enum ('active', 'invited', 'suspended', 'archived');
create type public.consent_type          as enum ('pdpa_processing', 'guardian_consent', 'video_recording', 'marketing');
create type public.student_status        as enum ('prospect', 'active', 'inactive', 'archived');
create type public.experience_level      as enum ('new_to_golf', 'beginner', 'intermediate', 'advanced', 'competitive');
create type public.guardian_relationship as enum ('mother', 'father', 'guardian', 'grandparent', 'other');
create type public.facility_type         as enum ('driving_range_bay', 'putting_green', 'short_game_area', 'bunker', 'simulator', 'studio', 'course', 'classroom', 'other');
create type public.programme_category    as enum ('private', 'semi_private', 'group', 'junior', 'performance', 'playing_lesson', 'assessment');
create type public.audience              as enum ('junior', 'adult', 'all');
create type public.purchase_status       as enum ('pending_payment', 'active', 'exhausted', 'expired', 'cancelled', 'refunded');
create type public.credit_entry_type     as enum ('purchase', 'lesson_deduction', 'lesson_reversal', 'adjustment', 'extension', 'refund', 'expiry', 'transfer_in', 'transfer_out');
create type public.session_status        as enum ('scheduled', 'completed', 'cancelled');
create type public.booking_status        as enum ('requested', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show');
create type public.booking_method        as enum ('manual_request', 'automatic', 'staff_created');
create type public.attendance_status     as enum ('present', 'late', 'absent', 'excused');
create type public.payment_status        as enum ('submitted', 'verified', 'rejected', 'refunded', 'partially_refunded');
create type public.refund_status         as enum ('requested', 'approved', 'processed', 'rejected');
create type public.nusa_stage            as enum ('nurture', 'understand', 'strengthen', 'achieve');
create type public.assessment_type       as enum ('initial', 'full_swing', 'ball_striking', 'short_game', 'putting', 'course_management', 'progress', 'on_course');
create type public.drill_category        as enum ('full_swing', 'driving', 'iron_play', 'wedge_play', 'short_game', 'putting', 'tempo', 'balance', 'course_management');
create type public.difficulty            as enum ('beginner', 'intermediate', 'advanced');
create type public.drill_status          as enum ('assigned', 'in_progress', 'completed', 'reviewed', 'cancelled');
create type public.camera_angle          as enum ('face_on', 'down_the_line', 'behind', 'other');
create type public.video_status          as enum ('uploading', 'ready', 'failed');
create type public.pay_rule_type         as enum ('per_lesson_fixed', 'hourly', 'percentage', 'group_per_session', 'group_per_student', 'custom');
create type public.earning_status        as enum ('pending', 'approved', 'paid', 'void');
create type public.statement_status      as enum ('draft', 'approved', 'paid');
create type public.notification_type     as enum (
  'booking_requested', 'booking_confirmed', 'booking_rejected', 'booking_cancelled',
  'lesson_reminder', 'package_expiring', 'credits_low', 'payment_verified', 'payment_rejected',
  'coaching_feedback', 'drill_assigned', 'system');
create type public.delivery_channel      as enum ('email', 'whatsapp', 'push');
create type public.delivery_status       as enum ('pending', 'sent', 'failed', 'skipped');

-- -----------------------------------------------------------------------------
-- Shared trigger: keep updated_at current.
-- -----------------------------------------------------------------------------
create or replace function app_private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

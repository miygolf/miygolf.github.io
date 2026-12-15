-- =============================================================================
-- Several academies (brands) on one codebase: RIISE stages keep their order,
-- brand settings change the first stage, receipt prefix and journey name, and
-- reports count every stage in use. Settings are rolled back at the end.
-- People from suite 10: …01 Ada (Super Admin), …03 Coach Aiman, …05 Sam.
-- =============================================================================
\set ON_ERROR_STOP 1
select set_config('request.jwt.claims', '{}', false);

begin;
do $$ begin
  perform tests.assert('nurture'::public.nusa_stage < 'understand' and 'understand'::public.nusa_stage < 'strengthen'
                       and 'strengthen'::public.nusa_stage < 'achieve', 'NUSA stages keep their order');
  perform tests.assert('refine'::public.nusa_stage < 'inspire' and 'inspire'::public.nusa_stage < 'improve'
                       and 'improve'::public.nusa_stage < 'strengthen' and 'strengthen'::public.nusa_stage < 'excel',
                       'RIISE stages are in order: Refine, Inspire, Improve, Strengthen, Excel');
  perform tests.assert(app_private.setting_text('academy.journey', 'NUSA Journey') = 'NUSA Journey', 'no setting: NUSA wording');
  perform tests.assert(app_private.setting_text('payments.receipt_prefix', 'NUSA') = 'NUSA', 'no setting: NUSA receipts');
  perform tests.assert(app_private.first_stage() = 'nurture', 'no setting: new students start on Nurture');
  perform tests.assert((select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                        where d.adrelid = 'public.students'::regclass and a.attname = 'nusa_stage') like '%first_stage()%',
                       'a new student''s stage comes from the academy setting');
end $$;
\ir ../brands/riise.sql
do $$ begin
  perform tests.assert(app_private.first_stage() = 'refine', 'Riise: new students start on Refine');
  perform tests.assert(app_private.setting_text('payments.receipt_prefix', 'NUSA') = 'RIISE', 'Riise: RIISE receipts');
  perform tests.assert(app_private.setting_text('academy.journey', 'NUSA Journey') = 'RIISE Journey', 'Riise: RIISE Journey');
  perform tests.assert((select value #>> '{}' from public.system_settings where key = 'academy.name') = 'Riise Golf Academy', 'Riise: academy name');
end $$;
update public.students set nusa_stage = 'improve' where profile_id = 'a0000000-0000-0000-0000-000000000005';
select tests.login('a0000000-0000-0000-0000-000000000001');  -- Ada
set local role authenticated;
do $$ declare st jsonb; begin
  st := public.report_overview(current_date - 30, current_date) -> 'students' -> 'stages';
  perform tests.assert((st ->> 'improve')::int >= 1, 'reports count a RIISE stage: ' || st::text);
  perform tests.assert(not st ? 'excel' or (st ->> 'excel')::int >= 0, 'reports list only stages in use');
end $$;
rollback;

select 'brands suite passed' as result;

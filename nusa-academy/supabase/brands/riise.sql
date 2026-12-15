-- Riise Golf Academy: brand settings. Run once, after the full setup, on the
-- Riise Supabase project only (never on Nusa Golf's).
insert into public.system_settings (key, value, description, is_public) values
  ('academy.name',            '"Riise Golf Academy"', 'Academy display name', true),
  ('academy.journey',         '"RIISE Journey"',      'Name of the coaching journey', true),
  ('journey.first_stage',     '"refine"',             'Stage a new student starts on', false),
  ('payments.receipt_prefix', '"RIISE"',              'Receipt number prefix, e.g. RIISE-2026-1001', false)
on conflict (key) do update set value = excluded.value, description = excluded.description, is_public = excluded.is_public;

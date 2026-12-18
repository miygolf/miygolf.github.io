-- Optional example data. Everything here is editable in the coach settings screens and is
-- NOT referenced by application logic. Run after the migrations:  psql ... -f supabase/seed.sql
-- (or paste into the Supabase SQL editor). Safe to run more than once.

insert into public.locations (name, sort_order) values
  ('Xpark PJ South', 1), ('Kwasa', 2), ('Puncak Alam', 3)
on conflict do nothing;

insert into public.lesson_types (name, description, duration_minutes, price_sen, sort_order) values
  ('Private lesson', 'One-to-one lesson with Coach Iqbal', 60, 25000, 1)
on conflict do nothing;

-- Example catalogue entry: replace with your own prices and validity.
insert into public.packages (name, description, price_sen, total_credits, validity_days)
select '5-lesson package', 'Five private lessons', 125000, 5, 180
where not exists (select 1 from public.packages where name = '5-lesson package');

-- Users: Coach Iqbal, a second coach, students Alice / Bob / Carol.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'coach@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'coach2@example.com'),
  ('00000000-0000-0000-0000-00000000a11c', 'alice@example.com'),
  ('00000000-0000-0000-0000-0000000000b0', 'bob@example.com'),
  ('00000000-0000-0000-0000-0000000000ca', 'carol@example.com');
update public.profiles set full_name = 'Coach Iqbal', role = 'coach' where id = '00000000-0000-0000-0000-0000000000c1';
update public.profiles set full_name = 'Coach Two', role = 'coach' where id = '00000000-0000-0000-0000-0000000000c2';
update public.profiles set full_name = 'Alice Tan' where id = '00000000-0000-0000-0000-00000000a11c';
update public.profiles set full_name = 'Bob Lee' where id = '00000000-0000-0000-0000-0000000000b0';
update public.profiles set full_name = 'Carol Ng' where id = '00000000-0000-0000-0000-0000000000ca';
insert into public.coach_codes (coach_id, code) values
  ('00000000-0000-0000-0000-0000000000c1', 'QBAL22'),
  ('00000000-0000-0000-0000-0000000000c2', 'TWTWT2');

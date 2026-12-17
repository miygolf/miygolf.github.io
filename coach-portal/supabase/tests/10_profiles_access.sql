-- Sign-up, role assignment, approval workflow, RLS and client data isolation.
do $$
declare
  coach uuid := '00000000-0000-0000-0000-0000000000c1';
  alice uuid := '00000000-0000-0000-0000-00000000a11c';
  bob   uuid := '00000000-0000-0000-0000-0000000000b0';
  mallory uuid := '00000000-0000-0000-0000-00000000ee11';
  n int; v_role public.user_role; v_status public.account_status;
begin
  -- 1. Whatever the sign-up metadata says, a new account is a PENDING CLIENT.
  insert into auth.users (id, email, raw_user_meta_data) values
    (coach, 'coach@example.com', '{"full_name":"Iqbal Yusoff"}'),
    (alice, 'alice@example.com', '{"full_name":"Alice","phone":"+60 12-345 6789"}'),
    (bob, 'bob@example.com', '{"full_name":"Bob"}'),
    (mallory, 'mallory@example.com', '{"full_name":"Mallory","role":"coach","status":"active","is_coach":true}');
  select role, status into v_role, v_status from public.profiles where id = mallory;
  perform test.eq('metadata cannot grant coach role', v_role::text, 'client');
  perform test.eq('new account is pending', v_status::text, 'pending');
  perform test.eq('invalid phone is dropped, valid kept', (select phone from public.profiles where id = alice), '+60 12-345 6789');

  -- 2. Coach bootstrap: only once, only server-side.
  perform test.as_user(mallory);
  perform test.throws('client cannot call promote_to_coach', format('select app_private.promote_to_coach(%L)', 'mallory@example.com'), '42501');
  perform test.reset();
  perform app_private.promote_to_coach('coach@example.com');
  perform test.throws('second coach refused', format('select app_private.promote_to_coach(%L)', 'bob@example.com'));
  perform test.throws('unique index blocks a second coach', format($f$update public.profiles set role='coach', status='active' where id=%L$f$, bob), '23505');
  perform test.throws('coach cannot be non-active', format($f$update public.profiles set status='suspended' where id=%L$f$, coach), '23514');

  -- 3. Pending client: sees only own row, can't edit it, can't read other tables' data.
  perform test.as_user(alice);
  perform test.eq('pending client sees only own profile', (select count(*)::int from public.profiles), 1);
  perform test.eq('pending client can read own status', (select status::text from public.profiles where id = alice), 'pending');
  update public.profiles set full_name = 'Hacked' where id = alice;
  get diagnostics n = row_count;
  perform test.eq('pending client cannot edit profile', n, 0);
  perform test.eq('client sees no audit log', (select count(*)::int from public.activity_logs), 0);
  perform test.reset();

  -- 4. Client cannot self-approve or touch privileged columns.
  perform test.as_user(alice);
  perform test.throws('client cannot change own status', format($f$update public.profiles set status='active' where id=%L$f$, alice), '42501');
  perform test.throws('client cannot change own role', format($f$update public.profiles set role='coach' where id=%L$f$, alice), '42501');
  perform test.throws('client cannot change own email', format($f$update public.profiles set email='x@y.z' where id=%L$f$, alice), '42501');
  perform test.throws('client cannot insert profiles', format($f$insert into public.profiles (id, full_name, email) values (gen_random_uuid(), 'x', 'x@y.z')$f$), '42501');
  perform test.throws('client cannot delete profiles', format($f$delete from public.profiles where id=%L$f$, alice), '42501');
  perform test.throws('client cannot approve themselves via RPC', format($f$select public.coach_set_client_status(%L, 'active')$f$, alice), '42501');
  perform test.throws('client cannot write audit log', $f$insert into public.activity_logs (action, entity_type) values ('x','y')$f$, '42501');
  perform test.throws('client cannot call rate limiter', $f$select public.check_rate_limit('k', 1, 60)$f$, '42501');
  perform test.reset();

  -- 5. Anonymous visitors get nothing.
  perform test.as_anon();
  perform test.throws('anon cannot read profiles', 'select * from public.profiles', '42501');
  perform test.throws('anon cannot call status RPC', format($f$select public.coach_set_client_status(%L, 'active')$f$, alice), '42501');
  perform test.reset();

  -- 6. Coach approval workflow with audit trail.
  perform test.as_user(coach);
  perform test.eq('coach sees all profiles', (select count(*)::int from public.profiles), 4);
  perform public.coach_set_client_status(alice, 'active');
  perform public.coach_set_client_status(alice, 'active'); -- idempotent
  perform public.coach_set_client_status(bob, 'rejected');
  perform test.eq('approved status', (select status::text from public.profiles where id = alice), 'active');
  perform test.eq('approved_by recorded', (select approved_by from public.profiles where id = alice), coach);
  perform test.eq('rejected status', (select status::text from public.profiles where id = bob), 'rejected');
  perform test.eq('idempotent approve logs once', (select count(*)::int from public.activity_logs where entity_id = alice and action = 'client.status_changed'), 1);
  perform test.throws('cannot suspend a rejected client', format($f$select public.coach_set_client_status(%L, 'suspended')$f$, bob), '22023');
  perform test.throws('cannot move active back to pending via RPC', format($f$select public.coach_set_client_status(%L, 'pending')$f$, alice), '22023');
  perform test.throws('coach cannot change the coach via RPC', format($f$select public.coach_set_client_status(%L, 'suspended')$f$, coach), '42501');
  perform public.coach_set_client_status(alice, 'suspended');
  perform public.coach_set_client_status(alice, 'active');
  perform public.coach_set_client_status(bob, 'active'); -- re-approve after reject
  perform test.eq('audit log has every change', (select count(*)::int from public.activity_logs where action = 'client.status_changed'), 5);
  perform test.eq('coach can read audit log', (select count(*)::int > 0 from public.activity_logs), true);
  perform test.throws('coach cannot rewrite audit log', $f$update public.activity_logs set action = 'x'$f$, '42501');
  perform test.throws('coach cannot delete audit log', $f$delete from public.activity_logs$f$, '42501');
  perform test.reset();

  -- 7. Active clients: own row only, limited columns, no cross-client access.
  perform test.as_user(alice);
  perform test.eq('active client sees only own row', (select count(*)::int from public.profiles), 1);
  update public.profiles set full_name = 'Alice Tan', handicap = 18.4, experience_level = 'intermediate' where id = alice;
  perform test.eq('active client edits own allowed fields', (select full_name from public.profiles where id = alice), 'Alice Tan');
  update public.profiles set full_name = 'Pwned' where id = bob;
  get diagnostics n = row_count;
  perform test.eq('client cannot edit another client', n, 0);
  perform test.eq('client cannot read another client', (select count(*)::int from public.profiles where id = bob), 0);
  perform test.throws('handicap range enforced', format($f$update public.profiles set handicap = 99 where id=%L$f$, alice), '23514');
  perform test.reset();

  -- 8. Suspension takes effect at once.
  perform test.as_user(coach);
  perform public.coach_set_client_status(alice, 'suspended');
  perform test.reset();
  perform test.as_user(alice);
  update public.profiles set full_name = 'Still here' where id = alice;
  get diagnostics n = row_count;
  perform test.eq('suspended client cannot edit profile', n, 0);
  perform test.eq('suspended client is not an active client', app_private.is_active_client(), false);
  perform test.eq('client is never the coach', app_private.is_coach(), false);
  perform test.reset();

  -- 9. Rate limiter: service role only, counts per window.
  perform test.as_service();
  perform test.eq('rate limit 1 allowed', public.check_rate_limit('t', 2, 3600), true);
  perform test.eq('rate limit 2 allowed', public.check_rate_limit('t', 2, 3600), true);
  perform test.eq('rate limit 3 blocked', public.check_rate_limit('t', 2, 3600), false);
  perform test.eq('other key unaffected', public.check_rate_limit('other', 2, 3600), true);
  perform test.reset();
  perform test.as_user(coach);
  perform test.throws('even the coach cannot read rate limits', 'select * from public.rate_limits', '42501');
  perform test.reset();

  -- 10. E-mail changes in auth keep the profile in step.
  update auth.users set email = 'alice2@example.com' where id = alice;
  perform test.eq('profile email follows auth email', (select email from public.profiles where id = alice), 'alice2@example.com');

  -- 11. Deleting an auth user removes the profile.
  delete from auth.users where id = mallory;
  perform test.eq('profile deleted with auth user', (select count(*)::int from public.profiles where id = mallory), 0);
end $$;

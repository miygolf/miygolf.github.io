-- Helpers for impersonating different database identities in tests.
create schema test;
grant usage on schema test to public;

-- Act as a signed-in Supabase user (role "authenticated" with a JWT subject).
create function test.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- Act as a public visitor.
create function test.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{}', true);
  execute 'set local role anon';
end $$;
create function test.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{}', true);
  execute 'set local role service_role';
end $$;
create function test.reset() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'reset role';
end $$;

-- Assert that a statement fails (optionally with a given SQLSTATE).
create function test.throws(p_label text, p_sql text, p_state text default null) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_state is not null and sqlstate <> p_state then
      raise exception 'FAIL [%]: expected SQLSTATE % but got % (%)', p_label, p_state, sqlstate, sqlerrm;
    end if;
    raise notice 'ok   %', p_label;
    return;
  end;
  raise exception 'FAIL [%]: statement should have failed', p_label;
end $$;

create function test.eq(p_label text, p_actual anyelement, p_expected anyelement) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAIL [%]: expected %, got %', p_label, p_expected, p_actual;
  end if;
  raise notice 'ok   %', p_label;
end $$;
create function test.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kuala_Lumpur')::date $$;
-- Expects a refusal whose message contains p_like.
create function test.no(p_label text, p_sql text, p_like text default '') returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlstate not in ('P0001', '42501') or position(lower(p_like) in lower(sqlerrm)) = 0 then raise exception 'FAIL [%]: refused for another reason: % %', p_label, sqlstate, sqlerrm; end if;
    raise notice 'ok   % (refused: %)', p_label, sqlerrm; return;
  end;
  raise exception 'FAIL [%]: was allowed', p_label;
end $$;

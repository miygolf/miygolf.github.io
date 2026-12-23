-- =============================================================================
-- The academy's own website answers and picture: who may write them, and that
-- only complete answers and files in the right folder are accepted.
-- =============================================================================
\set ON_ERROR_STOP 1
do $$ begin
  perform tests.assert(not has_table_privilege('anon', 'public.website_content', 'select'), 'signed-out API callers cannot read website_content');
  perform tests.assert(has_table_privilege('service_role', 'public.website_content', 'select'), 'the web server can');
end $$;

begin;
select tests.login('a0000000-0000-0000-0000-000000000001');
set local role authenticated;
insert into public.website_content (key, value) values ('faq', '[{"q":"Do I need my own clubs?","a":"No, you can borrow ours."}]');
insert into public.website_content (key, value) values ('home_photo', '"home/abc-123.jpg"');
select tests.expect_fail($$update public.website_content set value = '[{"q":"Do I need my own clubs?","a":"  "}]' where key = 'faq'$$, '23514', 'a question without an answer is refused');
select tests.expect_fail($$update public.website_content set value = '["text"]' where key = 'faq'$$, '23514', 'answers must be question and answer');
select tests.expect_fail($$update public.website_content set value = '"https://evil.example/x.jpg"' where key = 'home_photo'$$, '23514', 'the picture must be a file of ours');
select tests.expect_fail($$insert into public.website_content (key, value) values ('other', '"x"')$$, '23514', 'nothing else can be stored');
commit;

begin;
select tests.login('a0000000-0000-0000-0000-000000000005');
set local role authenticated;
do $$ begin
  perform tests.assert((select count(*) from public.website_content) = 0, 'a student sees no website content rows');
end $$;
select tests.expect_fail($$insert into public.website_content (key, value) values ('faq', '[]')$$, '42501', 'a student cannot write website answers');
commit;
delete from public.website_content;

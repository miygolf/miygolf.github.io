-- =============================================================================
-- Public website: the academy's own words and picture.
--   * website_content 'faq': questions people ask before booking, answered by
--     the academy (what to bring, first lesson, rain …). A question without an
--     answer is not stored, so nothing is ever shown that nobody wrote.
--   * website_content 'home_photo': one picture for the top of the home page,
--     in a PRIVATE bucket like every other file; the web server hands out only
--     the picture in use.
-- Whoever manages settings manages both. Visitors read them through the web
-- server (service_role) only. Safe to run again.
-- =============================================================================
create or replace function app_private.website_content_ok(p_key text, p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_key
    when 'home_photo' then
      jsonb_typeof(p_value) = 'string' and p_value #>> '{}' ~ '^home/[A-Za-z0-9_-]{1,60}\.jpg$'
    when 'faq' then
      jsonb_typeof(p_value) = 'array'
      and case when jsonb_typeof(p_value) = 'array' then jsonb_array_length(p_value) <= 20 else false end
      and not exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end) x
        where jsonb_typeof(x.value) <> 'object'
           or coalesce(char_length(trim(x.value ->> 'q')), 0) not between 1 and 160
           or coalesce(char_length(trim(x.value ->> 'a')), 0) not between 1 and 1000)
    else false
  end;
$$;
revoke all on function app_private.website_content_ok(text, jsonb) from public;
grant execute on function app_private.website_content_ok(text, jsonb) to authenticated, service_role;

create table if not exists public.website_content (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  constraint website_content_shape check (app_private.website_content_ok(key, value))
);
alter table public.website_content enable row level security;
drop policy if exists website_content_manage on public.website_content;
create policy website_content_manage on public.website_content for all to authenticated
  using ((select app_private.has_permission('settings.manage')))
  with check ((select app_private.has_permission('settings.manage')));
revoke all on public.website_content from public, anon;
grant select, insert, update, delete on public.website_content to authenticated;
grant select on public.website_content to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('website', 'website', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "website pictures: manage" on storage.objects;
create policy "website pictures: manage"
  on storage.objects for all to authenticated
  using (bucket_id = 'website' and (select app_private.has_permission('settings.manage')))
  with check (bucket_id = 'website' and name ~ '^home/[A-Za-z0-9_-]{1,60}\.jpg$'
              and (select app_private.has_permission('settings.manage')));

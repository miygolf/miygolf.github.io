-- A lesson report notifies the client the FIRST time it is published. Unpublishing and publishing again
-- (for example to fix a typo) must not message the client a second time.
create or replace function app_private.lesson_published() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is null) then
    if not exists (select 1 from public.notifications where type = 'lesson_published' and entity_type = 'lesson' and entity_id = new.id) then
      perform app_private.notify(new.client_id, 'lesson_published', 'New lesson report', 'Your coach published a report for ' || app_private.fmt_time(new.lesson_at) || '.', 'lesson', new.id);
    end if;
    perform app_private.log_activity('lesson.published', 'lesson', new.id, '{}'::jsonb);
  end if;
  return new;
end $$;

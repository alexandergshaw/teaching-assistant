create table public.recording_account_state (
  user_id uuid not null references auth.users (id) on delete cascade,
  namespace text not null check (namespace in ('navigation', 'recording-tools', 'lecture-project', 'moduledeck', 'discussions')),
  entry_key text not null check (char_length(entry_key) between 1 and 96),
  value jsonb not null check (pg_column_size(value) <= 16777216),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, namespace, entry_key)
);

alter table public.recording_account_state enable row level security;
revoke all on table public.recording_account_state from public, anon, authenticated;
grant select, insert on table public.recording_account_state to authenticated;
grant update (value, revision, updated_at) on table public.recording_account_state to authenticated;

create policy recording_account_state_select on public.recording_account_state
  for select to authenticated using (user_id = (select auth.uid()));
create policy recording_account_state_insert on public.recording_account_state
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy recording_account_state_update on public.recording_account_state
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recording-workspace', 'recording-workspace', false, 4194304, array['application/octet-stream']);

create policy recording_workspace_select on storage.objects
  for select to authenticated using (
    bucket_id = 'recording-workspace' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy recording_workspace_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'recording-workspace'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[0-9]+$'
  );
create policy recording_workspace_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'recording-workspace' and (storage.foldername(name))[1] = (select auth.uid())::text
  );

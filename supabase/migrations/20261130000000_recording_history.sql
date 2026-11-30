-- The editor's current project may change independently of the recording archive.
create table public.recording_history_sources (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 200),
  title text not null check (length(trim(title)) between 1 and 500),
  title_sort text generated always as (lower(title)) stored,
  title_origin text not null check (title_origin in ('filename', 'suggested', 'manual')),
  original_name text not null,
  duration double precision not null check (duration >= 0 and duration < 'Infinity'::double precision),
  date_basis text not null default 'saved' check (date_basis in ('saved','file-modified','imported')),
  created_at timestamptz not null default now(),
  source_ref jsonb not null check (jsonb_typeof(source_ref) = 'object'),
  primary key (user_id, id)
);
create index recording_history_date_idx on public.recording_history_sources(user_id, created_at, id);
create index recording_history_name_idx on public.recording_history_sources(user_id, title_sort, id);
create index recording_history_library_path_idx on public.recording_history_sources(user_id, (source_ref->>'libraryPath'))
  where source_ref ? 'libraryPath';

create table public.recording_history_outputs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  recording_id text not null,
  request_id text not null check (length(request_id) between 1 and 400),
  kind text not null check (kind in ('captions', 'narration', 'announcement', 'slides')),
  variant text not null check (variant in ('captions','transcript','narration','narrated','captioned-original','captioned-narrated','slides','announcement')),
  label text not null check (length(label) between 1 and 500),
  file_name text not null check (length(file_name) between 1 and 1000),
  version integer not null check (version > 0),
  created_at timestamptz not null default now(),
  prompt text not null check (length(prompt) <= 16000),
  previous_id uuid,
  settings jsonb not null check (pg_column_size(settings) <= 1048576),
  media_ref jsonb not null check (jsonb_typeof(media_ref) = 'object'),
  unique (user_id, recording_id, id),
  unique (user_id, recording_id, kind, request_id, variant),
  unique (user_id, recording_id, kind, variant, version),
  foreign key (user_id, recording_id) references public.recording_history_sources(user_id, id) on delete cascade,
  foreign key (user_id, recording_id, previous_id) references public.recording_history_outputs(user_id, recording_id, id)
);
create index recording_history_output_list_idx on public.recording_history_outputs(user_id, recording_id, created_at desc, id);

create table public.recording_history_imports (
  user_id uuid primary key references auth.users(id) on delete cascade,
  completed_at timestamptz not null default now()
);
alter table public.recording_history_sources enable row level security;
alter table public.recording_history_outputs enable row level security;
alter table public.recording_history_imports enable row level security;
revoke all on public.recording_history_sources, public.recording_history_outputs, public.recording_history_imports from public, anon, authenticated;
grant select, insert on public.recording_history_sources, public.recording_history_imports to authenticated;
grant update (title, title_origin) on public.recording_history_sources to authenticated;
grant select on public.recording_history_outputs to authenticated;
create policy history_source_read on public.recording_history_sources for select to authenticated using (user_id = (select auth.uid()));
create policy history_source_add on public.recording_history_sources for insert to authenticated with check (user_id = (select auth.uid()));
create policy history_source_title on public.recording_history_sources for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy history_file_read on public.recording_history_outputs for select to authenticated using (user_id = (select auth.uid()));
create policy history_import_read on public.recording_history_imports for select to authenticated using (user_id = (select auth.uid()));
create policy history_import_add on public.recording_history_imports for insert to authenticated with check (user_id = (select auth.uid()));

create function public.search_recording_history(p_query text) returns setof public.recording_history_sources
language sql stable security invoker set search_path='' as $$
  select s.* from public.recording_history_sources s where user_id=(select auth.uid())
    and (strpos(s.title_sort, lower(trim(p_query)))>0 or strpos(lower(s.original_name),lower(trim(p_query)))>0)
$$;
revoke all on function public.search_recording_history(text) from public, anon;
grant execute on function public.search_recording_history(text) to authenticated;

-- Serialize just the version commit for a recording; rendering/uploading happens outside the lock.
create function public.save_recording_history_output(p_recording text, p_request text, p_kind text, p_variant text,
  p_label text, p_name text, p_prompt text, p_previous uuid, p_settings jsonb, p_media jsonb)
returns setof public.recording_history_outputs language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  prior public.recording_history_outputs;
  next_version integer;
begin
  perform 1 from public.recording_history_sources where user_id = owner_id and id = p_recording for update;
  if not found then raise exception 'Recording unavailable'; end if;
  if p_media->>'__lectureMedia' is distinct from '1' or jsonb_typeof(p_media->'paths') is distinct from 'array' then
    raise exception 'Invalid recording output reference';
  end if;
  if jsonb_array_length(p_media->'paths') = 0 or exists (
    select 1 from jsonb_array_elements_text(p_media->'paths') as chunk(path)
    where split_part(chunk.path, '/', 1) is distinct from owner_id::text
  ) then raise exception 'Invalid recording output path'; end if;
  select * into prior from public.recording_history_outputs
    where user_id = owner_id and recording_id = p_recording and kind = p_kind and request_id = p_request limit 1;
  if found then
    if prior.prompt is distinct from p_prompt or prior.previous_id is distinct from p_previous or prior.settings is distinct from p_settings then
      raise exception 'This generation request already has different inputs';
    end if;
    next_version := prior.version;
  else
    select coalesce(max(version),0)+1 into next_version from public.recording_history_outputs
      where user_id = owner_id and recording_id = p_recording and kind = p_kind;
  end if;
  if p_previous is not null and not exists (select 1 from public.recording_history_outputs where
    id=p_previous and user_id=owner_id and recording_id=p_recording and kind=p_kind) then
    raise exception 'Previous version unavailable';
  end if;
  insert into public.recording_history_outputs(user_id,recording_id,request_id,kind,variant,label,file_name,version,prompt,previous_id,settings,media_ref)
  values(owner_id,p_recording,p_request,p_kind,p_variant,p_label,p_name,next_version,p_prompt,p_previous,p_settings,p_media)
  on conflict (user_id, recording_id, kind, request_id, variant) do nothing;
  return query select * from public.recording_history_outputs
    where user_id=owner_id and recording_id=p_recording and kind=p_kind and request_id=p_request and variant=p_variant;
end;
$$;
revoke all on function public.save_recording_history_output(text,text,text,text,text,text,text,uuid,jsonb,jsonb) from public, anon;
grant execute on function public.save_recording_history_output(text,text,text,text,text,text,text,uuid,jsonb,jsonb) to authenticated;

-- Existing video takes in the File Library already have private immutable object paths.
insert into public.recording_history_sources(user_id,id,title,title_origin,original_name,duration,created_at,source_ref)
select user_id,'library:'||id::text,coalesce(nullif(left(trim(name),500),''),'Recording'),'manual',name,
  coalesce(duration_sec,0),created_at,jsonb_build_object('libraryPath',storage_path,'mime',mime_type,'size',size_bytes)
from public.recording_files where kind='recording' and mime_type like 'video/%' and coalesce(source,'') <> 'workflow'
  and split_part(storage_path,'/',1)=user_id::text and coalesce(duration_sec,0) >= 0 and coalesce(duration_sec,0) < 'Infinity'::double precision;

create function public.archive_saved_recording_take() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  insert into public.recording_history_sources(user_id,id,title,title_origin,original_name,duration,created_at,source_ref)
  values(new.user_id,'library:'||new.id::text,coalesce(nullif(left(trim(new.name),500),''),'Recording'),'manual',new.name,
    coalesce(new.duration_sec,0),new.created_at,jsonb_build_object('libraryPath',new.storage_path,'mime',new.mime_type,'size',new.size_bytes))
  on conflict (user_id,id) do nothing;
  return new;
end;
$$;
revoke all on function public.archive_saved_recording_take() from public, anon, authenticated;
create trigger recording_library_archive after insert on public.recording_files for each row
  when (new.kind='recording' and new.mime_type like 'video/%' and coalesce(new.source,'') <> 'workflow'
    and split_part(new.storage_path,'/',1)=new.user_id::text and coalesce(new.duration_sec,0)>=0
    and coalesce(new.duration_sec,0)<'Infinity'::double precision)
  execute function public.archive_saved_recording_take();

-- Library removal can discard its directory entry while an archived recording retains the bytes.
create policy keep_archived_recording_objects on storage.objects as restrictive for delete to authenticated using (
  bucket_id <> 'recordings' or not exists (
    select 1 from public.recording_history_sources s where s.user_id=(select auth.uid())
      and s.source_ref ? 'libraryPath' and s.source_ref->>'libraryPath'=storage.objects.name
  )
);

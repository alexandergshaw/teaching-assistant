-- Keep the first qualifying target reason in request order without walking
-- unrelated runs in the global target primary key.
create index if not exists repo_grade_targets_run_reason_id_idx
  on public.repo_grade_automatic_targets (run_id, id) include (reason)
  where reason ~ '^[a-z0-9-]{1,80}$';

-- Only conclusive targets can establish or clear a no-submission receipt.
create index if not exists repo_grade_targets_course_conclusive_idx
  on public.repo_grade_automatic_targets (course_id, lower(repo), folder, run_id)
  where state in ('succeeded', 'no-submission');

create or replace function public.repo_grade_latest_no_submission_targets(p_user_id uuid, p_course_id uuid)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with conclusive as (
    select distinct on (lower(t.repo), t.folder)
      t.repo, t.folder, t.source_ref, t.source_sha, t.state, t.reason, r.created_at as run_started_at
    from public.repo_grade_automatic_targets t
    join public.repo_grade_automatic_runs r on r.id = t.run_id and r.user_id = p_user_id
    where t.course_id = p_course_id and t.state in ('succeeded', 'no-submission')
      and exists (select 1 from public.course_hub c where c.id = p_course_id and c.user_id = p_user_id)
    order by lower(t.repo), t.folder, r.created_at desc, r.id desc, t.id desc
  ), empty_cells as materialized (
    select * from conclusive where state = 'no-submission'
  ), bounded as (
    select * from empty_cells order by repo, folder limit 1000
  ), receipts as (
    select e.repo, e.folder, e.source_ref, e.source_sha, e.run_started_at, e.reason,
      observed.source_ref as observed_source_ref, observed.source_sha as observed_source_sha,
      observed.state as observed_state, observed.created_at as observed_run_started_at
    from bounded e
    cross join lateral (
      select t.source_ref, t.source_sha, t.state, r.created_at
      from public.repo_grade_automatic_runs r
      cross join lateral (
        select t.source_ref, t.source_sha, t.state
        from public.repo_grade_automatic_targets t
        where t.run_id = r.id and t.course_id = p_course_id
          and lower(t.repo) = lower(e.repo) and t.folder = e.folder
        order by t.id desc limit 1
      ) t
      where r.user_id = p_user_id and r.created_at >= e.run_started_at
      order by r.created_at desc, r.id desc limit 1
    ) observed
  )
  select jsonb_build_object('total', (select count(*) from empty_cells),
    'targets', coalesce((select jsonb_agg(to_jsonb(receipts) order by repo, folder) from receipts), '[]'::jsonb));
$$;

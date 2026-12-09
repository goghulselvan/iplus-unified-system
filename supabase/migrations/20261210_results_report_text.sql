-- Skill Analysis Report: the AI-written sentences per student (Sonnet 5.5, prompt v7) and the two read helpers the
-- report-text edge function and the nightly sweep use. The old result_feedback table is left as it is.

create table if not exists public.result_report_text (
  enrollment_id uuid primary key references public.portal_student_enrollments(id) on delete cascade,
  project_id uuid not null,
  school_id uuid not null,
  text jsonb not null,                 -- {one_line, best, next, skills:[{skill, does_well, next_step}]} with {NAME}
  model text not null,
  prompt_version text not null,
  basis_hash text not null,            -- answers + keys + skill tags it was written from
  batch_id uuid references public.result_ai_batches(id) on delete set null,
  checks jsonb not null default '[]',  -- rule-check notes kept for review
  needs_review boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists result_report_text_school on public.result_report_text (project_id, school_id);

alter table public.result_report_text enable row level security;
create policy "report text readable by managers"
  on public.result_report_text for select to authenticated using (public.is_manager_or_superadmin());

-- One row per evaluated Class 3-8 paper of a school: what the input builder needs, plus the student's position in the
-- class list (same base paper, same school) that rotates openers and picks.
create or replace function public.results_report_inputs(p_project uuid, p_school uuid)
returns table (enrollment_id uuid, base_paper uuid, class_code text, olympiad_code text, answers text[], class_rank int,
               basis_hash text)
language sql stable security definer set search_path = public as $$
  with ev as (
    select e.id, coalesce(p.linked_from_paper_id, p.id) base, p.class_code, p.olympiad_code, r.answers
    from result_evaluations r
    join portal_student_enrollments e on e.id = r.enrollment_id
    join question_papers p on p.id = r.paper_id
    where e.project_id = p_project and e.school_id = p_school and e.is_confirmed
      and r.status = 'evaluated' and r.deleted_at is null and p.deleted_at is null
      and p.class_code not in ('14','15','01','02')
  )
  select ev.id, ev.base, ev.class_code, ev.olympiad_code, ev.answers,
         (row_number() over (partition by ev.base order by ev.id) - 1)::int,
         md5(array_to_string(ev.answers, '|', '') || '#' || coalesce((
           select string_agg(q.question_number || ':' || coalesce(q.correct_answer, '') || coalesce(q.also_correct, '')
                             || ':' || coalesce(q.is_grace::text, '') || ':' || coalesce(q.report_skill, ''), ',' order by q.question_number)
           from questions q where q.paper_id = ev.base), ''))
  from ev
  where public.is_manager_or_superadmin() or auth.role() = 'service_role';
$$;

-- Schools whose Class 3-8 results are complete: at least one evaluated paper and no confirmed Class 3-8 enrolment
-- still without a result (evaluated or absent).
create or replace function public.results_report_ready_schools(p_project uuid)
returns table (school_id uuid, papers int)
language sql stable security definer set search_path = public as $$
  select e.school_id, count(*) filter (where r.status = 'evaluated')::int
  from portal_student_enrollments e
  left join result_evaluations r on r.enrollment_id = e.id and r.deleted_at is null
  where e.project_id = p_project and e.is_confirmed
    and split_part(e.registration_number, '-', 5) not in ('14','15','01','02')
    and (public.is_manager_or_superadmin() or auth.role() = 'service_role')
  group by e.school_id
  having count(*) filter (where r.id is null) = 0 and count(*) filter (where r.status = 'evaluated') > 0;
$$;

revoke all on function public.results_report_inputs(uuid, uuid) from public;
revoke all on function public.results_report_ready_schools(uuid) from public;
grant execute on function public.results_report_inputs(uuid, uuid) to authenticated, service_role;
grant execute on function public.results_report_ready_schools(uuid) to authenticated, service_role;

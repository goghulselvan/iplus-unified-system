-- Bulk AI jobs for the Skill Analysis Report text. Kept apart from result_ai_batches (which only allows the old
-- student_feedback kind and one running job per school across everything), so the two features never block each other.

create table if not exists public.result_report_batches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  school_id uuid not null,
  attempt int not null default 0 check (attempt between 0 and 2),   -- 0 = first writing, 1-2 = retries of failed students
  anthropic_batch_id text,
  status text not null default 'submitted' check (status in ('submitted', 'ended', 'collected', 'failed')),
  total int not null default 0,
  succeeded int not null default 0,
  errored int not null default 0,
  error text,
  created_by uuid,
  created_at timestamptz not null default now(),
  collected_at timestamptz
);
-- One running job per school, so a double click or the night sweep never pays for the same students twice.
create unique index if not exists result_report_batches_one_running
  on public.result_report_batches (project_id, school_id) where status = 'submitted';
create index if not exists result_report_batches_school on public.result_report_batches (project_id, school_id, created_at desc);

alter table public.result_report_batches enable row level security;
create policy "report batches readable by managers"
  on public.result_report_batches for select to authenticated using (public.is_manager_or_superadmin());

-- result_report_text (created earlier today, still empty) points at these jobs instead of result_ai_batches.
alter table public.result_report_text drop constraint if exists result_report_text_batch_id_fkey;
alter table public.result_report_text
  add constraint result_report_text_batch_id_fkey foreign key (batch_id) references public.result_report_batches(id) on delete set null;

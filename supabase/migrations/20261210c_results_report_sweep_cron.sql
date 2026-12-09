-- Night sweep for the Skill Analysis Report text: 22:00 IST every night the report-text function prepares every school
-- whose Class 3-8 results are complete, and every 15 minutes it collects finished AI jobs. The function is called with a
-- random token that the database generates and keeps in Vault; no key is written into this file or into code.

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'report_sweep_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'report_sweep_token',
      'Lets the pg_cron jobs call results-report-text (sweep / collect_all).');
  end if;
end $$;

-- The edge function asks this (service role only) whether the token it received is the right one.
create or replace function public.results_report_sweep_token_ok(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.role() = 'service_role', false)
     and exists (select 1 from vault.decrypted_secrets where name = 'report_sweep_token' and decrypted_secret = p_token);
$$;
revoke all on function public.results_report_sweep_token_ok(text) from public;
grant execute on function public.results_report_sweep_token_ok(text) to service_role;

-- Calls the function; used by both cron jobs.
create or replace function public.results_report_call(p_action text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://eucjeggfclztkbbupaav.supabase.co/functions/v1/results-report-text',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-sweep-token', (select decrypted_secret from vault.decrypted_secrets where name = 'report_sweep_token')),
    body := jsonb_build_object('action', p_action, 'projectId', 'dd5de83d-64f8-4113-a231-27024058396b'),
    timeout_milliseconds := 150000);
end $$;
revoke all on function public.results_report_call(text) from public;

-- 16:30 UTC = 22:00 IST.
select cron.schedule('results-report-night-sweep', '30 16 * * *', $$select public.results_report_call('sweep')$$);
-- Only wakes the function while a job is open.
select cron.schedule('results-report-collect', '*/15 * * * *',
  $$select public.results_report_call('collect_all') where exists (select 1 from public.result_report_batches where status = 'submitted')$$);

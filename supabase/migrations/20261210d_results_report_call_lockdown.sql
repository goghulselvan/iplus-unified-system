-- Only the scheduled jobs (postgres) and the report function (service role) may start a sweep or check the token.
-- Supabase's default grants had left these callable by anon/authenticated through the REST API.
revoke execute on function public.results_report_call(text) from anon, authenticated;
revoke execute on function public.results_report_sweep_token_ok(text) from anon, authenticated;
grant execute on function public.results_report_call(text) to service_role;

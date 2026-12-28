select 'ext' k, extversion v from pg_extension where extname = 'pg_cron'
union all select 'preload', current_setting('shared_preload_libraries', true)
union all select 'cron.database_name', current_setting('cron.database_name', true)
union all select 'cron.use_background_workers', current_setting('cron.use_background_workers', true)
union all select 'cron.log_run', current_setting('cron.log_run', true)
union all select 'cron.max_running_jobs', current_setting('cron.max_running_jobs', true)
union all select 'jobs', count(*)::text from cron.job
union all select 'jobs ativos', count(*) filter (where active)::text from cron.job
union all select 'runs total', count(*)::text from cron.job_run_details
union all select 'run mais recente', max(start_time)::text from cron.job_run_details
union all select 'launcher', coalesce(string_agg(backend_type || ' ' || coalesce(application_name,'') || ' ' || coalesce(state,''), ' | '), 'nenhum') from pg_stat_activity where backend_type ilike '%cron%' or application_name ilike '%cron%'
union all select 'menor jobid', min(jobid)::text from cron.job
union all select 'seq jobid', (select last_value::text from cron.jobid_seq)
union all select 'now', now()::text
union all select 'max_worker_processes', current_setting('max_worker_processes')
union all select 'workers em uso', count(*)::text from pg_stat_activity where backend_type not in ('client backend')

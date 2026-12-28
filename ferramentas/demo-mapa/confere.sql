select j.jobname, j.schedule, j.active, (select max(start_time) from cron.job_run_details d where d.jobid = j.jobid) ultima,
  (select status || ' ' || left(coalesce(return_message,''), 120) from cron.job_run_details d where d.jobid = j.jobid order by start_time desc limit 1) resultado,
  (select p.position_updated_at from public.partners p where p.id = 'a0000000-0000-0000-0000-000000000008') posicao_em, now()
from cron.job j where j.jobname = 'demo-moto-andando'

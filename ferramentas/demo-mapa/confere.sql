select j.jobname, j.schedule, j.active, j.database, j.username, (select max(start_time) from cron.job_run_details d where d.jobid = j.jobid) ultima,
  (select status || ' ' || left(coalesce(return_message,''), 80) from cron.job_run_details d where d.jobid = j.jobid order by start_time desc limit 1) resultado, now()
from cron.job j order by ultima desc nulls last limit 12

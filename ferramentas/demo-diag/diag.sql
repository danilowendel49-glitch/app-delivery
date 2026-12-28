select backend_type, backend_start::text, state, wait_event_type, wait_event, usename, left(coalesce(query,''),60) q
from pg_stat_activity where backend_type ilike '%cron%'
union all
select 'migração pg_cron (reset)', (select max(inserted_at)::text from supabase_migrations.schema_migrations where false), null, null, null, null, null
union all
select 'última migração aplicada', null, null, null, null, null, max(version) from supabase_migrations.schema_migrations
union all
select 'pedido mais antigo (hora do reset)', min(created_at)::text, null, null, null, null, null from public.profiles
union all
select 'postmaster start', pg_postmaster_start_time()::text, null, null, null, null, null

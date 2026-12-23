-- Resumo da semana da rede com IA: só a conta da rede lê e liga; desligado por padrão; limite por dia;
-- o que vai para a IA são números por cidade, sem nome de pessoa.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);
create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set entregador '''a0000000-0000-0000-0000-000000000008'''
\set ori '''c0000000-0000-0000-0000-00000000000a'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

set local session_replication_role = replica;
insert into orders (id, city_id, store_id, customer_id, partner_id, type, status, subtotal_cents, delivery_fee_cents, total_cents, payment_method, address_snapshot)
values ('0d000000-0000-0000-0000-000000000951', :ori, :burger, :cli, :entregador, 'entrega', 'entregue', 2000, 500, 2500, 'pix_online', '{"street":"Rua Secreta 123"}');
set local session_replication_role = origin;
delete from ai_usage where kind = 'resumo_rede';

-- 1. Nasce desligado e só a rede mexe
select is((select column_default from information_schema.columns where table_name = 'network_settings' and column_name = 'ai_report_enabled'), 'false', 'nasce desligado');
update network_settings set ai_report_enabled = false;
select pg_temp.login(:franq);
select throws_ok('select network_week_ai_context()', '42501', null, 'o franqueado não lê os números da rede');
select throws_ok('select network_set_ai_report(true)', '42501', null, 'o franqueado não liga o resumo da rede');
select throws_ok('select network_ai_report()', '42501', null, 'nem vê se está ligado');
select pg_temp.login(:cli);
select throws_ok('select network_week_ai_context()', '42501', null, 'o cliente não lê');
select pg_temp.login(:rede);
select is(network_week_ai_context() ->> 'code', 'desligado', 'desligado, não monta os números');
select lives_ok('select network_set_ai_report(true)', 'a rede liga');
select is(network_ai_report(), true, 'e passa a ver ligado');

-- 2. O que vai para a IA
select network_week_ai_context() as ctx \gset
select pg_temp.logout();
select is(jsonb_array_length(:'ctx'::jsonb -> 'cities'), (select count(*)::int from cities), 'uma linha por cidade');
select ok((select (c ->> 'sold_cents')::int >= 2500 and (c ->> 'orders')::int >= 1 from jsonb_array_elements(:'ctx'::jsonb -> 'cities') c
           where c ->> 'name' = (select name from cities where id = :ori)), 'com o vendido e os pedidos da semana');
select ok(:'ctx' !~* 'secreta|full_name|managers|phone|cpf|email|pix' and :'ctx' !~ (select string_agg(split_part(full_name, ' ', 1), '|') from profiles where id in (:franq, :cli, :entregador)),
  'sem endereço nem nome de pessoa');

-- 3. Limite por dia (uso da rede não tem cidade)
insert into ai_usage (city_id, profile_id, kind) select null, :rede, 'resumo_rede' from generate_series(1, 20);
select pg_temp.login(:rede);
select is(network_week_ai_context() ->> 'code', 'limite', 'passou do limite do dia, não escreve mais');
select pg_temp.logout();

select * from finish();
rollback;

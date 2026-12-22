-- Painel da rede, segundo lote: só a rede acessa; entregadores, clientes, qualidade e marketing somam por cidade.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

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
create or replace function pg_temp.pick(d jsonb, section text[], city uuid) returns jsonb language sql as $$
  select r from jsonb_array_elements(d #> section) r where r->>'city_id' = city::text;
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

select pg_temp.login(:franq);
select throws_ok('select network_details()', 'Só a conta da rede acessa o painel da rede', 'o franqueado não vê');
select pg_temp.login(:loja);
select throws_ok('select network_details()', 'Só a conta da rede acessa o painel da rede', 'a loja não vê');
select pg_temp.login(:cli);
select throws_ok('select network_details()', 'Só a conta da rede acessa o painel da rede', 'o cliente não vê');
select pg_temp.logout();
set local role anon;
select throws_ok('select network_details()', '42501', null, 'sem login não chama');
reset role;

-- Base conhecida: pedidos antigos saem da janela; dois pedidos vendidos e um cancelado em Orizona
update orders set created_at = now() - interval '3 months';
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select launch_order(:burger, '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 3000, confirmed => true) ->> 'order_id' as o2 \gset
select launch_order(:burger, '62 99999-2222', 'Beto Dias', 'retirada', subtotal_cents => 3000, confirmed => true) ->> 'order_id' as o3 \gset
select city_cancel_order(:'o3', 'Cliente desistiu');
select pg_temp.logout();
-- um pedido que ficou 5 minutos procurando entregador
update orders set dispatch_started_at = now() - interval '5 minutes', partner_accepted_at = null where id = :'o1';

-- a conta da rede não lê mais a tabela de perfis direto: a conta esperada é feita antes de entrar
select count(distinct p.id)::int as clientes_orizona from profiles p join user_roles r on r.profile_id = p.id and r.role = 'cliente' where p.city_id = :orizona \gset
select pg_temp.login(:rede);
select network_details() as d \gset

select is((pg_temp.pick(:'d', '{partners}', :orizona)->>'approved')::int,
  (select count(*)::int from partners where city_id = :orizona and status = 'aprovado'), 'entregadores aprovados da cidade');
select is((pg_temp.pick(:'d', '{customers}', :orizona)->>'total')::int,
  :clientes_orizona,
  'clientes cadastrados da cidade');
select is((pg_temp.pick(:'d', '{customers}', :orizona)->>'active_30d')::int, 1, 'um cliente comprou no período (o cancelado não conta)');
select is((pg_temp.pick(:'d', '{customers}', :orizona)->>'repeat_30d')::int, 1, 'e comprou de novo');
select is((pg_temp.pick(:'d', '{customers}', :orizona)->>'orders_launched')::int, 2, 'pedidos lançados contam separados dos pedidos do app');
select is((pg_temp.pick(:'d', '{quality,cities}', :orizona)->>'cancelled')::int, 1, 'um cancelado em Orizona');
select is((pg_temp.pick(:'d', '{quality,cities}', :leopoldo)->>'cancelled')::int, 0, 'nada de uma cidade aparece na outra');
select is((:'d'::jsonb #>> '{quality,cancel_reasons,0,reason}'), 'Central: Cliente desistiu', 'o motivo do cancelamento aparece');
select is((pg_temp.pick(:'d', '{quality,cities}', :orizona)->>'late_dispatch')::int, 1, 'pedido há mais de 2 minutos sem entregador entra na demora');

select * from finish();
rollback;

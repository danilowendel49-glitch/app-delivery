-- Um período só para o painel da rede: as telas concordam entre si e o total do Marketing só conta campanha.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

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
create or replace function pg_temp.pick(d jsonb, path text[], city uuid) returns jsonb language sql as $$
  select r from jsonb_array_elements(d #> path) r where coalesce(r->>'city_id', r->>'id') = city::text;
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

update orders set created_at = now() - interval '500 days';
select id as burger from stores where city_id = :orizona and status = 'ativa' order by name limit 1 \gset
select pg_temp.login(:franq);
select launch_order(:'burger', '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select launch_order(:'burger', '62 99999-1111', 'Ana Lima', 'retirada', subtotal_cents => 3000, confirmed => true) ->> 'order_id' as o2 \gset
select pg_temp.logout();
-- o1 é de hoje; o2 foi há 10 dias (fora dos 7 dias, dentro dos 30)
update orders set created_at = now() - interval '10 days' where id = :'o2';

-- Uma campanha com 2 envios e 3 avisos automáticos do mesmo dia
delete from campaign_sends;
insert into campaigns (city_id, trigger, channel, message) values (:orizona, 'manual', 'push', 'promo') returning id as camp \gset
insert into campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
  select :'camp', :orizona, :franq, 'push', 'promo', 'c' || g from generate_series(1, 2) g;
insert into campaign_sends (campaign_id, city_id, profile_id, channel, message, ref)
  select null, :orizona, :franq, 'push', 'seu pedido saiu', 'pedido:' || g from generate_series(1, 3) g;

select pg_temp.login(:rede);
select network_sales(app.sp_today() - 6, app.sp_today()) as s7 \gset
select network_sales() as s30 \gset
select network_details(app.sp_today() - 6, app.sp_today()) as d7 \gset
select network_details() as d30 \gset
select network_dashboard_more(app.sp_today() - 6, app.sp_today()) as n7 \gset
select network_dashboard_more(app.sp_today() - 89, app.sp_today()) as n90 \gset

select is((pg_temp.pick(:'s7', '{cities}', :orizona)->>'orders')::int, 1, '7 dias: só o pedido de hoje');
select is((pg_temp.pick(:'s30', '{cities}', :orizona)->>'orders')::int, 2, 'sem datas: 30 dias, os dois pedidos');
select is((pg_temp.pick(:'s7', '{stores}', :'burger')->>'sold_cents')::int, 5000, 'a loja mostra o vendido do período');
select is((pg_temp.pick(:'s7', '{cities}', :leopoldo)->>'sold_cents')::int, 0, 'venda de uma cidade não aparece na outra');
select is((pg_temp.pick(:'d7', '{quality,cities}', :orizona)->>'orders')::int, 1, 'Qualidade usa o mesmo período');
select is((:'n7'::jsonb #>> '{totals,sold}')::int, 5000, 'Visão geral dá o mesmo vendido');
select is((:'n7'::jsonb #>> '{totals,prev_sold}')::int, 3000, 'e compara com os 7 dias antes');
select is(jsonb_array_length(:'n7'::jsonb -> 'series'), 7, '7 dias: um ponto por dia');
select is(jsonb_array_length(:'n90'::jsonb -> 'series'), 13, '90 dias: um ponto por semana');
select is((select sum((p->>'sold')::int)::int from jsonb_array_elements(:'n90'::jsonb -> 'series') p), 8000, 'as semanas somam o total do período');
select is((select sum((p->>'prev_sold')::int)::int from jsonb_array_elements(:'n7'::jsonb -> 'series') p), 3000, 'os pontos do período anterior somam o total anterior');

select is((pg_temp.pick(:'d30', '{marketing,cities}', :orizona)->>'sends_push')::int, 2, 'o total de envios só conta campanha');
select is((select sum((g->>'sends')::int)::int from jsonb_array_elements(:'d30'::jsonb #> '{marketing,campaigns}') g), 2, 'e bate com a soma das campanhas');
select is((pg_temp.pick(:'d30', '{marketing,cities}', :orizona)->>'notices')::int, 3, 'os avisos automáticos aparecem à parte');

select throws_ok($$select network_sales('2026-01-10', '2026-01-01')$$, 'Período inválido', 'período de trás para a frente é recusado');
select pg_temp.login(:franq);
select throws_ok('select network_sales()', 'Só a conta da rede acessa o painel da rede', 'o franqueado não vê as vendas da rede');
select throws_ok('select network_support(app.sp_today() - 6, app.sp_today())', 'Só a conta da rede acessa o painel da rede', 'nem o suporte da rede');

select * from finish();
rollback;

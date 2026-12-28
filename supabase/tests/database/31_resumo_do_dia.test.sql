-- Resumo do dia: texto da loja e da cidade, fila de envio só com a regra ligada, sem mandar em dobro.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(14);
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

\set franqueado '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
select id as simples from products where store_id = :burger and name = 'Item simples' \gset
select format('[{"product_id": "%s", "quantity": 2}]', :'simples') as itens \gset
select ((now() at time zone 'America/Sao_Paulo')::date - 1) as ontem \gset

-- Dois pedidos: um a loja aceita e deixa pronto, o outro o cliente cancela
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as p1 \gset
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega') ->> 'order_id' as p2 \gset
select cancel_my_order(:'p2');
select pg_temp.login(:loja);
select store_accept_order(:'p1');
select store_advance_order(:'p1');
select pg_temp.logout();
-- Os dois foram feitos ontem ao meio-dia
update orders set created_at = (:'ontem'::date + time '12:00') at time zone 'America/Sao_Paulo' where id in (:'p1', :'p2');

select is(app.store_day_summary(:burger, :'ontem'),
  format('Resumo de %s da loja Burger da Praça (teste): 1 pedido, R$ 24,00 em vendas. 0 entregues, 1 cancelado.', to_char(:'ontem'::date, 'DD/MM')),
  'resumo da loja conta vendas, entregues e cancelados');
select is(app.city_day_summary(:orizona, :'ontem'),
  format('Resumo de %s em Orizona: 1 pedido, R$ 24,00 em vendas, 1 cancelado. 1 loja vendeu e 0 entregadores fizeram entregas. Loja que mais vendeu: Burger da Praça (teste).', to_char(:'ontem'::date, 'DD/MM')),
  'resumo da cidade soma as lojas');
select is(app.store_day_summary(:burger, :'ontem'::date - 5), null, 'dia sem movimento não tem resumo');
select is(app.city_day_summary(:leopoldo, :'ontem'), null, 'a outra cidade não enxerga os pedidos de Orizona');

-- Começa desligado
select is(app.run_daily_summaries(), 0, 'com a regra desligada nada entra na fila');

-- O franqueado liga, a loja não consegue
select pg_temp.login(:loja);
update cities set rules = rules || '{"daily_summary_enabled": 1}' where id = :orizona;
select pg_temp.logout();
select is(app.city_rule(:orizona, 'daily_summary_enabled', 0), 0::numeric, 'a loja não liga o resumo da cidade');
select pg_temp.login(:franqueado);
update cities set rules = rules || '{"daily_summary_enabled": 1}' where id = :orizona;
select is((city_summary_preview(:orizona) ->> 'enabled')::boolean, true, 'o franqueado liga o resumo');
select is(jsonb_array_length(city_summary_preview(:orizona) -> 'stores'), 1, 'a prévia mostra o resumo de cada loja com movimento');
select pg_temp.login(:loja);
select throws_ok(format('select city_summary_preview(%L)', :orizona), 'Sem permissão', 'a loja não abre a prévia da cidade');
select pg_temp.logout();

-- Fila de envio
select is(app.run_daily_summaries(), 2, 'entra um resumo para o dono da loja e um para o franqueado');
select is((select count(*)::int from campaign_sends where campaign_id is null and channel = 'whatsapp' and status = 'pendente'
  and profile_id in (:loja, :franqueado)), 2, 'os dois vão por WhatsApp, esperando o envio');
select is(app.run_daily_summaries(), 0, 'rodar de novo não manda em dobro');
select ok(not exists (select 1 from campaign_sends where campaign_id is null and message ~ '6290000|Karoline|Cliente Teste'),
  'o resumo não leva nome nem telefone de cliente');
select is((select count(*)::int from pending_sends(200) p join campaign_sends s on s.id = p.id where s.campaign_id is null and s.channel = 'whatsapp'), 2,
  'o enviador de mensagens enxerga os resumos na fila');

select * from finish();
rollback;

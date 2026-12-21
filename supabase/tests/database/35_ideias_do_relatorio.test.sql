-- Ideias do relatório: confirmar entrega sem código pela central e ranking de pedidos perdidos por falta de aceite.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000035', :cli, :orizona, n.id, 'Rua 5', '30' from neighborhoods n where n.city_id = :orizona and n.name = 'Centro';
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000035', :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000035', :'itens', 'dinheiro_entrega') ->> 'order_id' as o2 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000035', :'itens', 'dinheiro_entrega') ->> 'order_id' as o3 \gset
select pg_temp.login(:loja);
select store_accept_order(:'o1');
select store_advance_order(:'o1');
select store_advance_order(:'o1');

-- Confirmar entrega sem o código: só a central, e com motivo
select throws_ok(format($$select city_confirm_delivery(%L, 'cliente confirmou por telefone')$$, :'o1'), 'Pedido não encontrado', 'a loja não confirma sem o código');
select pg_temp.login(:cli);
select throws_ok(format($$select city_confirm_delivery(%L, 'recebi')$$, :'o1'), 'Pedido não encontrado', 'o cliente também não');
select pg_temp.login(:franq);
select throws_ok(format($$select city_confirm_delivery(%L, '  ok ')$$, :'o1'), 'Escreva o motivo de confirmar sem o código', 'a central precisa escrever o motivo');
select throws_ok(format($$select city_confirm_delivery(%L, 'cliente confirmou por telefone')$$, :'o2'), 'O pedido ainda não está pronto para ser entregue', 'pedido que não saiu da loja não é confirmado');
select lives_ok(format($$select city_confirm_delivery(%L, 'cliente confirmou por telefone')$$, :'o1'), 'com o motivo, a central confirma');
select pg_temp.logout();
select is((select status::text from orders where id = :'o1'), 'entregue', 'o pedido fica entregue');
select is((select note || '/' || by_profile from order_events where order_id = :'o1' and status = 'entregue'),
  'Entrega confirmada pela central sem o código: cliente confirmou por telefone/' || :franq, 'o histórico guarda o motivo e quem confirmou');

-- Ajuda com este pedido (cliente) e Tive um problema (entregador)
select pg_temp.login(:cli);
select order_help(:'o2', 'atrasado') as t1 \gset
select is(order_help(:'o2', 'atrasado'), :'t1'::uuid, 'tocar duas vezes no mesmo assunto não abre dois chamados');
select throws_ok(format($$select order_help(%L, 'outro', '  ')$$, :'o2'), 'Conte em poucas palavras o que aconteceu', 'outro assunto pede uma explicação');
select throws_ok(format($$select order_help(%L, 'cliente_ausente')$$, :'o2'), 'Escolha o que aconteceu', 'o cliente não usa os motivos do entregador');
select pg_temp.login(:loja);
select throws_ok(format($$select order_help(%L, 'atrasado')$$, :'o2'), 'Pedido não encontrado', 'quem não é o cliente nem o entregador do pedido não abre chamado por aqui');
select store_accept_order(:'o3');
select pg_temp.logout();
select is((select subject || '/' || category || '/' || status from support_tickets where id = :'t1'),
  'Cliente · pedido #' || (select number from orders where id = :'o2') || ': Pedido atrasado/problema/aberto', 'o chamado chega ao Suporte da cidade com o número do pedido');
select set_config('app.server', '1', true);
update orders set partner_id = 'a0000000-0000-0000-0000-000000000008' where id = :'o3';
select pg_temp.login('a0000000-0000-0000-0000-000000000008');
select lives_ok(format($$select order_help(%L, 'cliente_ausente', 'toquei a campainha 3 vezes')$$, :'o3'), 'o entregador do pedido avisa o problema');
select pg_temp.logout();
select is((select dispatch_alert from orders where id = :'o3'), true, 'e o pedido acende o aviso na central');

-- Pedido perdido por falta de aceite entra no ranking da loja
select set_config('app.server', '1', true);
update orders set status = 'cancelado_sistema', cancel_reason = 'A loja não aceitou a tempo' where id = :'o2';
update orders set status = 'cancelado_cliente', cancel_reason = 'Desisti' where id = :'o3';
select pg_temp.login(:franq);
select city_reports(:orizona, (now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date) as rel \gset
select is(jsonb_array_length(:'rel'::jsonb -> 'missed'), 1, 'só entra loja que perdeu pedido por falta de aceite');
select is((:'rel'::jsonb -> 'missed' -> 0 ->> 'missed')::int || '/' || (:'rel'::jsonb -> 'missed' -> 0 ->> 'missed_cents')::int || '/' || (:'rel'::jsonb -> 'missed' -> 0 ->> 'received')::int,
  '1/2900/3', 'a Burger perdeu 1 pedido de R$ 29,00 em 3 recebidos (cancelamento do cliente não conta como perdido)');
select pg_temp.login(:loja);
select throws_ok(format($$select city_reports(%L, current_date, current_date)$$, :orizona), 'Sem permissão nesta cidade', 'a loja não vê o ranking da cidade');

-- Saúde da operação
select throws_ok(format($$select city_health(%L)$$, :orizona), 'Sem permissão nesta cidade', 'a loja não vê a saúde da operação da cidade');
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000035', :'itens', 'dinheiro_entrega') ->> 'order_id' as o4 \gset
select pg_temp.logout();
update order_events set at = now() - interval '6 minutes' where order_id = :'o4' and status = 'enviado_loja';
insert into print_jobs (city_id, store_id, order_id, created_at) values (:orizona, :burger, :'o1', now() - interval '10 minutes');
insert into refunds (payment_id, amount_cents, reason, status) select id, 500, 'Teste', 'falhou' from payments where order_id = :'o1';
select pg_temp.login(:franq);
select city_health(:orizona) as h \gset
select is((:'h'::jsonb -> 'printers' -> 0 ->> 'jobs')::int, 1, 'comanda parada há 10 minutos aparece');
select is((:'h'::jsonb -> 'stores' -> 0 ->> 'orders')::int, 1, 'pedido esperando aceite há 6 minutos aparece');
select is((:'h'::jsonb -> 'refunds' -> 0 ->> 'status'), 'falhou', 'reembolso que falhou aparece');
select is(jsonb_array_length(:'h'::jsonb -> 'payments') + jsonb_array_length(:'h'::jsonb -> 'dispatch'), 0, 'o que está em ordem não aparece');

select * from finish();
rollback;

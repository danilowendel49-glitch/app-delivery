-- Pedido agendado: o cliente marca dia e hora, o pedido fica guardado e vai para a loja na hora certa.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);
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

\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Loja atende das 10h às 22h, preparo de 25 minutos, e está fechada agora (botão desligado)
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '10:00', '22:00' from generate_series(0, 6) d;
update stores set is_open = false, prep_minutes = 25 where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5, Qd. 12', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;

select id as simples from products where store_id = :burger and name = 'Item simples' \gset
select format('[{"product_id": "%s", "quantity": 2}]', :'simples') as itens \gset
-- Amanhã ao meio-dia e amanhã às 3 da manhã, no horário de Orizona
select ((date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day 12 hours') at time zone 'America/Sao_Paulo') as meio_dia,
       ((date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day 3 hours') at time zone 'America/Sao_Paulo') as madrugada \gset

select pg_temp.login(:cli);

-- Conta do pedido
select is(quote_order(:burger, 'retirada', null, :'itens') -> 'errors' ->> 0, 'A loja está fechada agora', 'sem agendar, loja fechada não recebe pedido');
select is(jsonb_array_length(quote_order(:burger, 'retirada', null, :'itens', null, false, :'meio_dia') -> 'errors'), 0, 'agendado para um horário em que a loja atende, passa');
select matches(quote_order(:burger, 'retirada', null, :'itens', null, false, now() + interval '10 minutes') -> 'errors' ->> 0, 'pelo menos 35 minutos', 'horário em cima da hora não é agendamento');
select is(quote_order(:burger, 'retirada', null, :'itens', null, false, :'meio_dia'::timestamptz + interval '8 days') -> 'errors' ->> 0, 'Dá para agendar com até 7 dias de antecedência', 'não agenda além de 7 dias');
select is(quote_order(:burger, 'retirada', null, :'itens', null, false, :'madrugada') -> 'errors' ->> 0, 'A loja não atende nesse dia e horário', 'não agenda fora do horário da loja');
select throws_ok(format($$select place_order(%L, 'retirada', null, %L, 'dinheiro_entrega', null, null, null, null, null, null, false, %L)$$, :burger, :'itens', :'madrugada'),
  'A loja não atende nesse dia e horário', 'e o pedido não é criado fora do horário');

-- Pedido agendado com pagamento na entrega
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega', null, null, null, null, null, null, false, :'meio_dia') ->> 'order_id' as pa \gset
select is((select status::text from orders where id = :'pa'), 'agendado', 'pedido agendado fica guardado');
select is((select scheduled_for from orders where id = :'pa'), :'meio_dia'::timestamptz, 'com o horário marcado');
select is((select total_cents from orders where id = :'pa'), 2400 + (select delivery_fee_cents from orders where id = :'pa'), 'o preço é o do momento da compra');
select ok(exists (select 1 from order_events where order_id = :'pa' and status = 'agendado'), 'a linha do tempo registra o agendamento');
update orders set scheduled_for = now() where id = :'pa';
select is((select scheduled_for from orders where id = :'pa'), :'meio_dia'::timestamptz, 'o cliente não muda o horário direto no banco');
select is(app.is_sale('agendado'), false, 'pedido guardado ainda não conta como venda');

-- A loja vê antes, mas só aceita quando chega a hora
select pg_temp.login(:loja);
select is((select count(*)::int from orders where id = :'pa'), 1, 'a loja enxerga o pedido agendado para se organizar');
select throws_ok(format($$select store_accept_order(%L)$$, :'pa'), 'Este pedido não está esperando aceite', 'mas não aceita antes da hora');
select throws_ok(format($$update orders set status = 'enviado_loja' where id = %L$$, :'pa'), null, null, 'nem adianta o pedido na mão');
select pg_temp.logout();

-- Relógio: entrega vai para a loja 40 minutos antes (25 de preparo + 15 de caminho)
select app.run_order_timers(:'meio_dia'::timestamptz - interval '41 minutes');
select is((select status::text from orders where id = :'pa'), 'agendado', 'antes da hora o pedido continua guardado, sem cancelar por demora');
select app.run_order_timers(:'meio_dia'::timestamptz - interval '40 minutes');
select is((select status::text from orders where id = :'pa'), 'enviado_loja', 'na hora marcada menos preparo e caminho, vai para a loja');
select pg_temp.login(:loja);
select lives_ok(format($$select store_accept_order(%L)$$, :'pa'), 'aí a loja aceita normalmente');

-- Retirada sai 25 minutos antes; cliente pode cancelar enquanto está guardado
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'dinheiro_entrega', null, null, null, null, null, null, false, :'meio_dia') ->> 'order_id' as pr \gset
select pg_temp.logout();
select is(app.order_release_at(o.store_id, o.type, o.scheduled_for), :'meio_dia'::timestamptz - interval '25 minutes', 'retirada desconta só o preparo') from orders o where id = :'pr';
select pg_temp.login(:cli);
select lives_ok(format($$select cancel_my_order(%L, 'Mudei de ideia')$$, :'pr'), 'cliente cancela o pedido agendado');
select is((select status::text from orders where id = :'pr'), 'cancelado_cliente', 'e ele fica cancelado');

-- Pix: paga na hora, o pedido fica guardado, e cancelar devolve o valor sozinho
select place_order(:burger, 'retirada', null, :'itens', 'pix_online', null, null, null, null, null, null, false, :'meio_dia') ->> 'order_id' as px \gset
select pg_temp.logout();
update payments set gateway_id = 'pay_agendado' where order_id = :'px';
set local role service_role;
select is(payment_event('pay_agendado', 'PAYMENT_RECEIVED', 2400), 'agendado', 'Pix confirmado guarda o pedido em vez de mandar para a loja');
reset role;
select is((select status::text from orders where id = :'px'), 'agendado', 'pedido pago fica agendado');
select pg_temp.login(:cli);
select cancel_my_order(:'px');
select pg_temp.logout();
select is((select format('%s %s', r.amount_cents, r.status) from refunds r join payments p on p.id = r.payment_id where p.order_id = :'px'), '2400 pendente',
  'cancelar agendado já pago devolve o valor inteiro sem precisar de aprovação');

select * from finish();
rollback;

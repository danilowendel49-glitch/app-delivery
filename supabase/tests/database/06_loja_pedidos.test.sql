-- Painel da loja: aceitar e imprimir, recusar, avançar, código de entrega, pausa e quem vê o quê.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(27);

-- O código de entrega só o cliente enxerga; o teste lê como dono do banco
create or replace function pg_temp.code(o uuid) returns text language sql security definer as $$
  select delivery_code::text from public.orders where id = o;
$$;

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

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set loja_leo '''a0000000-0000-0000-0000-000000000005'''
\set ent '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

-- Preparação: Burger aberto o dia todo, endereço do cliente, três pedidos em dinheiro
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, 'c0000000-0000-0000-0000-00000000000a', n.id, 'Rua 1', '10'
from neighborhoods n where n.city_id = 'c0000000-0000-0000-0000-00000000000a' and n.name = 'Centro';
update profiles set full_name = 'Cliente Teste', cpf = '12345678909' where id = :cli;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as p1 \gset
select place_order(:burger, 'retirada', null, :'itens', 'cartao_entrega') ->> 'order_id' as p2 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as p3 \gset
select throws_ok(format($$select store_accept_order('%s')$$, :'p1'), 'Pedido não encontrado', 'cliente não aceita o próprio pedido');
select is_empty('select * from print_jobs', 'cliente não vê a fila de impressão');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Loja de outra cidade não enxerga nada
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja_leo);
select throws_ok(format($$select store_accept_order('%s')$$, :'p1'), 'Pedido não encontrado', 'loja de Leopoldo não aceita pedido de Orizona');
select throws_ok(format($$select order_customer('%s')$$, :'p1'), 'Pedido não encontrado', 'loja de Leopoldo não vê o cliente de Orizona');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Fluxo da entrega
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja);
select is(order_customer(:'p1')->>'name', 'Cliente Teste', 'loja vê o nome do cliente');
select ok(not (order_customer(:'p1') ? 'cpf'), 'loja não vê o CPF do cliente');
select is(order_customer(:'p1')->>'phone', null, 'loja não vê o telefone do cliente');
select is(order_full(:'p1')->'customer'->>'phone', null, 'nem pela ficha completa do pedido');
select pg_temp.login('a0000000-0000-0000-0000-000000000002');
select ok(order_customer(:'p1')->>'phone' is not null, 'a central da cidade continua vendo o telefone');
select pg_temp.login(:loja);
select lives_ok(format($$select store_accept_order('%s')$$, :'p1'), 'loja aceita');
select is((select status::text from orders where id = :'p1'), 'em_preparo', 'aceitar já coloca em preparo');
select is((select array_agg(status::text order by id) from order_events where order_id = :'p1'),
  array['criado', 'enviado_loja', 'aceito', 'em_preparo'], 'linha do tempo com aceito e preparo');
select is((select count(*) from print_jobs where order_id = :'p1' and printed_at is null)::int, 1, 'aceitar manda imprimir');
select throws_ok(format($$select store_accept_order('%s')$$, :'p1'), 'Este pedido não está esperando aceite', 'não aceita duas vezes');
select is(store_advance_order(:'p1'), 'pronto', 'pedido pronto');
select is(store_advance_order(:'p1'), 'coletado', 'entregou ao entregador');
select throws_ok(format($$update orders set status = 'entregue' where id = '%s'$$, :'p1'),
  'Para marcar como entregue, use o código de entrega', 'não marca entregue sem código');
select is(complete_order(:'p1', '0000'), false, 'código errado é recusado');
select pg_temp.logout();
select delivery_code as cod1 from orders where id = :'p1' \gset
select pg_temp.login(:loja);
select lives_ok(format($$select complete_order('%s', '%s')$$, :'p1', :'cod1'), 'código certo conclui a entrega');
select is((select status::text from orders where id = :'p1'), 'entregue', 'pedido entregue');

-- Impressora marca o impresso
select lives_ok(format($$update print_jobs set printed_at = now(), printer = 'Balcão' where order_id = '%s'$$, :'p1'), 'impressora marca como impresso');
select throws_ok(format($$update print_jobs set reason = 'reimpressao' where order_id = '%s'$$, :'p1'),
  'Só dá para marcar como impresso', 'impressora não altera o resto');
select lives_ok(format($$insert into print_jobs (city_id, store_id, order_id, reason)
  values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', '%s', 'reimpressao')$$, :'p1'),
  'loja pede para imprimir de novo');

-- Retirada: pronto -> entregue com código; recusa com motivo
select lives_ok(format($$select store_accept_order('%s')$$, :'p2'), 'aceita retirada');
select is(store_advance_order(:'p2'), 'pronto', 'retirada pronta');
select throws_ok(format($$select store_reject_order('%s', '')$$, :'p3'), 'Diga o motivo para o cliente', 'recusar pede motivo');
select pg_temp.logout();

-- Pausa de 30 minutos fecha a loja para novos pedidos
select pg_temp.login(:loja);
select set_store_open(:burger, true, 30);
select pg_temp.logout();
select ok(not app.store_open_now(:burger), 'loja pausada não recebe pedido');

select * from finish();
rollback;

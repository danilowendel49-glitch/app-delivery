-- Checkout: preço conferido no servidor, taxa, cupom, split, pagamento, cancelamento, reembolso e prazos.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(36);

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
\set burger '''5a000000-0000-0000-0000-000000000001'''

-- Preparação: Burger aberto o dia todo, endereço no Centro (taxa R$ 5,00)
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, 'c0000000-0000-0000-0000-00000000000a', n.id, 'Rua 1', '10'
from neighborhoods n where n.city_id = 'c0000000-0000-0000-0000-00000000000a' and n.name = 'Centro';

select p.id as combo, g.id as grp, (select o.id from options o where o.group_id = g.id and o.name = 'Suco natural') as suco,
       (select p2.id from products p2 where p2.store_id = p.store_id and p2.name = 'Item simples') as simples
from products p join option_groups g on g.product_id = p.id
where p.store_id = :burger and p.name = 'Combo clássico' \gset

select format('[{"product_id": "%s", "quantity": 2, "unit_price_cents": 1, "selection": {"%s": ["%s"]}}]', :'combo', :'grp', :'suco') as itens,
       format('[{"product_id": "%s", "quantity": 1, "selection": {}}]', :'combo') as sem_bebida,
       format('[{"product_id": "%s", "quantity": 1}]', :'simples') as pouco \gset

select pg_temp.login(:cli);

-- ---------------------------------------------------------------------------
-- Resumo (quote)
-- ---------------------------------------------------------------------------
select is((quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens')->>'subtotal_cents')::int, 7580,
  'subtotal calculado no servidor: 2 × (34,90 + suco 3,00); preço mandado pelo app é ignorado');
select is((quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens')->>'delivery_fee_cents')::int, 500,
  'taxa de entrega do bairro Centro');
select is((quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens')->>'total_cents')::int, 8080,
  'total = subtotal + entrega');
select is((quote_order(:burger, 'retirada', null, :'itens')->>'delivery_fee_cents')::int, 0, 'retirada não paga entrega');
select ok(quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'sem_bebida')->'errors' ? 'Escolha uma opção em "Escolha a bebida"',
  'complemento obrigatório faltando aparece como erro');
select ok(quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'pouco')->'errors' ? 'O pedido mínimo da loja é R$ 20,00',
  'pedido mínimo da loja');
select is((quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'bemvindo')->>'discount_cents')::int, 500,
  'cupom BEMVINDO dá R$ 5,00 (sem diferenciar maiúscula)');
select is(quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'NAOEXISTE')->>'coupon_error', 'Cupom não encontrado',
  'cupom inexistente avisa');
select throws_ok(format($$select place_order('5b000000-0000-0000-0000-000000000001', 'retirada', null, '%s', 'dinheiro_entrega')$$, :'itens'),
  'Loja não encontrada na sua cidade', 'não dá para pedir em loja de outra cidade');

-- ---------------------------------------------------------------------------
-- Pedido em dinheiro com cupom
-- ---------------------------------------------------------------------------
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega',
                   'BEMVINDO', 10000, 'Sem cebola', 'ee000000-0000-0000-0000-000000000001') ->> 'order_id' as p1 \gset
select is((select status::text from orders where id = :'p1'), 'enviado_loja', 'dinheiro na entrega vai direto para a loja');
select is((select total_cents from orders where id = :'p1'), 7580, 'total com desconto gravado no pedido');
select is((select options_snapshot->0->>'name' from order_items where order_id = :'p1'), 'Suco natural', 'itens e complementos copiados no pedido');
select is((select address_snapshot->>'neighborhood' from orders where id = :'p1'), 'Centro', 'endereço copiado no pedido');
select is((select array_agg(status::text order by id) from order_events where order_id = :'p1'), array['criado', 'enviado_loja'],
  'linha do tempo: criado e enviado à loja');
select is((select split->>'store_cents' from payments where order_id = :'p1')::int, 6974,
  'split: loja recebe subtotal − 8% de comissão (75,80 − 6,06)');
select is((select split->>'city_cents' from payments where order_id = :'p1')::int, 606,
  'split: cidade fica com comissão + entrega − cupom da cidade');
select is(place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega',
                      'BEMVINDO', null, null, 'ee000000-0000-0000-0000-000000000001') ->> 'order_id', :'p1',
  'toque duplo no botão devolve o mesmo pedido');
select throws_ok(format($$select place_order('5a000000-0000-0000-0000-000000000001', 'retirada', null, '%s', 'dinheiro_entrega', 'BEMVINDO')$$, :'itens'),
  'Você já usou este cupom', 'cupom só uma vez por cliente');
select throws_ok(format($$select place_order('5a000000-0000-0000-0000-000000000001', 'retirada', null, '%s', 'dinheiro_entrega', null, 1000)$$, :'itens'),
  'O troco precisa ser para um valor maior que o total', 'troco menor que o total é recusado');
select is_empty($$update orders set status = 'cancelado_loja' where customer_id = 'a0000000-0000-0000-0000-000000000006' returning id$$,
  'cliente não muda status direto');

-- ---------------------------------------------------------------------------
-- Pix: só vai para a loja quando o gateway confirma
-- ---------------------------------------------------------------------------
select throws_ok(format($$select place_order('5a000000-0000-0000-0000-000000000001', 'retirada', null, '%s', 'pix_online')$$, :'itens'),
  'Informe o CPF para pagar online', 'pagamento online pede CPF');
select place_order(:burger, 'retirada', null, :'itens', 'pix_online', null, null, null, null, 'Cliente Teste', '123.456.789-09') ->> 'order_id' as p2 \gset
select is((select status::text from orders where id = :'p2'), 'aguardando_pagamento', 'Pix fica aguardando pagamento');
select is((select cpf from profiles where id = :cli), '12345678909', 'CPF salvo no perfil, só números');
select place_order(:burger, 'retirada', null, :'itens', 'pix_online') ->> 'order_id' as p3 \gset
select place_order(:burger, 'retirada', null, :'itens', 'pix_online') ->> 'order_id' as p4 \gset
select place_order(:burger, 'retirada', null, :'itens', 'pix_online') ->> 'order_id' as p5 \gset

select lives_ok(format($$select cancel_my_order('%s', 'Desisti')$$, :'p2'), 'cliente cancela antes de pagar');
select is((select status::text from payments where order_id = :'p2'), 'expirado', 'cobrança pendente fica expirada');
select throws_ok($$select payment_event('x', 'PAYMENT_RECEIVED', 1)$$, '42501', null, 'cliente não consegue fingir aviso de pagamento');
select pg_temp.logout();

update payments set gateway_id = 'pay_' || right(order_id::text, 4) where order_id in (:'p3', :'p4', :'p5');
set local role service_role;
select is(payment_event('pay_' || right(:'p3', 4), 'PAYMENT_RECEIVED', 7580), 'liberado', 'aviso do gateway libera o pedido');
select is(payment_event('pay_' || right(:'p3', 4), 'PAYMENT_RECEIVED', 7580), 'repetido', 'aviso repetido não faz nada');
select is(payment_event('pay_' || right(:'p4', 4), 'PAYMENT_CONFIRMED', 7580), 'liberado', 'cartão confirmado libera o pedido');
reset role;
select is((select status::text from orders where id = :'p3'), 'enviado_loja', 'pedido pago foi para a loja');

-- Cliente cancela pedido pago antes do aceite: reembolso automático
select pg_temp.login(:cli);
select lives_ok(format($$select cancel_my_order('%s')$$, :'p3'), 'cliente cancela pedido pago antes da loja aceitar');
select pg_temp.logout();
select is((select r.status::text from refunds r join payments p on p.id = r.payment_id where p.order_id = :'p3'), 'pendente',
  'reembolso total sai sozinho');

-- Loja aceita e depois cancela: reembolso precisa da aprovação da cidade
select pg_temp.login(:loja);
update orders set status = 'aceito' where id = :'p4';
update orders set status = 'cancelado_loja', cancel_reason = 'Acabou o pão' where id = :'p4';
select pg_temp.logout();
select is((select r.status::text from refunds r join payments p on p.id = r.payment_id where p.order_id = :'p4'), 'aguardando_aprovacao',
  'cancelado depois do aceite: reembolso aguarda a cidade');

-- ---------------------------------------------------------------------------
-- Relógio: Pix em 10 min e loja que não aceita em 2× o prazo (3 min)
-- ---------------------------------------------------------------------------
select ok(app.run_order_timers(now() + interval '11 minutes') >= 2, 'relógio cancela o que passou do prazo');
select is((select status::text from orders where id = :'p5'), 'cancelado_sistema', 'Pix não pago em 10 minutos é cancelado');
select is((select note from order_events where order_id = :'p1' order by id desc limit 1), 'A loja não aceitou a tempo',
  'loja que não aceita a tempo: pedido cancelado com o motivo na linha do tempo');

select * from finish();
rollback;

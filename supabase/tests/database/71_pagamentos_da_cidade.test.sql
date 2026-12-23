-- Aba Pagamentos da cidade: gateway escolhido pelo franqueado, maquininhas com taxas,
-- com quem fica o dinheiro da entrega (loja ou franqueado) e o efeito no repasse da loja.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(37);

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
-- Cliente pede, loja aceita, a central passa ao Gabriel, ele coleta e entrega
create or replace function pg_temp.order_and_deliver(pay public.payment_method, kind text default null) returns uuid language plpgsql as $$
declare
  oid uuid;
  itens jsonb;
begin
  perform pg_temp.logout();
  select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 2)) into itens
  from public.products where store_id = '5a000000-0000-0000-0000-000000000001' and name = 'Item simples';
  perform pg_temp.login('a0000000-0000-0000-0000-000000000006');
  oid := (public.place_order('5a000000-0000-0000-0000-000000000001', 'entrega', 'ad000000-0000-0000-0000-000000000067', itens, pay) ->> 'order_id')::uuid;
  if kind is not null then perform public.set_order_card_kind(oid, kind); end if;
  perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
  perform public.store_accept_order(oid);
  perform pg_temp.login('a0000000-0000-0000-0000-000000000002');
  perform public.city_assign_partner(oid, 'a0000000-0000-0000-0000-000000000008');
  perform pg_temp.login('a0000000-0000-0000-0000-000000000008');
  perform public.partner_pickup_order(oid);
  perform public.complete_order(oid, pg_temp.code(oid));
  perform pg_temp.logout();
  return oid;
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from payouts;
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set commission_bp = 1000, cashback_bp = 0, is_open = true, status = 'ativa', min_order_cents = 0,
  free_delivery_above_cents = null, own_delivery = false where id = :burger;
update delivery_fee_rules set rain_extra_on = false where city_id = :orizona;
update neighborhoods set delivery_fee_cents = 700 where city_id = :orizona and name = 'Campo Formoso';
update partner_goals set active = false;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000067', :cli, :orizona, n.id, 'Rua 6', '67'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;

-- ---------------------------------------------------------------- 1) gateway
select pg_temp.login(:franq);
select lives_ok(format($$update cities set rules = rules || '{"payment_gateway": "mercado_pago"}' where id = %L$$, :orizona),
                'o franqueado escolhe o Mercado Pago na cidade dele');
select pg_temp.logout();
select is(app.city_payment_gateway(:orizona), 'mercado_pago', 'a cidade passa a usar o Mercado Pago');
select pg_temp.login(:operador);
update cities set rules = rules || '{"payment_gateway": "asaas"}' where id = :orizona;
select pg_temp.logout();
select is(app.city_payment_gateway(:orizona), 'mercado_pago', 'o operador da central não troca o gateway');

-- ---------------------------------------------------------------- 2) maquininhas
select pg_temp.login(:franq);
select city_save_card_machine(:orizona, '{"operator": "stone", "label": "Stone 1", "accepts_credit": true, "accepts_debit": true, "accepts_pix": false, "credit_bp": 319, "debit_bp": 149}') as m1 \gset
select is((select is_default from city_card_machines where id = :'m1'), true, 'a primeira maquininha vira a padrão');
select city_save_card_machine(:orizona, '{"operator": "pagbank", "label": "PagBank reserva", "accepts_credit": false, "accepts_debit": false, "accepts_pix": true, "pix_bp": 99, "is_default": true}') as m2 \gset
select is((select string_agg(label, ',' order by label) from city_card_machines where city_id = :orizona and is_default), 'PagBank reserva', 'só uma padrão por cidade');
select is(card_kinds_for_store(:burger), array['credito', 'debito', 'pix'], 'o cliente pode escolher crédito, débito ou Pix na maquininha');
select throws_ok(format($$select city_save_card_machine(%L, '{"operator": "stone", "label": "Sem nada", "accepts_credit": false, "accepts_debit": false, "accepts_pix": false}')$$, :orizona),
                 '23514', null, 'maquininha precisa aceitar ao menos uma forma');
select throws_ok(format($$select city_save_card_machine(%L, '{"operator": "stone", "label": "Taxa alta", "credit_bp": 5000}')$$, :orizona),
                 '23514', null, 'taxa acima de 20% não passa');
select throws_ok(format($$select city_save_card_machine(%L, '{"operator": "nubank", "label": "X"}')$$, :orizona),
                 '23514', null, 'só operadoras da lista');
select city_remove_card_machine(:'m2');
select is((select label from city_card_machines where city_id = :orizona and is_default), 'Stone 1', 'removida a padrão, a outra assume');
select is(card_kinds_for_store(:burger), array['credito', 'debito'], 'sem a do Pix, o cliente só vê crédito e débito');
select is((select count(*)::int from city_card_machines), 1, 'o franqueado vê as maquininhas da cidade');
select pg_temp.login(:franq_leo);
select is((select count(*)::int from city_card_machines), 0, 'franqueado de outra cidade não vê');
select throws_ok(format($$select city_save_card_machine(%L, '{"operator": "stone", "label": "Invasor"}')$$, :orizona),
                 'P0001', 'Sem acesso a esta cidade', 'nem cadastra maquininha nela');
select pg_temp.login(:loja);
select is((select count(*)::int from city_card_machines), 0, 'a loja não vê as taxas da maquininha');
select throws_ok(format('insert into city_card_machines (city_id, operator, label) values (%L, %L, %L)', :orizona, 'stone', 'Direto'),
                 '42501', null, 'ninguém grava direto na tabela');

-- ---------------------------------------------------------------- 3) com quem fica o dinheiro
select throws_ok(format($$update stores set card_held_by = 'operacao' where id = %L$$, :burger),
                 'P0001', 'Com quem fica o dinheiro da entrega só o franqueado da cidade altera', 'a loja não muda com quem fica o dinheiro');
select pg_temp.logout();
select is((select cash_held_by || '/' || card_held_by from stores where id = :burger), 'loja/loja', 'padrão: tudo fica com a loja, como antes');

-- 3a) Tudo com a loja (como sempre foi)
select pg_temp.order_and_deliver('cartao_entrega', 'debito') as a_card \gset
select pg_temp.order_and_deliver('dinheiro_entrega') as a_cash \gset
select is((select on_delivery_holder from orders where id = :'a_card'), 'loja', 'o pedido copia "fica com a loja"');
select is((select card_kind from orders where id = :'a_card'), 'debito', 'o pedido guarda a forma escolhida na maquininha');
select pg_temp.login(:franq);
select city_check_cash(:'a_cash', 'entregou');
select pg_temp.logout();
select app.close_week(:orizona, app.week_of(now()));
-- cada pedido: R$ 24,00 + R$ 7,00 de entrega = R$ 31,00; parte da loja R$ 21,60; a loja recebeu os dois inteiros
select is((select amount_cents from payouts where owner_type = 'loja' and owner_id = :burger), 2 * (2160 - 3100),
          'com a loja: ela já recebeu tudo e fica devendo a comissão e a entrega');

-- 3b) O franqueado passa tudo para ele
select pg_temp.login(:franq);
select is(city_set_all_holders(:orizona, 'operacao', 'operacao') >= 1, true, 'o franqueado aplica a todas as lojas');
select pg_temp.logout();
select is((select on_delivery_holder from orders where id = :'a_card'), 'loja', 'pedido antigo não muda');
select pg_temp.order_and_deliver('cartao_entrega', 'credito') as b_card \gset
select pg_temp.order_and_deliver('dinheiro_entrega') as b_cash \gset
select is((select on_delivery_holder from orders where id = :'b_card'), 'operacao', 'pedido novo copia "fica com o franqueado"');
select pg_temp.login(:franq);
select city_check_cash(:'b_cash', 'entregou');
select pg_temp.logout();
select app.close_week(:orizona, app.week_of(now()));
select is((select amount_cents from payouts where owner_type = 'loja' and owner_id = :burger), 2 * (2160 - 3100) + 2 * 2160,
          'com o franqueado: a loja recebe a parte dela no repasse');
select is((select (details->>'operation_card_cents')::int || '/' || (details->>'operation_cash_cents')::int from payouts where owner_type = 'loja' and owner_id = :burger),
          '3100/3100', 'o fechamento mostra o que ficou com o franqueado');
select is((select (details->>'cash_returned_cents')::int from payouts where owner_type = 'loja' and owner_id = :burger), 3100,
          'só o dinheiro que ficou na loja conta como recebido por ela');

-- ---------------------------------------------------------------- 4) forma da maquininha
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000067',
  (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) from products where store_id = :burger and name = 'Item simples'),
  'cartao_entrega') ->> 'order_id' as c1 \gset
select throws_ok(format($$select set_order_card_kind(%L, 'pix')$$, :'c1'), 'P0001', 'Esta forma não está disponível na maquininha desta cidade',
                 'só formas que alguma maquininha aceita');
select lives_ok(format($$select set_order_card_kind(%L, 'credito')$$, :'c1'), 'o cliente escolhe crédito');
select pg_temp.login(:loja);
select throws_ok(format($$select set_order_card_kind(%L, 'debito')$$, :'c1'), 'P0001', 'Pedido não encontrado', 'outra pessoa não escolhe pelo cliente');
select throws_ok(format($$update orders set on_delivery_holder = 'loja' where id = %L$$, :'c1'),
                 'P0001', 'Com quem fica o dinheiro do pedido não muda depois da compra', 'com quem fica não muda depois da compra');
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000067',
  (select jsonb_build_array(jsonb_build_object('product_id', id, 'quantity', 1)) from products where store_id = :burger and name = 'Item simples'),
  'dinheiro_entrega') ->> 'order_id' as c2 \gset
select throws_ok(format($$select set_order_card_kind(%L, 'credito')$$, :'c2'), 'P0001', 'Este pedido não é na maquininha', 'dinheiro não tem forma de maquininha');

-- ---------------------------------------------------------------- 5) tela
select pg_temp.login(:franq);
select is((select jsonb_array_length(city_payments(:orizona, app.sp_day(now()) - 1, app.sp_day(now()))->'machines')), 1, 'a tela traz as maquininhas');
select is((select sum((x->>'total_cents')::int)::int from jsonb_array_elements(city_payments(:orizona, app.sp_day(now()) - 1, app.sp_day(now()))->'on_delivery') x
           where x->>'collector' = 'operacao' and x->>'payment_method' = 'cartao_entrega'), 3100, 'e o que passou na maquininha do franqueado no período');
select throws_ok(format('select city_payments(%L, %L, %L)', :orizona, '2026-01-01', '2026-06-01'), 'P0001', 'Escolha um período de até 62 dias', 'período limitado');
select pg_temp.login(:loja);
select throws_ok(format('select city_payments(%L, %L, %L)', :orizona, '2026-12-01', '2026-12-02'), 'P0001', 'Sem acesso a esta cidade', 'a loja não abre a tela');
select pg_temp.login(:loja);
select is((select (store_statement(:burger, app.sp_day(now()) - 1, app.sp_day(now()))->'orders') @> format('[{"id": "%s", "received_by": "franqueado"}]', :'b_card')::jsonb),
          true, 'o extrato da loja mostra que ficou com o franqueado');
select pg_temp.logout();

select * from finish();
rollback;

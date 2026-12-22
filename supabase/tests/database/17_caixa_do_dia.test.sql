-- Caixa do dia: conferência do dinheiro pedido a pedido, vales, bonificações e descontos, e quem pode o quê.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(43);

-- O código de entrega só o cliente enxerga; o teste lê como dono do banco
create or replace function pg_temp.code(o uuid) returns text language sql security definer as $$
  select delivery_code::text from public.orders where id = o;
$$;

-- a equipe não lê mais a tabela de perfis direto: o teste busca o nome por uma função própria
create or replace function pg_temp.nome(p uuid) returns text language sql security definer as $$ select full_name from public.profiles where id = p $$;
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
-- Entrega um pedido de ponta a ponta (loja aceita, entregador pega e entrega)
create or replace function pg_temp.deliver(o uuid, partner uuid) returns void language plpgsql as $$
begin
  if (select status from public.orders where id = o) = 'enviado_loja' then
    perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
    perform public.store_accept_order(o);
    perform pg_temp.logout();
  end if;
  if (select type from public.orders where id = o) = 'entrega' then
    if (select partner_id from public.orders where id = o) is null then
      perform pg_temp.login('a0000000-0000-0000-0000-000000000002');
      perform public.city_assign_partner(o, partner);
    end if;
    perform pg_temp.login(partner);
    perform public.partner_pickup_order(o);
    perform public.complete_order(o, pg_temp.code(o));
  else
    perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
    perform public.store_advance_order(o);
    perform public.complete_order(o, pg_temp.code(o));
  end if;
  perform pg_temp.logout();
end $$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo_ent '''a0000000-0000-0000-0000-000000000009'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Cliente Teste', cpf = '12345678909' where id = :cli;
update partner_goals set active = false;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pa \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pb \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pc \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'cartao_entrega') ->> 'order_id' as pd \gset
select pg_temp.logout();
select pg_temp.deliver(:'pa', :gabriel);
select pg_temp.deliver(:'pb', :gabriel);
select pg_temp.deliver(:'pc', :gabriel);
select pg_temp.deliver(:'pd', :gabriel);
select total_cents as total from orders where id = :'pa' \gset
select app.week_of(now()) as wk \gset
select app.sp_day(now()) as hoje \gset

create or replace function pg_temp.saldo(p uuid) returns int language sql as $$
  select coalesce(sum(amount_cents), 0)::int from public.wallet_entries
  where owner_type = 'parceiro' and owner_id = p and week = app.week_of(now());
$$;
select pg_temp.saldo(:gabriel) as saldo0 \gset

-- ---------------------------------------------------------------------------
-- Quem vê o caixa
-- ---------------------------------------------------------------------------
select pg_temp.login(:loja);
select throws_ok(format($$select city_cash_day('%s')$$, :orizona), 'Sem acesso a esta cidade', 'loja não abre o caixa da cidade');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_cash_day('%s')$$, :orizona), 'Sem acesso a esta cidade', 'franqueado de outra cidade não abre o caixa');
select throws_ok(format($$select city_check_cash('%s', 'entregou')$$, :'pa'), 'Sem acesso a esta cidade', 'nem confere dinheiro de outra cidade');
select pg_temp.login(:cli);
select throws_ok(format($$select city_check_cash('%s', 'entregou')$$, :'pa'), 'Sem acesso a esta cidade', 'cliente não confere dinheiro');

select pg_temp.login(:operador);
select city_cash_day(:orizona) as caixa \gset
select is(jsonb_array_length(:'caixa'::jsonb -> 'partners'), 1, 'um entregador recebeu dinheiro hoje');
select is((:'caixa'::jsonb #>> '{partners,0,received_cents}')::int, 3 * :total, 'recebeu os três pedidos em dinheiro (o do cartão não entra)');
select is(jsonb_array_length(:'caixa'::jsonb #> '{partners,0,orders}'), 3, 'lista os três pedidos');
select is(:'caixa'::jsonb #>> '{partners,0,orders,0,status}', 'aguardando', 'pedido começa aguardando');

-- ---------------------------------------------------------------------------
-- Conferência pedido a pedido
-- ---------------------------------------------------------------------------
select throws_ok(format($$select city_check_cash('%s', 'entregou')$$, :'pd'), 'Este pedido não tem dinheiro com entregador', 'pedido no cartão não entra na conferência');
select throws_ok(format($$select city_check_cash('%s', 'sumiu')$$, :'pa'), 'Situação inválida', 'situação desconhecida é recusada');
select city_check_cash(:'pa', 'entregou');
select is(pg_temp.saldo(:gabriel), :saldo0 + :total, 'entregou: o dinheiro do pedido deixa de ser descontado do entregador');
select city_check_cash(:'pa', 'entregou');
select is(pg_temp.saldo(:gabriel), :saldo0 + :total, 'marcar duas vezes não soma duas vezes');

select throws_ok(format($$select city_check_cash('%s', 'parcial', %s)$$, :'pb', :total), null, 'parcial com o valor inteiro é recusado');
select throws_ok(format($$select city_check_cash('%s', 'parcial', 0)$$, :'pb'), null, 'parcial com zero é recusado');
select city_check_cash(:'pb', 'parcial', 1000, 'faltou troco');
select is(pg_temp.saldo(:gabriel), :saldo0 + :total + 1000, 'parcial: só a parte devolvida é abatida');
select city_check_cash(:'pc', 'problema', null, 'cliente diz que pagou no Pix');
select is(pg_temp.saldo(:gabriel), :saldo0 + :total + 1000, 'problema: nada é abatido');
select city_check_cash(:'pb', 'aguardando');
select is(pg_temp.saldo(:gabriel), :saldo0 + :total, 'voltar para aguardando desfaz o abatimento');

select is(city_check_cash_all(:orizona, :gabriel, :'hoje'), 1, 'tudo entregue marca só o que estava aguardando');
select is((select status from cash_checks where order_id = :'pc'), 'problema', 'e não mexe no pedido com problema');
select is(pg_temp.saldo(:gabriel), :saldo0 + 2 * :total, 'dois pedidos entregues, um com problema');

select throws_ok($$insert into cash_checks (order_id, city_id, partner_id, expected_cents) select id, city_id, partner_id, 1 from orders limit 1$$,
  '42501', null, 'ninguém grava a conferência direto na tabela');
select throws_ok($$update cash_checks set returned_cents = 0$$, '42501', null, 'nem altera');

-- ---------------------------------------------------------------------------
-- Repasse: o entregador deve só o que não devolveu, e a loja já ficou com o que ele devolveu
-- ---------------------------------------------------------------------------
select city_payouts(:orizona, :'wk') as pay \gset
select is((select (p ->> 'amount_cents')::int from jsonb_array_elements(:'pay'::jsonb -> 'partners') p where p ->> 'name' = pg_temp.nome(:gabriel)),
  pg_temp.saldo(:gabriel), 'repasse do entregador é o saldo da carteira');
select is((select (p #>> '{details,cash_returned_cents}')::int from jsonb_array_elements(:'pay'::jsonb -> 'partners') p where (p #>> '{details,cash_cents}')::int = 3 * :total),
  2 * :total, 'repasse mostra quanto ele devolveu');
select pg_temp.logout();
select is((select count(*)::int from audit_log where table_name = 'cash_checks'), 6, 'cada conferência fica no histórico');
select amount_cents as loja1 from payouts where owner_type = 'loja' and owner_id = :burger \gset
select is((select (details ->> 'cash_returned_cents')::int from payouts where owner_type = 'loja' and owner_id = :burger), 2 * :total,
  'a loja ficou com o dinheiro dos dois pedidos devolvidos');
select pg_temp.login(:operador);
select city_check_cash(:'pc', 'entregou');
select city_payouts(:orizona, :'wk');
select pg_temp.logout();
select is((select amount_cents from payouts where owner_type = 'loja' and owner_id = :burger), :loja1 - :total,
  'mais um pedido devolvido: o repasse da loja cai exatamente o valor do pedido (sem descontar duas vezes)');
select is(pg_temp.saldo(:gabriel), :saldo0 + 3 * :total, 'e o entregador não deve mais nada de dinheiro');

-- ---------------------------------------------------------------------------
-- Vales, bonificações e descontos
-- ---------------------------------------------------------------------------
select is(app.split_installments(10000, 3), array[3334, 3333, 3333], 'parcelas iguais, o centavo que sobra vai na primeira');
select pg_temp.login(:operador);
select throws_ok(format($$select city_add_adjustment('%s', '%s', 'vale', 5000)$$, :orizona, :gabriel),
  'Só o franqueado da cidade pode fazer isso', 'operador não lança vale');
select pg_temp.login(:franq);
select throws_ok(format($$select city_add_adjustment('%s', '%s', 'vale', 5000)$$, :orizona, :leo_ent),
  'Entregador não é desta cidade', 'não lança vale para entregador de outra cidade');
select throws_ok(format($$select city_add_adjustment('%s', '%s', 'vale', 0)$$, :orizona, :gabriel), 'Informe um valor maior que zero', 'valor zero é recusado');
select pg_temp.saldo(:gabriel) as saldo1 \gset
select city_add_adjustment(:orizona, :gabriel, 'vale', 10000, 3, null, 'adiantamento') as vale \gset
select is(pg_temp.saldo(:gabriel), :saldo1 - 3334, 'vale parcelado: só a primeira parcela pesa nesta semana');
select is((select array_agg(amount_cents order by week) from wallet_entries where ref like 'ajuste:' || :'vale' || ':%'), array[-3334, -3333, -3333],
  'as outras parcelas ficam nas semanas seguintes');
select city_add_adjustment(:orizona, :gabriel, 'bonificacao', 2000);
select is(pg_temp.saldo(:gabriel), :saldo1 - 3334 + 2000, 'bonificação soma');
select is(city_cancel_adjustment(:'vale'), 3, 'cancelar tira as parcelas que ainda não foram pagas');
select is(pg_temp.saldo(:gabriel), :saldo1 + 2000, 'e o saldo volta');

-- Semana paga não muda mais
select city_payouts(:orizona, :'wk');
select city_mark_payouts(array(select id from payouts where owner_type = 'parceiro' and owner_id = :gabriel and week = :'wk'), 'pago');
select throws_ok(format($$select city_check_cash('%s', 'aguardando')$$, :'pa'), 'O repasse desta semana já foi fechado para este entregador',
  'depois de pago, a conferência do dinheiro não muda');
select throws_ok(format($$select city_add_adjustment('%s', '%s', 'desconto', 500)$$, :orizona, :gabriel),
  'O repasse dessa semana já foi fechado para este entregador', 'nem entra desconto na semana paga');

-- Observação do dia e Pix da central
select pg_temp.login(:operador);
select city_set_cash_note(:orizona, :'hoje', 'faltou conferir um troco');
select city_set_cash_note(:orizona, :'hoje', 'caixa conferido');
select is(city_cash_day(:orizona) ->> 'note', 'caixa conferido', 'a observação do dia fica salva (e pode ser trocada)');
select throws_ok(format($$select city_set_cash_pix('%s', 'chave-teste')$$, :orizona), 'Só o franqueado da cidade pode fazer isso', 'operador não troca o Pix da central');
select pg_temp.login(:franq);
select city_set_cash_pix(:orizona, 'chave-teste', 'Central Teste');
select is(city_cash_day(:orizona) ->> 'pix_key', 'chave-teste', 'franqueado define o Pix da central');

select pg_temp.login(:gabriel);
select is((select count(*)::int from partner_adjustments), 2, 'o entregador vê os próprios lançamentos');
select pg_temp.logout();

select * from finish();
rollback;

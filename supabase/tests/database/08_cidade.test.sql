-- Painel da cidade: alertas e ações da central, dashboard, fechamento de segunda, aprovações,
-- cadastro do entregador e quem pode o quê.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(53);
-- Estes testes olham o despacho mais perto; chamam o entregador logo no aceite (regra "aceite" da cidade).
-- A hora de chamar (pronto, antes, aceite) é testada no 101.
update public.cities set rules = rules || '{"dispatch_when": "aceite"}' where id = 'c0000000-0000-0000-0000-00000000000a';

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
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo_ent '''a0000000-0000-0000-0000-000000000009'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
update partner_goals set active = false;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pa \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'cartao_entrega') ->> 'order_id' as pc \gset
select place_order(:burger, 'retirada', null, :'itens', 'cartao_entrega') ->> 'order_id' as pd \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'pix_online') ->> 'order_id' as pb \gset
select pg_temp.logout();
select is((select commission_cents from orders where id = :'pa'), (select round(subtotal_cents * 0.08)::int from orders where id = :'pa'),
  'comissão de 8% guardada no pedido');

-- ---------------------------------------------------------------------------
-- Central: alertas e quem enxerga
-- ---------------------------------------------------------------------------
-- Loja parada: pedido enviado há 10 minutos
update order_events set at = now() - interval '10 minutes' where order_id = :'pa' and status = 'enviado_loja';
select pg_temp.login(:operador);
select ok(exists (select 1 from jsonb_array_elements(city_alerts(:orizona)) a where a ->> 'kind' = 'loja_parada' and (a ->> 'order_id')::uuid = :'pa'),
  'loja que não aceitou aparece em "precisa de você"');
select is((select a ->> 'phone' from jsonb_array_elements(city_alerts(:orizona)) a where a ->> 'kind' = 'loja_parada'), '(62) 9••••-0004',
  'com o telefone do dono mascarado (o número inteiro sai por "Ver número", com registro)');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_alerts('%s')$$, :orizona), 'Sem acesso a esta cidade', 'franqueado de Leopoldo não vê Orizona');
select throws_ok(format($$select city_dashboard('%s')$$, :orizona), 'Sem acesso a esta cidade', 'nem o dashboard');
select pg_temp.login(:cli);
select throws_ok(format($$select city_alerts('%s')$$, :orizona), 'Sem acesso a esta cidade', 'cliente não vê a central');
select pg_temp.login(:loja);
select throws_ok(format($$select city_payouts('%s')$$, :orizona), 'Sem acesso a esta cidade', 'loja não vê os repasses da cidade');
select pg_temp.logout();

-- Sem entregador: ninguém online, o pedido fica marcado
-- (a loja aceita dentro do tempo; depois do tempo o aceite trava, teste 140)
update order_events set at = now() where order_id = :'pa' and status = 'enviado_loja';
select pg_temp.login(:loja);
select store_accept_order(:'pa');
select pg_temp.logout();
update orders set dispatch_alert = true, dispatch_round = 4 where id = :'pa';
select pg_temp.login(:operador);
select ok(exists (select 1 from jsonb_array_elements(city_alerts(:orizona)) a where a ->> 'kind' = 'sem_entregador'), 'pedido sem entregador vira alerta');
select throws_ok(format($$select city_dispatch_bonus('%s', 5000)$$, :'pa'), 'Bônus entre R$ 1,00 e R$ 20,00', 'bônus tem limite');
select pg_temp.login(:reuber);
select partner_set_online(true, -17.0358, -48.2962);
select pg_temp.login(:operador);
select city_dispatch_bonus(:'pa', 300);
select pg_temp.logout();
select is((select partner_id from dispatch_offers where order_id = :'pa' and responded_at is null), :reuber::uuid, 'oferecer bônus manda a oferta de novo');
select is((select amount_cents from dispatch_offers where order_id = :'pa' and responded_at is null), 800, 'já com R$ 3,00 a mais');
select is((select note from order_events where order_id = :'pa' and note like 'Central%'), 'Central ofereceu bônus de R$ 3,00 ao entregador', 'fica na linha do tempo');

-- Passar na mão para outro entregador
select pg_temp.login(:operador);
select throws_ok(format($$select city_assign_partner('%s', '%s')$$, :'pa', :leo_ent), 'Entregador não encontrado nesta cidade', 'não passa para entregador de outra cidade');
select city_assign_partner(:'pa', :gabriel);
select pg_temp.logout();
select ok((select partner_id = :gabriel and not dispatch_alert and partner_amount_cents = 800 from orders where id = :'pa'), 'central passou o pedido para o Gabriel');
select ok((select bool_and(response = 'cancelado') from dispatch_offers where order_id = :'pa' and partner_id = :reuber), 'a oferta do Reuber é fechada');

-- Cancelar pela central
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as px \gset
select pg_temp.login(:operador);
select throws_ok(format($$select city_cancel_order('%s', '')$$, :'px'), 'Informe o motivo do cancelamento', 'cancelar pede motivo');
select city_cancel_order(:'px', 'Cliente ligou desistindo');
select pg_temp.logout();
select is((select status::text || ' / ' || cancel_reason from orders where id = :'px'), 'cancelado_sistema / Central: Cliente ligou desistindo', 'cancelado pela central');

-- ---------------------------------------------------------------------------
-- Entregas da semana e fechamento
-- ---------------------------------------------------------------------------
select pg_temp.deliver(:'pa', :gabriel);
select pg_temp.deliver(:'pc', :gabriel);
select pg_temp.deliver(:'pd', null);
update payments set gateway_id = 'pay_cid' where order_id = :'pb';
set local role service_role;
select payment_event('pay_cid', 'PAYMENT_RECEIVED', (select amount_cents from payments where order_id = :'pb'));
reset role;
select pg_temp.deliver(:'pb', :reuber);
select is((select count(*)::int from orders where id in (:'pa', :'pb', :'pc', :'pd') and status = 'entregue'), 4, 'quatro pedidos entregues');

select pg_temp.login(:franq);
select city_payouts(:orizona, app.week_of(now())) as pay \gset
select pg_temp.logout();
-- Loja: dinheiro com o entregador = a loja recebe a parte dela; maquininha e balcão = ela já ficou com tudo e deve a comissão (e a entrega)
select is((:'pay'::jsonb -> 'stores' -> 0 ->> 'amount_cents')::int,
  (select sum(subtotal_cents - commission_cents) filter (where id in (:'pa', :'pb'))
        + sum(subtotal_cents - commission_cents - total_cents) filter (where id in (:'pc', :'pd'))
   from orders where id in (:'pa', :'pb', :'pc', :'pd'))::int,
  'saldo da loja: recebe pelo dinheiro e pelo Pix do app (sem divisão na hora), desconta o que ficou com ela');
select is((:'pay'::jsonb -> 'stores' -> 0 -> 'details' ->> 'orders')::int, 4, 'quatro pedidos no extrato da loja');
select is((:'pay'::jsonb -> 'stores' -> 0 -> 'details' ->> 'commission_cents')::int,
  (select sum(commission_cents)::int from orders where id in (:'pa', :'pb', :'pc', :'pd')), 'comissão da semana');
select is((select (p ->> 'amount_cents')::int from jsonb_array_elements(:'pay'::jsonb -> 'partners') p where p ->> 'name' like 'Entregador Orizona%'),
  (select sum(amount_cents)::int from wallet_entries where owner_id = :gabriel), 'saldo do entregador = carteira da semana');
select ok((select (p ->> 'amount_cents')::int < 0 from jsonb_array_elements(:'pay'::jsonb -> 'partners') p where p ->> 'name' like 'Entregador Orizona%'),
  'Gabriel ficou com o dinheiro do cliente: saldo negativo, ele repassa');
select is((select (p -> 'details' ->> 'cash_cents')::int from jsonb_array_elements(:'pay'::jsonb -> 'partners') p where p ->> 'name' like 'Entregador Orizona%'),
  (select total_cents from orders where id = :'pa'), 'dinheiro do cliente que ficou com ele');
select is((select count(*)::int from payouts where city_id = :orizona and week = app.week_of(now())), 3, 'uma linha por loja e por entregador');

select (:'pay'::jsonb -> 'stores' -> 0 ->> 'id') as store_payout \gset
select (select p ->> 'id' from jsonb_array_elements(:'pay'::jsonb -> 'partners') p where p ->> 'name' like 'Entregador Orizona%') as partner_payout \gset
select (select p ->> 'id' from jsonb_array_elements(:'pay'::jsonb -> 'partners') p where p ->> 'name' like 'Reuber%') as reuber_payout \gset
select pg_temp.login(:operador);
select throws_ok(format($$select city_mark_payouts(array['%s']::uuid[], 'pago')$$, :'reuber_payout'), 'Só o franqueado da cidade pode fazer isso', 'operador não paga');
select pg_temp.login(:franq);
select lives_ok(format($$select city_mark_payouts(array['%s']::uuid[], 'pago')$$, :'reuber_payout'), 'franqueado marca o Reuber como pago');
select throws_ok(format($$select city_mark_payouts(array['%s']::uuid[], 'pago')$$, :'partner_payout'), 'Saldo negativo: envie a cobrança em vez de pagar', 'saldo negativo não se paga');
select lives_ok(format($$select city_mark_payouts(array['%s']::uuid[], 'cobranca_enviada')$$, :'partner_payout'), 'cobra o Gabriel por Pix');
select pg_temp.logout();
select ok((select status = 'pago' and paid_by = :franq and paid_at is not null from payouts where id = :'reuber_payout'), 'pago, com quem e quando');
-- Pago não muda mais, mesmo recalculando
select amount_cents as paid_amount from payouts where id = :'partner_payout' \gset
insert into wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week) values (:orizona, 'parceiro', :gabriel, 'bonus', 999, app.week_of(now()));
select pg_temp.login(:franq);
select city_payouts(:orizona, app.week_of(now()));
select pg_temp.logout();
select is((select amount_cents from payouts where id = :'partner_payout'), :paid_amount, 'repasse pago não é recalculado');
select app.close_last_week();
select ok(true, 'fechamento de segunda roda sem erro');

-- Dashboard
select pg_temp.login(:operador);
select city_dashboard(:orizona, 'hoje') as dash \gset
select pg_temp.logout();
select is((:'dash'::jsonb ->> 'orders')::int, 4, 'dashboard: 4 vendas hoje (cancelado não conta)');
select is((:'dash'::jsonb ->> 'sold_cents')::int, (select sum(total_cents)::int from orders where id in (:'pa', :'pb', :'pc', :'pd')), 'dashboard: total vendido');
select is((:'dash'::jsonb ->> 'cancelled')::int, 1, 'dashboard: cancelados');
select is(jsonb_array_length(:'dash'::jsonb -> 'by_hour'), 24, 'pedidos por hora');
select is(jsonb_array_length(:'dash'::jsonb -> 'week'), 7, 'semana dia a dia');

-- ---------------------------------------------------------------------------
-- Cadastro do entregador e aprovação
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli_leo);
select throws_ok(format($$select partner_sign_up('%s', 'Lucas Ferreira', '111.111.111-11', 'moto', 'CG 160', 'ABC1D23', 'lucas@pix', '{}', true)$$, :orizona),
  'CPF inválido', 'CPF é conferido');
select throws_ok(format($$select partner_sign_up('%s', 'Lucas Ferreira', '529.982.247-25', 'moto', 'CG 160', 'ABC1D23', 'lucas@pix', '{}', true)$$, :orizona),
  'Envie as fotos dos documentos', 'fotos são obrigatórias');
select throws_ok(format($$select partner_sign_up('%s', 'Lucas Ferreira', '529.982.247-25', 'moto', 'CG 160', 'ABC1D23', 'lucas@pix',
  '{"cnh": "a0000000-0000-0000-0000-000000000006/cnh.jpg", "selfie": "x/s.jpg", "veiculo": "x/v.jpg"}', true)$$, :orizona),
  'Documentos inválidos', 'não aponta para fotos de outra pessoa');
select lives_ok(format($$insert into storage.objects (bucket_id, name, owner) values ('partner-docs', '%s/cnh.jpg', '%s')$$, :cli_leo, :cli_leo),
  'envia a foto na própria pasta');
select throws_ok(format($$insert into storage.objects (bucket_id, name, owner) values ('partner-docs', '%s/cnh.jpg', '%s')$$, :gabriel, :cli_leo),
  '42501', null, 'não envia foto na pasta de outro');
select lives_ok(format($$select partner_sign_up('%1$s', 'Lucas Ferreira', '529.982.247-25', 'moto', 'CG 160', 'abc1d23', 'lucas@pix',
  '{"cnh": "%2$s/cnh.jpg", "selfie": "%2$s/selfie.jpg", "veiculo": "%2$s/doc.jpg"}', true)$$, :orizona, :cli_leo), 'cadastro enviado');
select pg_temp.logout();
select ok((select status = 'em_analise' and plate = 'ABC1D23' and city_id = :orizona from partners where id = :cli_leo), 'fica em análise em Orizona');
select pg_temp.login(:cli_leo);
select throws_ok($$select partner_set_online(true, -17.03, -48.29)$$, 'Seu cadastro ainda não foi aprovado pela cidade', 'em análise não fica online');

select pg_temp.login(:franq_leo);
select is_empty(format($$select 1 from storage.objects where bucket_id = 'partner-docs' and name like '%s/%%'$$, :cli_leo), 'outra cidade não vê as fotos');
select pg_temp.login(:operador);
select ok(exists (select 1 from jsonb_array_elements(city_people(:orizona) -> 'pending') p where (p ->> 'id')::uuid = :cli_leo and p ->> 'kind' = 'entregador'),
  'aparece em "esperando sua aprovação"');
select isnt_empty(format($$select 1 from storage.objects where bucket_id = 'partner-docs' and name like '%s/%%'$$, :cli_leo), 'a cidade vê as fotos');
select throws_ok(format($$select city_review_partner('%s', true)$$, :cli_leo), 'Só o franqueado da cidade pode fazer isso', 'operador não aprova');
select pg_temp.login(:franq);
select throws_ok(format($$select city_review_partner('%s', false)$$, :cli_leo), 'Informe o motivo da recusa', 'recusa pede motivo');
select city_review_partner(:cli_leo, false, 'Foto da CNH tremida');
select pg_temp.login(:cli_leo);
select ok((select partner_home() ->> 'status' = 'recusado' and partner_home() ->> 'review_note' = 'Foto da CNH tremida'),
  'quem foi recusado vê o motivo no app');
select pg_temp.logout();
update partners set status = 'em_analise' where id = :cli_leo; -- reenviou o cadastro
select pg_temp.login(:franq);
select city_review_partner(:cli_leo, true);
select pg_temp.logout();
select ok((select status = 'aprovado' from partners where id = :cli_leo)
  and exists (select 1 from user_roles where profile_id = :cli_leo and role = 'parceiro' and city_id = :orizona), 'aprovado, com o papel de parceiro');

-- Loja nova em análise
insert into stores (id, city_id, name, status) values ('5a000000-0000-0000-0000-0000000000ff', :orizona, 'Gelato Mio (teste)', 'em_analise');
select pg_temp.login(:franq);
select city_review_store('5a000000-0000-0000-0000-0000000000ff', true);
select pg_temp.logout();
select is((select status::text from stores where id = '5a000000-0000-0000-0000-0000000000ff'), 'ativa', 'loja aprovada');

select * from finish();
rollback;

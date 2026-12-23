-- Gateway de pagamento por cidade: Asaas por padrão, só a rede troca, o pagamento guarda o gateway
-- da compra e, no Mercado Pago, a parte da loja vai no repasse (sem divisão automática).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(20);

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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

select is(app.city_payment_gateway(:leopoldo), 'asaas', 'sem escolha, a cidade usa o Asaas');

-- O franqueado escolhe o gateway da cidade dele (desde 23/12; antes só a rede)
select pg_temp.login(:franq_leo);
select lives_ok(format($$update cities set rules = rules || '{"payment_gateway": "mercado_pago"}' where id = '%s'$$, :leopoldo),
  'o franqueado escolhe o gateway da cidade dele');
update cities set rules = rules - 'payment_gateway' where id = :leopoldo;
select lives_ok(format($$update cities set rules = rules || '{"accept_minutes": 4}' where id = '%s'$$, :leopoldo), 'as outras regras ele continua alterando');

-- Pedido antes da troca: nasce no Asaas
select launch_order(:lanchonete, '62 99999-3333', 'Caio Reis', 'retirada', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select pg_temp.logout();
select is((select gateway from payments where order_id = :'o1'), 'asaas', 'pagamento nasce com o gateway da cidade (Asaas)');
select ok(not (select split ? 'store_wallet' from payments where order_id = :'o1'), 'no Asaas também não há carteira da loja: nada é dividido na hora');

select pg_temp.login(:rede);
select throws_ok(format($$update cities set rules = rules || '{"payment_gateway": "outro"}' where id = '%s'$$, :leopoldo),
  'Gateway de pagamento desconhecido', 'gateway que não existe é recusado');
select lives_ok(format($$update cities set rules = rules || '{"payment_gateway": "mercado_pago"}' where id = '%s'$$, :leopoldo), 'a rede escolhe o Mercado Pago para a cidade');
select pg_temp.logout();
select is(app.city_payment_gateway(:leopoldo), 'mercado_pago', 'a cidade passa a usar o Mercado Pago');
select is(app.city_payment_gateway(:orizona), 'asaas', 'a outra cidade não muda');

-- Pedido depois da troca
select pg_temp.login(:franq_leo);
select launch_order(:lanchonete, '62 99999-4444', 'Bia Souza', 'retirada', subtotal_cents => 4000, confirmed => true) ->> 'order_id' as o2 \gset
select pg_temp.logout();
select is((select gateway from payments where order_id = :'o2'), 'mercado_pago', 'pagamento novo nasce no Mercado Pago');
select is((select gateway from payments where order_id = :'o1'), 'asaas', 'pagamento antigo continua no gateway em que nasceu');
select ok(not (select split ? 'store_wallet' from payments where order_id = :'o2'), 'no Mercado Pago não há carteira da loja na divisão');
select throws_ok(format($$update payments set gateway = 'outro' where order_id = '%s'$$, :'o2'), '23514', null, 'o pagamento só aceita gateway conhecido');

-- ---------------------------------------------------------------------------
-- Repasse: Pix pelo Mercado Pago entra no saldo da loja (não houve divisão automática)
-- ---------------------------------------------------------------------------
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:rede);
update cities set rules = rules || '{"payment_gateway": "mercado_pago"}' where id = :orizona;
select pg_temp.login(:cli);
select place_order(:burger, 'retirada', null, :'itens', 'pix_online') ->> 'order_id' as pm \gset
select pg_temp.logout();
select is((select gateway from payments where order_id = :'pm'), 'mercado_pago', 'pedido do app na cidade com Mercado Pago');
update payments set gateway_id = '900001' where order_id = :'pm';
set local role service_role;
select is(payment_event('900001', 'PAYMENT_RECEIVED', (select amount_cents from payments where order_id = :'pm')), 'liberado', 'pagamento aprovado libera o pedido para a loja');
reset role;
select pg_temp.login(:loja);
select store_accept_order(:'pm');
select store_advance_order(:'pm');
select complete_order(:'pm', pg_temp.code(:'pm'));
select pg_temp.login(:franq);
select city_payouts(:orizona, app.week_of(now())) as pay \gset
select pg_temp.logout();
select is((select status::text from orders where id = :'pm'), 'entregue', 'pedido entregue');
select is((select amount_cents from payouts where owner_type = 'loja' and owner_id = :burger and week = app.week_of(now())),
  (select subtotal_cents - commission_cents from orders where id = :'pm'),
  'a parte da loja (subtotal menos comissão) vai no repasse');

-- ---------------------------------------------------------------------------
-- E-mail do cliente (o Pix do Mercado Pago exige)
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select lives_ok(format($$update profiles set email = 'cliente@exemplo.com' where id = '%s'$$, :cli), 'o cliente informa o próprio e-mail');
select throws_ok(format($$update profiles set email = 'sem-arroba' where id = '%s'$$, :cli), '23514', null, 'e-mail fora do formato é recusado');
select pg_temp.login(:loja);
update profiles set email = 'outro@exemplo.com' where id = :cli;
select pg_temp.logout();
select is((select email from profiles where id = :cli), 'cliente@exemplo.com', 'outra pessoa não troca o e-mail do cliente');

select * from finish();
rollback;

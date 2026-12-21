-- Verificação geral: valores do pedido travados, código de entrega só do cliente, dados reservados
-- da loja, avaliações, parte da loja com cupom da cidade, reembolso do valor certo e desbloqueio.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(41);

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
-- O código de entrega só o cliente enxerga; o teste lê como dono do banco
create or replace function pg_temp.code(o uuid) returns text language sql security definer as $$
  select delivery_code::text from public.orders where id = o;
$$;
-- A loja aceita e avança o pedido até entregar ao entregador
create or replace function pg_temp.to_collected(o uuid) returns void language plpgsql as $$
begin
  perform pg_temp.login('a0000000-0000-0000-0000-000000000004');
  perform public.store_accept_order(o);
  for i in 1..4 loop
    exit when public.store_advance_order(o) = 'coletado';
  end loop;
  perform pg_temp.logout();
end $$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from payouts;
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set commission_bp = 1000, cashback_bp = 0, is_open = true, status = 'ativa' where id = :burger;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000028', :cli, :orizona, n.id, 'Rua 5', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
-- 2 x R$ 12,00 = R$ 24,00
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:franq);
select city_save_coupon(:orizona, '{"code": "GRANDE28", "type": "valor", "value": 2400, "store_share_bp": 0, "rules": {"per_customer_limit": 5}}') as cup \gset
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000028', :'itens', 'dinheiro_entrega') ->> 'order_id' as o1 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000028', :'itens', 'dinheiro_entrega', 'GRANDE28') ->> 'order_id' as o2 \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000028', :'itens', 'pix_online') ->> 'order_id' as o3 \gset
select pg_temp.logout();

-- 1. Valores do pedido: a loja (e o entregador) não alteram direto
select pg_temp.login(:loja);
select throws_ok(format($$update orders set partner_amount_cents = 99900 where id = '%s'$$, :'o1'),
  'Valores do pedido só podem ser alterados pelo servidor', 'valor da corrida não muda por fora');
select throws_ok(format($$update orders set cashback_earn_cents = 5000 where id = '%s'$$, :'o1'),
  'Valores do pedido só podem ser alterados pelo servidor', 'cashback do pedido não muda por fora');
select throws_ok(format($$update orders set discount_store_cents = 0, commission_cents = 0 where id = '%s'$$, :'o2'),
  'Valores do pedido só podem ser alterados pelo servidor', 'parte da loja no cupom e comissão não mudam por fora');
select throws_ok(format($$update orders set source = 'lancado_loja' where id = '%s'$$, :'o1'),
  'Valores do pedido só podem ser alterados pelo servidor', 'origem do pedido não muda por fora');
select throws_ok(format($$update orders set partner_id = '%s' where id = '%s'$$, :cli, :'o1'),
  'Entregador não encontrado nesta cidade', 'só entregador aprovado da cidade entra no pedido');

-- 2. Código de entrega: só o cliente lê
select throws_ok(format($$select delivery_code from orders where id = '%s'$$, :'o1'), '42501', null, 'a loja não lê o código de entrega');
select is(my_order_code(:'o1'), null, 'nem pela função do cliente');
select pg_temp.login(:cli);
select throws_ok(format($$select delivery_code from orders where id = '%s'$$, :'o1'), '42501', null, 'o código não sai pela tabela nem para o cliente');
select ok(my_order_code(:'o1') ~ '^\d{4}$', 'o cliente lê o próprio código pela função');
select pg_temp.logout();
select is((select count(*)::int from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'orders'
  and c.column_name <> 'delivery_code' and not has_column_privilege('authenticated', 'public.orders', c.column_name, 'select')), 0,
  'todas as outras colunas do pedido continuam liberadas (coluna nova precisa de app.hide_columns)');
select is((select count(*)::int from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'stores'
  and c.column_name not in ('commission_bp', 'launched_commission_bp', 'unattended_fee_cents', 'pix_key', 'document',
    'gateway_account_id', 'review_note', 'billing_block_prev')
  and not has_column_privilege('authenticated', 'public.stores', c.column_name, 'select')), 0,
  'todas as outras colunas da loja continuam liberadas (coluna nova precisa de app.hide_columns)');

-- 3. Código errado conta tentativa; depois de 5 só a central confirma
select pg_temp.to_collected(:'o1');
select (case when pg_temp.code(:'o1') = '0000' then '1111' else '0000' end) as errado \gset
select pg_temp.code(:'o1') as certo \gset
select pg_temp.login(:loja);
select is((select count(*)::int from generate_series(1, 5) g where not complete_order(:'o1', :'errado')), 5, 'cinco códigos errados são recusados');
select pg_temp.logout();
select is((select code_attempts || '/' || status::text from orders where id = :'o1'), '5/coletado', 'as tentativas ficam gravadas e o pedido não é entregue');
select pg_temp.login(:loja);
select throws_ok(format($$select complete_order('%s', '%s')$$, :'o1', :'certo'),
  'Muitas tentativas com o código errado. Peça à central para confirmar a entrega.', 'depois de 5 erros nem o código certo passa pela loja');
select pg_temp.login(:franq);
select is(complete_order(:'o1', :'certo'), true, 'a central confirma com o código do cliente');
select pg_temp.logout();
select is((select status::text from orders where id = :'o1'), 'entregue', 'pedido entregue');

-- 4. Loja: cashback só a cidade; dados reservados fora do alcance do cliente
select pg_temp.login(:loja);
select throws_ok(format($$update stores set cashback_bp = 2000 where id = '%s'$$, :burger), 'O cashback da loja só a cidade altera', 'a loja não muda o próprio cashback');
select lives_ok(format($$update stores set pix_key = 'dono@teste.app.br' where id = '%s'$$, :burger), 'o dono muda a chave Pix da loja');
select is(store_private(:burger) ->> 'pix_key', 'dono@teste.app.br', 'a loja lê a própria chave Pix pela função');
select pg_temp.login(:cli);
select throws_ok(format($$select commission_bp, pix_key from stores where id = '%s'$$, :burger), '42501', null, 'o cliente não lê comissão nem chave Pix da loja');
select throws_ok(format($$select store_private('%s')$$, :burger), 'Loja não encontrada', 'nem pela função da loja');
select throws_ok(format($$select city_store_fees('%s')$$, :orizona), 'Sem permissão nesta cidade', 'nem pela função da cidade');
select lives_ok(format($$select name, min_order_cents, is_open from stores where id = '%s'$$, :burger), 'o cliente continua vendo os dados públicos da loja');
select throws_ok(format($$update profiles set gateway_customer_id = 'cus_de_outro' where id = '%s'$$, :cli),
  'O cadastro no banco de pagamento só o servidor altera', 'o cliente não troca o próprio cadastro no banco de pagamento');
select pg_temp.login(:franq);
select ok(jsonb_array_length(city_store_fees(:orizona)) > 0, 'a cidade lê comissões e taxas das lojas pela função');
select throws_ok(format($$update cities set franchise_id = gen_random_uuid() where id = '%s'$$, :orizona),
  'Só a rede muda a franquia da cidade', 'o franqueado não troca a cidade de franquia');

-- 5. Avaliações: a loja só responde, a cidade só esconde
select pg_temp.login(:cli);
insert into reviews (city_id, order_id, store_id, customer_id, store_rating, comment, hidden, store_reply)
values (:orizona, :'o1', :burger, :cli, 2, 'Veio frio', true, 'resposta falsa');
select pg_temp.logout();
select is((select hidden::text || '/' || coalesce(store_reply, 'sem resposta') from reviews where order_id = :'o1'), 'false/sem resposta',
  'o cliente não cria avaliação já escondida nem com resposta pronta');
select pg_temp.login(:loja);
select throws_ok(format($$update reviews set store_rating = 5, comment = 'Ótimo' where order_id = '%s'$$, :'o1'),
  'A avaliação do cliente não pode ser alterada', 'a loja não reescreve a nota nem o comentário');
select throws_ok(format($$update reviews set hidden = true where order_id = '%s'$$, :'o1'), 'Só a cidade esconde uma avaliação', 'a loja não esconde avaliação');
select lives_ok(format($$update reviews set store_reply = 'Vamos melhorar' where order_id = '%s'$$, :'o1'), 'a loja responde');
select pg_temp.login(:franq);
select lives_ok(format($$update reviews set hidden = true where order_id = '%s'$$, :'o1'), 'a cidade esconde');
select pg_temp.logout();

-- 6. Parte da loja: cupom grande pago pela cidade não tira da loja; comissão é a do dia do pedido
-- o2: subtotal 2400, comissão 10% = 240, cupom de 2400 todo pago pela cidade
select is((select (app.order_split(o) ->> 'store_cents')::int from orders o where id = :'o2'), 2400 - 240,
  'com cupom da cidade maior que a comissão, a loja recebe a parte inteira dela');
select ok((select (app.order_split(o) ->> 'store_cents')::int > o.total_cents from orders o where id = :'o2'),
  'mesmo o cliente tendo pago menos que isso');
select is((select (app.order_split(o) ->> 'city_cents')::int + (app.order_split(o) ->> 'store_cents')::int - o.total_cents from orders o where id = :'o2'), 0,
  'loja + cidade continuam somando o total do pedido');
update stores set commission_bp = 2000 where id = :burger;
select is((select (app.order_split(o) ->> 'commission_cents')::int from orders o where id = :'o1'), 240,
  'mudar a comissão da loja depois não muda a comissão de pedido antigo');
select is((select (app.order_split(o) ->> 'store_cents')::int from orders o where id = :'o1'), 2400 - 240, 'nem a parte da loja');

-- 7. Pagamento com valor diferente: devolve o que foi pago de verdade
update payments set gateway_id = 'pay_teste_28' where order_id = :'o3';
select is(payment_event('pay_teste_28', 'PAYMENT_RECEIVED', (select amount_cents + 1000 from payments where order_id = :'o3')),
  'valor_diferente', 'valor pago diferente é percebido');
select is((select r.amount_cents - p.amount_cents from refunds r join payments p on p.id = r.payment_id where p.order_id = :'o3'), 1000,
  'o reembolso é do valor recebido, não do valor do pedido');
select is((select status::text from orders where id = :'o3'), 'cancelado_sistema', 'e o pedido é cancelado');

-- 8. Cobrança: a dívida foi apagada num recálculo e a loja bloqueada volta
insert into payouts (id, city_id, owner_type, owner_id, week, period_end, amount_cents) values
  ('9b000000-0000-0000-0000-000000000028', :orizona, 'loja', :burger, '2030-01-07', '2030-01-13', -5000);
update payouts set warned_at = '2030-01-14 12:00-03' where id = '9b000000-0000-0000-0000-000000000028';
select is(app.run_store_billing('2030-01-15'), 1, 'cobrança vencida bloqueia a loja');
delete from payouts where id = '9b000000-0000-0000-0000-000000000028';
select is((select status::text || '/' || (billing_blocked_at is null)::text from stores where id = :burger), 'ativa/true',
  'a dívida sumiu e a loja volta sozinha');

select * from finish();
rollback;

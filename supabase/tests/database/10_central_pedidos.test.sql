-- Central de pedidos (inspirada no painel antigo): lançar pedido de telefone/WhatsApp, busca com filtros,
-- detalhe completo, selos (bebida, primeiro pedido) e repasse do Pix pago direto à loja.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(48);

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
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set pizza '''5a000000-0000-0000-0000-000000000002'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

select id as centro from neighborhoods where city_id = :orizona and name = 'Centro' \gset
select id as centro_leo from neighborhoods where city_id = :leopoldo and name = 'Centro' \gset
delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;

-- ---------------------------------------------------------------------------
-- Quem pode lançar
-- ---------------------------------------------------------------------------
select pg_temp.login(:cli);
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'retirada', subtotal_cents => 3000)$$, :burger),
  'Loja não encontrada', 'cliente não lança pedido');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'retirada', subtotal_cents => 3000)$$, :burger),
  'Loja não encontrada', 'franqueado de outra cidade não lança em Orizona');
select pg_temp.login(:loja);
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'retirada', subtotal_cents => 3000)$$, :pizza),
  'Loja não encontrada', 'loja não lança pedido de outra loja');

-- ---------------------------------------------------------------------------
-- Validações
-- ---------------------------------------------------------------------------
select pg_temp.login(:operador);
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'retirada', subtotal_cents => 0)$$, :burger),
  'Informe o valor do pedido', 'precisa de valor');
select throws_ok(format($$select launch_order('%s', '123', 'Ana', 'retirada', subtotal_cents => 3000)$$, :burger),
  'Telefone inválido. Use DDD + número.', 'telefone precisa ter DDD');
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'entrega', street => 'Rua 1', subtotal_cents => 3000)$$, :burger),
  'Escolha o bairro da entrega', 'entrega precisa de bairro');
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'entrega', '%s', street => 'Rua 1', subtotal_cents => 3000)$$, :burger, :'centro_leo'),
  'Escolha o bairro da entrega', 'bairro de outra cidade não vale');
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'entrega', '%s', subtotal_cents => 3000)$$, :burger, :'centro'),
  'Informe a rua da entrega', 'entrega precisa de rua');
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'retirada', subtotal_cents => 3000, payment_method => 'pix_online')$$, :burger),
  'Pedido lançado não cobra pelo app. Use dinheiro, maquininha ou Pix já pago à loja.', 'lançado não cobra online');
select throws_ok(format($$select launch_order('%s', '62 99999-1111', 'Ana', 'entrega', '%s', 'Rua 1', subtotal_cents => 3000, change_for_cents => 3000)$$, :burger, :'centro'),
  'O troco precisa ser para um valor maior que o total', 'troco menor que o total (com a entrega) não passa');

-- ---------------------------------------------------------------------------
-- Central lança: vai para a loja aceitar, com a taxa do bairro e cliente novo criado pelo telefone
-- ---------------------------------------------------------------------------
select launch_order(:burger, '(62) 99999-1111', 'Ana Telefone', 'entrega', :'centro', 'Rua 1', '20', null, 'portão azul',
  3000, null, 'dinheiro_entrega', 5000, true, '1 X-Tudo sem cebola') ->> 'order_id' as la \gset
select pg_temp.logout();
select is((select status::text from orders where id = :'la'), 'enviado_loja', 'lançado pela central espera a loja aceitar');
select is((select delivery_fee_cents from orders where id = :'la'), 500, 'taxa vem do bairro (Centro R$ 5,00)');
select is((select total_cents from orders where id = :'la'), 3500, 'total = valor + entrega, em centavos');
select is((select source from orders where id = :'la'), 'lancado_cidade', 'origem: lançado pela central');
select is((select launched_by from orders where id = :'la'), :operador::uuid, 'guarda quem lançou');
select is((select p.phone from orders o join profiles p on p.id = o.customer_id where o.id = :'la'), '5562999991111',
  'cliente criado com o telefone no formato do login');
select is((select p.full_name from orders o join profiles p on p.id = o.customer_id where o.id = :'la'), 'Ana Telefone', 'com o nome');
select is((select count(*)::int from auth.users where phone = '5562999991111'), 1, 'e uma conta para ele entrar no app depois');
select is((select count(*)::int from order_items where order_id = :'la'), 1, 'uma linha na comanda com o valor');
select is((select status::text from payments where order_id = :'la'), 'pendente', 'dinheiro: pagamento pendente até entregar');
select is((select note from order_events where order_id = :'la' and status = 'enviado_loja'), 'Pedido lançado pela central',
  'linha do tempo diz que foi lançado');
select is((select count(*)::int from order_events where order_id = :'la' and status = 'enviado_loja'), 1, 'sem evento repetido');

-- Mesmo telefone de novo: reaproveita a conta
select pg_temp.login(:franq);
select launch_order(:burger, '62999991111', 'Outro nome', 'retirada', subtotal_cents => 1500, payment_method => 'pix_loja',
  confirmed => true) ->> 'order_id' as lb \gset
select pg_temp.logout();
select is((select customer_id from orders where id = :'lb'), (select customer_id from orders where id = :'la'), 'mesmo telefone, mesmo cliente');
select is((select p.full_name from orders o join profiles p on p.id = o.customer_id where o.id = :'lb'), 'Ana Telefone',
  'não troca o nome de quem já existe');
select is((select status::text from orders where id = :'lb'), 'em_preparo', 'já combinado com a loja: entra em preparo');
select is((select count(*)::int from print_jobs where order_id = :'lb'), 1, 'e manda imprimir');
select is((select status::text from payments where order_id = :'lb'), 'confirmado', 'Pix direto na loja já conta como pago');

-- Cliente que já tem conta
select pg_temp.login(:loja);
select launch_order(:burger, '62 90000-0006', null, 'retirada', subtotal_cents => 2000, payment_method => 'cartao_entrega') ->> 'order_id' as lc \gset
select pg_temp.logout();
select is((select customer_id from orders where id = :'lc'), :cli::uuid, 'telefone de cliente do app usa a conta dele');
select is((select status::text from orders where id = :'lc'), 'em_preparo', 'lançado pela loja já entra em preparo');
select is((select source from orders where id = :'lc'), 'lancado_loja', 'origem: lançado pela loja');

-- ---------------------------------------------------------------------------
-- Selo "possui bebida": manual no lançado, pelo produto no pedido do app
-- ---------------------------------------------------------------------------
update orders set created_at = now() - interval '1 minute' where id = :'lc';
update products set is_drink = true where store_id = :burger and name = 'Item simples';
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
values ('ad000000-0000-0000-0000-0000000000a1', :cli, :orizona, :'centro', 'Rua 5', '30');
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset
select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-0000000000a1', :'itens', 'dinheiro_entrega') ->> 'order_id' as ld \gset
select pg_temp.login(:franq);
select order_full(:'la') as fa \gset
select order_full(:'ld') as fd \gset
select is((:'fa'::jsonb ->> 'has_drink')::boolean, true, 'lançado marcado com bebida');
select is((:'fd'::jsonb ->> 'has_drink')::boolean, true, 'pedido do app com produto bebida');
select is((:'fa'::jsonb ->> 'first_order')::boolean, true, 'primeiro pedido do cliente novo');
select is((:'fd'::jsonb ->> 'first_order')::boolean, false, 'cliente 06 já tinha pedido antes (o lançado pela loja)');
select is(jsonb_array_length(:'fd'::jsonb -> 'items'), 1, 'detalhe traz os itens');
select ok((:'fd'::jsonb -> 'events' -> 0 ->> 'by_role') = 'cliente', 'histórico diz quem fez cada passo');
select ok((:'fa'::jsonb ->> 'commission_cents') is not null, 'cidade vê a comissão');

-- Loja vê o detalhe, mas sem a comissão; cliente não vê
select pg_temp.login(:loja);
select ok((order_full(:'la') ->> 'commission_cents') is null, 'loja vê o detalhe sem a comissão');
select pg_temp.login(:cli);
select throws_ok(format($$select order_full('%s')$$, :'la'), 'Pedido não encontrado', 'cliente não abre o detalhe da central');

-- ---------------------------------------------------------------------------
-- Busca
-- ---------------------------------------------------------------------------
select throws_ok(format($$select city_orders_search('%s')$$, :orizona), 'Sem acesso a esta cidade', 'cliente não busca pedidos');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_orders_search('%s')$$, :orizona), 'Sem acesso a esta cidade', 'franqueado de Leopoldo não vê Orizona');
select pg_temp.login(:operador);
select is((city_orders_search(:orizona) ->> 'total')::int,
  (select count(*)::int from orders where city_id = :orizona and app.sp_day(created_at) = app.sp_day(now())), 'hoje: todos os pedidos de Orizona');
select is((city_orders_search(:orizona, q => (select number::text from orders where id = :'la')) -> 'rows' -> 0 ->> 'id'), :'la',
  'acha pelo número');
select is((city_orders_search(:orizona, q => '99999-1111') ->> 'total')::int, 2, 'acha pelo telefone do cliente');
select is((city_orders_search(:orizona, statuses => array['enviado_loja']) ->> 'total')::int, 2, 'filtra por situação');
select throws_ok(format($$select city_orders_search('%s', '2026-01-01', '2026-12-31')$$, :orizona), 'Escolha um período de até 3 meses',
  'período tem limite');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Repasse: Pix pago direto à loja conta como dinheiro que já ficou com ela
-- ---------------------------------------------------------------------------
update partners set status = 'aprovado', online = true, position = extensions.st_setsrid(extensions.st_makepoint(-48.2962, -17.0331), 4326)::extensions.geography,
  position_updated_at = now() where id = :reuber;
select pg_temp.login(:loja);
select launch_order(:burger, '62 98888-2222', 'Bia Pix', 'entrega', :'centro', 'Rua 9', subtotal_cents => 4000,
  payment_method => 'pix_loja') ->> 'order_id' as le \gset
select pg_temp.login(:franq);
select city_assign_partner(:'le', :reuber);
select pg_temp.login(:reuber);
select partner_pickup_order(:'le');
select complete_order(:'le', pg_temp.code(:'le'));
select pg_temp.logout();
select app.close_week(:orizona, app.week_of(now()));
select is((select (details ->> 'store_collected_cents')::int from payouts where owner_type = 'loja' and owner_id = :burger and week = app.week_of(now())),
  4500, 'Pix direto na loja entra como já recebido pela loja (R$ 40,00 + R$ 5,00 de entrega)');
select is((select amount_cents from payouts where owner_type = 'loja' and owner_id = :burger and week = app.week_of(now())),
  (select subtotal_cents - commission_cents - total_cents from orders where id = :'le'), 'loja fica devendo a comissão e a entrega');

select * from finish();
rollback;

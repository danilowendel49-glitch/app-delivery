-- Lote 2: a central altera o valor dos produtos de um pedido em andamento e entra no painel de qualquer loja da cidade.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);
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
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set lanchonete '''5b000000-0000-0000-0000-000000000001'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
update stores set is_open = true, status = 'ativa', min_order_cents = 0, commission_bp = 1000, launched_commission_bp = null where id = :burger;

-- ---------------------------------------------------------------- alterar o valor dos produtos
select pg_temp.login(:operador);
select launch_order(:burger, '62 99999-1111', 'Ana', 'retirada', subtotal_cents => 3000, payment_method => 'dinheiro_entrega',
                    change_for_cents => 5000) ->> 'order_id' as o1 \gset
select is((select commission_cents from orders where id = :'o1'), 300, 'pedido nasce com 10% de comissão');

select pg_temp.login(:dono);
select throws_ok(format($$ select city_change_subtotal(%L, 4000, 'Cliente pediu mais um lanche') $$, :'o1'), 'P0001', 'Sem acesso a esta cidade',
  'a loja não altera o valor');
select pg_temp.login(:cli);
select throws_ok(format($$ select city_change_subtotal(%L, 4000, 'Quero pagar menos') $$, :'o1'), 'P0001', 'Sem acesso a esta cidade',
  'o cliente não altera o valor');
select pg_temp.login(:franq_leo);
select throws_ok(format($$ select city_change_subtotal(%L, 4000, 'Outra cidade') $$, :'o1'), 'P0001', 'Sem acesso a esta cidade',
  'central de outra cidade não altera');

select pg_temp.login(:operador);
select throws_ok(format($$ select city_change_subtotal(%L, 4000, ' ') $$, :'o1'), 'P0001', 'Informe o motivo da alteração', 'exige motivo');
select throws_ok(format($$ select city_change_subtotal(%L, -1, 'Erro') $$, :'o1'), 'P0001', 'Informe o novo valor dos produtos', 'não aceita valor negativo');
select throws_ok(format($$ select city_change_subtotal(%L, 3000, 'Igual') $$, :'o1'), 'P0001', 'O valor novo é igual ao atual', 'não aceita o mesmo valor');
select throws_ok(format($$ update orders set subtotal_cents = 4000, total_cents = 4000 where id = %L $$, :'o1'), 'P0001',
  'Valores do pedido só podem ser alterados pelo servidor', 'alteração direta continua travada');

select is(city_change_subtotal(:'o1', 6000, 'Cliente pediu mais um lanche') ->> 'total_cents', '6000', 'a central aumenta o valor');
select is((select subtotal_cents from orders where id = :'o1'), 6000, 'subtotal novo gravado');
select is((select total_cents from orders where id = :'o1'), 6000, 'total acompanha');
select is((select commission_cents from orders where id = :'o1'), 600, 'comissão acompanha na mesma proporção');
select is((select total_cents from order_items where order_id = :'o1'), 6000, 'a linha do pedido lançado acompanha');
select is((select change_for_cents from orders where id = :'o1'), null, 'troco que não cobre mais o total deixa de valer');
select is((select amount_cents from payments where order_id = :'o1'), 6000, 'cobrança do pedido acompanha');
select is((select (split ->> 'store_cents')::int from payments where order_id = :'o1'), 5400, 'parte da loja refeita');
select is((select count(*)::int from order_adjustments where order_id = :'o1' and old_subtotal_cents = 3000 and new_subtotal_cents = 6000
            and created_by = :operador), 1, 'alteração registrada com quem fez');
select is((select note from order_events where order_id = :'o1' order by id desc limit 1),
  'Valor dos produtos alterado de R$ 30,00 para R$ 60,00: Cliente pediu mais um lanche', 'aparece no histórico do pedido');

select lives_ok(format($$ select city_change_subtotal(%L, 2500, 'Tirou um item') $$, :'o1'), 'a central diminui o valor');
select is((select commission_cents from orders where id = :'o1'), 250, 'comissão diminui junto');

select pg_temp.login(:dono);
select is((select count(*)::int from order_adjustments where order_id = :'o1'), 2, 'a loja vê as alterações do pedido dela');
select pg_temp.login(:cli);
select is((select count(*)::int from order_adjustments), 0, 'cliente não lê a tabela de alterações');
select pg_temp.login(:franq);
select ok((select count(*) from audit_log where table_name = 'order_adjustments' and record_id in
            (select id::text from order_adjustments where order_id = :'o1')) = 2, 'franqueado vê o registro de auditoria');

-- pedido com cupom: o valor novo não pode ficar menor que o desconto
select pg_temp.logout();
select set_config('app.server', statement_timestamp()::text, true);
update orders set discount_cents = 1000, total_cents = 1500 where id = :'o1';
select pg_temp.login(:operador);
select throws_ok(format($$ select city_change_subtotal(%L, 500, 'Menor que o cupom') $$, :'o1'), 'P0001',
  'O valor novo fica menor que o desconto do pedido', 'não deixa o total ficar negativo');
select is(city_change_subtotal(:'o1', 2000, 'Ajuste com cupom') ->> 'total_cents', '1000', 'o cupom continua valendo no valor novo');

-- pedido pago pelo app não muda
select pg_temp.logout();
select set_config('app.server', statement_timestamp()::text, true);
update orders set payment_method = 'pix_online' where id = :'o1';
select pg_temp.login(:operador);
select throws_ok(format($$ select city_change_subtotal(%L, 2200, 'Pago no app') $$, :'o1'), 'P0001',
  'Pedido pago pelo app não pode ter o valor alterado', 'pedido pago pelo app não muda');

-- pedido encerrado não muda
select pg_temp.logout();
select set_config('app.server', statement_timestamp()::text, true);
update orders set payment_method = 'dinheiro_entrega' where id = :'o1';
select pg_temp.login(:operador);
select city_cancel_order(:'o1', 'Cliente desistiu');
select throws_ok(format($$ select city_change_subtotal(%L, 2200, 'Depois de cancelar') $$, :'o1'), 'P0001',
  'Este pedido já foi encerrado', 'pedido encerrado não muda');

-- ---------------------------------------------------------------- entrar no painel da loja
select pg_temp.login(:operador);
select is(app.is_store_staff(:burger), false, 'a central não é da loja antes de entrar');
select throws_ok(format($$ select city_enter_store(%L) $$, :lanchonete), 'P0001', 'Sem acesso a esta cidade', 'não entra em loja de outra cidade');
select lives_ok(format($$ select city_enter_store(%L) $$, :burger), 'a central entra na loja da cidade');
select ok(app.is_store_staff(:burger) and app.store_can(:burger, 'cardapio') and not app.is_store_owner(:burger),
  'durante a visita age como funcionário com todas as telas, nunca como dono');
select is(my_store_visit() -> 'store' ->> 'id', :burger::text, 'o painel sabe qual loja abrir');
select pg_temp.login(:franq);
select is((select count(*)::int from audit_log where action = 'entrar_na_loja' and record_id = :burger::text and actor_id = :operador), 1,
  'a entrada fica registrada');
select pg_temp.login(:dono);
select throws_ok(format($$ select city_enter_store(%L) $$, :burger), 'P0001', 'Sem acesso a esta cidade', 'quem não é da central não abre visita');

select pg_temp.login(:operador);
select city_leave_store();
select ok(not app.is_store_staff(:burger) and my_store_visit() is null, 'ao sair, o acesso acaba na hora');

select * from finish();
rollback;

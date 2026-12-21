-- Notas do mês: comissão do mês por loja e marcação de nota emitida.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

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
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Cliente Teste', cpf = '12345678909' where id = :cli;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

select pg_temp.login(:cli);
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega') ->> 'order_id' as pa \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'cartao_entrega') ->> 'order_id' as pb \gset
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'cartao_entrega') ->> 'order_id' as pc \gset
select pg_temp.logout();
select pg_temp.deliver(:'pa', :gabriel);
select pg_temp.deliver(:'pb', :gabriel);
-- pc fica sem entregar: não entra na nota
select date_trunc('month', app.sp_day(now()))::date as mes \gset

select pg_temp.login(:loja);
select throws_ok(format($$select city_invoices_month('%s')$$, :orizona), 'Sem acesso a esta cidade', 'loja não vê as notas da cidade');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_invoices_month('%s')$$, :orizona), 'Sem acesso a esta cidade', 'franqueado de outra cidade também não');
select throws_ok(format($$select city_mark_invoice('%s', '%s', true)$$, :burger, :'mes'), 'Só o franqueado da cidade pode fazer isso', 'nem marca nota de loja de outra cidade');

select pg_temp.login(:operador);
select city_invoices_month(:orizona) as notas \gset
select is(jsonb_array_length(:'notas'::jsonb -> 'stores'), 1, 'só a loja com pedido entregue no mês aparece');
select is((:'notas'::jsonb #>> '{stores,0,orders}')::int, 2, 'conta só os pedidos entregues');
select is((:'notas'::jsonb #>> '{stores,0,commission_cents}')::int,
  (select sum(commission_cents)::int from orders where id in (:'pa', :'pb')), 'a nota é a soma da comissão dos pedidos entregues');
select is((:'notas'::jsonb #>> '{stores,0,sales_cents}')::int,
  (select sum(subtotal_cents)::int from orders where id in (:'pa', :'pb')), 'vendas são os produtos, sem a taxa de entrega');
select throws_ok(format($$select city_mark_invoice('%s', '%s', true)$$, :burger, :'mes'), 'Só o franqueado da cidade pode fazer isso', 'operador não marca nota como emitida');

select pg_temp.login(:franq);
select city_mark_invoice(:burger, :'mes', true);
select city_mark_invoice(:burger, :'mes', true);
select isnt(city_invoices_month(:orizona) #>> '{stores,0,issued_at}', null, 'franqueado marca como emitida (marcar duas vezes não quebra)');
select city_mark_invoice(:burger, :'mes', false);
select is(city_invoices_month(:orizona) #>> '{stores,0,issued_at}', null, 'e desmarca');
select throws_ok(format($$insert into store_invoice_marks (store_id, month, city_id) values ('%s', '%s', '%s')$$, :burger, :'mes', :orizona),
  '42501', null, 'ninguém marca direto na tabela');
select pg_temp.logout();

select * from finish();
rollback;

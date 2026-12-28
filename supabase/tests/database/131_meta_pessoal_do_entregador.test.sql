-- Meta pessoal do entregador: só ele marca e vê, conta entregas ou ganhos, e não paga nada.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);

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
create or replace function pg_temp.order_for_gabriel(st public.order_status) returns uuid language sql as $$
  insert into public.orders (city_id, store_id, customer_id, partner_id, type, status, subtotal_cents, delivery_fee_cents,
                             total_cents, payment_method, address_snapshot)
  values ('c0000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000006',
          'a0000000-0000-0000-0000-000000000008', 'entrega', st, 3490, 500, 3990, 'cartao_entrega', '{"neighborhood": "Centro"}')
  returning id;
$$;

\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set cliente '''a0000000-0000-0000-0000-000000000006'''

-- Metas da cidade fora do caminho, para a carteira só ter o que a entrega paga
update partner_goals set active = false;

select pg_temp.login(:gabriel);
select is(partner_goals_progress() -> 'personal', 'null'::jsonb, 'sem meta pessoal, vem vazio');

select throws_ok($$ select partner_set_personal_goal('entregas', 'dia', 0) $$, '22023', null, 'meta de 0 entregas é recusada');
select throws_ok($$ select partner_set_personal_goal('ganhos', 'dia', 500) $$, '22023', null, 'meta abaixo de R$ 10 é recusada');
select throws_ok($$ select partner_set_personal_goal('horas', 'dia', 5) $$, '22023', null, 'tipo de meta desconhecido é recusado');
select throws_ok($$ select partner_set_personal_goal('entregas', 'mes', 5) $$, '22023', null, 'período desconhecido é recusado');

select is((partner_set_personal_goal('entregas', 'dia', 3)) ->> 'target', '3', 'marca a meta de 3 entregas no dia');
select (partner_goals_progress() -> 'personal' ->> 'done')::int as before \gset
select is((partner_goals_progress() -> 'personal' ->> 'done')::int,
  (select count(*)::int from orders o where o.partner_id = :gabriel and o.status = 'entregue' and exists (
     select 1 from order_events e where e.order_id = o.id and e.status = 'entregue' and app.sp_day(e.at) = app.sp_day(now()))),
  'conta as entregas de hoje, pela hora da entrega');

-- Tabela fechada para leitura direta
select throws_ok($$ select * from partner_personal_goals $$, '42501', null, 'tabela não é lida direto pelo app');
select pg_temp.logout();

-- Uma entrega hoje
select app.as_server();
select pg_temp.order_for_gabriel('coletado') as o1 \gset
update orders set status = 'entregue' where id = :'o1';
select pg_temp.logout();

select pg_temp.login(:gabriel);
select is((partner_goals_progress() -> 'personal' ->> 'done')::int, :before + 1, 'a entrega nova conta na meta pessoal');

-- Trocar para ganhos da semana: conta o que a entrega pagou
select partner_set_personal_goal('ganhos', 'semana', 20000);
select is((partner_goals_progress() -> 'personal' ->> 'done')::int,
  (select coalesce(sum(amount_cents), 0)::int from wallet_entries where owner_id = :gabriel and kind in ('entrega', 'bonus', 'meta')
     and app.week_of(created_at) = app.week_of(now())),
  'meta de ganhos soma os ganhos da semana');
select pg_temp.logout();

select is((select count(*)::int from partner_personal_goals where partner_id = :gabriel), 1, 'fica uma meta só por entregador');
select is((select count(*)::int from wallet_entries where owner_id = :gabriel and kind = 'meta'), 0, 'meta pessoal não paga bônus');

-- Cliente (não é parceiro) não marca meta
select pg_temp.login(:cliente);
select throws_ok($$ select partner_set_personal_goal('entregas', 'dia', 3) $$, null, null, 'quem não é entregador não marca meta');
select pg_temp.logout();

-- Ranking: só a linha do próprio entregador, sem nome de ninguém
select pg_temp.login(:gabriel);
select is(jsonb_array_length(partner_goals_progress() -> 'ranking'), 1, 'ranking traz só a posição do próprio entregador');
select is((partner_goals_progress() -> 'ranking' -> 0) ? 'name', false, 'ranking não traz nome');
select pg_temp.logout();

select * from finish();
rollback;

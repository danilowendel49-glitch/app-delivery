-- Resumo automático do pico (decisão do Danilo, 25/12: no painel e no celular): abre quando o pico
-- começa, fecha 10 min depois que acaba, conta os pedidos e manda ao gestor; só a cidade vê.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);

create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set atrasado '''0d000000-0000-0000-0000-000000000161'''
\set cancelado '''0d000000-0000-0000-0000-000000000162'''

-- Sem pico em nenhuma das duas cidades no começo do teste
delete from peak_windows where city_id in (:orizona, :leopoldo);
-- O servidor roda o resumo a cada 5 min: um pico aberto por ele não pode atrapalhar o teste
delete from peak_reports where city_id in (:orizona, :leopoldo);
update cities set rules = rules - 'peak_boost_until' where id in (:orizona, :leopoldo);
select ok(not app.in_peak(:orizona) and not app.in_peak(:leopoldo), 'sem horário, movimento alto ou bônus, não é pico');

-- Um pico em Orizona que começou há 100 min e acabou há 20 min, com um pedido entregue atrasado e um cancelado
insert into peak_reports (city_id, started_at, last_peak_at) values (:orizona, now() - interval '100 minutes', now() - interval '20 minutes');
insert into orders (id, city_id, store_id, customer_id, status, type, payment_method, subtotal_cents, delivery_fee_cents, total_cents, created_at, cancel_reason)
values (:atrasado, :orizona, :burger, :cli, 'entregue', 'entrega', 'dinheiro_entrega', 3300, 500, 3800, now() - interval '90 minutes', null),
       (:cancelado, :orizona, :burger, :cli, 'cancelado_loja', 'entrega', 'dinheiro_entrega', 2000, 500, 2500, now() - interval '60 minutes', 'Produto em falta');
insert into order_events (order_id, status, at) values (:atrasado, 'aceito', now() - interval '90 minutes'), (:atrasado, 'entregue', now() - interval '25 minutes');

-- Um pico curto em Leopoldo (5 min) não vira resumo
insert into peak_reports (city_id, started_at, last_peak_at) values (:leopoldo, now() - interval '25 minutes', now() - interval '20 minutes');

select is(app.peak_watch(), 1, 'o servidor fecha o pico que acabou há 10 min ou mais');
select is((select count(*)::int from peak_reports where city_id = :leopoldo), 0, 'pico de menos de 15 min não vira resumo');
select ok((select ended_at is not null from peak_reports where city_id = :orizona), 'o pico de Orizona ficou fechado');
select is((select (summary->>'late')::int from peak_reports where city_id = :orizona), 1, 'conta o pedido entregue depois da previsão');
select is((select (summary->>'cancelled')::int from peak_reports where city_id = :orizona), 1, 'conta o cancelado');
select is((select summary->'cancel_reasons'->0->>'reason' from peak_reports where city_id = :orizona), 'Produto em falta', 'mostra o motivo do cancelamento');
select is((select summary->'late_stores'->0->>'name' from peak_reports where city_id = :orizona), (select name from stores where id = :burger), 'mostra a loja com mais atrasos');
select ok((select message from campaign_sends where profile_id = :franq and ref like 'resumo_pico:%' and channel = 'whatsapp')
          ~ '^Resumo do pico em Orizona', 'o gestor recebe o resumo no WhatsApp');
select is(app.peak_watch(), 0, 'rodar de novo não manda o resumo duas vezes');
select is((select summary->>'had_window' from peak_reports where city_id = :orizona), 'false', 'guarda se havia horário de pico cadastrado');

-- Bônus ligado na hora em Leopoldo abre um pico
update cities set rules = rules || jsonb_build_object('peak_boost_until', now() + interval '1 hour') where id = :leopoldo;
select app.peak_watch();
select ok(exists (select 1 from peak_reports where city_id = :leopoldo and ended_at is null), 'o bônus ligado abre um pico novo');

-- Quem vê
select pg_temp.login(:loja);
select throws_ok(format('select city_peak_reports(%L)', :orizona), null, 'a loja não vê o resumo da cidade');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_peak_reports(%L)', :orizona), null, 'outra cidade não vê o resumo daqui');
select pg_temp.login(:franq);
select is(jsonb_array_length(city_peak_reports(:orizona) -> 'reports'), 1, 'o gestor vê o resumo no painel');
select pg_temp.logout();

select * from finish();
rollback;

-- Horários de pico: bônus por entrega só no pico e com a chave ligada; fila de espera sem punição.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;


select plan(24);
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

\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set leo '''a0000000-0000-0000-0000-000000000009'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set carlos '''a0000000-0000-0000-0000-000000000012'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''
\set burger '''5a000000-0000-0000-0000-000000000001'''

select extract(dow from now() at time zone 'America/Sao_Paulo')::int as hoje \gset
select app.partner_pay(:orizona, 1) as base \gset

-- Quem monta os horários de pico
select pg_temp.login(:loja);
select throws_ok(format($$insert into peak_windows (city_id, weekday, start_time, end_time) values (%L, 1, '18:00', '22:00')$$, :orizona), '42501', null, 'a loja não cria horário de pico');
select throws_ok(format('select city_peak(%L)', :orizona), 'Sem permissão nesta cidade', 'nem vê o painel de pico');
select pg_temp.login(:franq_leo);
select throws_ok(format($$insert into peak_windows (city_id, weekday, start_time, end_time) values (%L, 1, '18:00', '22:00')$$, :orizona), '42501', null, 'a central de outra cidade não cria aqui');
select pg_temp.login(:gabriel);
select throws_ok(format($$insert into peak_windows (city_id, weekday, start_time, end_time) values (%L, 1, '18:00', '22:00')$$, :orizona), '42501', null, 'o entregador não cria');

-- A central abre um pico que vale agora (o dia todo de hoje), sem limite de entregadores
select pg_temp.login(:franq);
select lives_ok(format($$insert into peak_windows (id, city_id, weekday, start_time, end_time) values ('9e000000-0000-0000-0000-000000000001', %L, %s, '00:00', '23:59:59')$$, :orizona, :hoje), 'a central cria o horário de pico');
select ok((city_peak(:orizona) -> 'now') is not null, 'e ele já está valendo');
select is((city_peak(:orizona) ->> 'bonus_enabled')::boolean, false, 'o bônus começa desligado');
select is((city_peak(:orizona) ->> 'bonus_cents')::int, 100, 'com R$ 1,00 como valor padrão');
select pg_temp.logout();

-- Dinheiro: sem a chave ligada, nada muda; ligada, soma o valor só no pico e só na cidade
select is(app.partner_pay(:orizona, 1), :base, 'bônus desligado: a entrega vale o mesmo de antes');
select pg_temp.login(:franq);
select throws_ok(format($$update cities set rules = rules || '{"peak_bonus_cents": 5000}' where id = %L$$, :orizona), 'Bônus de pico deve ficar entre R$ 0,00 e R$ 20,00', 'valor absurdo é recusado');
update cities set rules = rules || '{"peak_bonus_enabled": 1}' where id = :orizona;
select pg_temp.logout();
select is(app.partner_pay(:orizona, 1), :base + 100, 'bônus ligado no pico: R$ 1,00 a mais por entrega');
select is(app.peak_bonus(:leopoldo), 0, 'a outra cidade não ganha bônus por causa desta');
select is(app.peak_bonus(:orizona, now() + interval '3 days'), 0, 'fora do horário de pico não tem bônus');
select pg_temp.login(:franq);
update cities set rules = rules || '{"peak_bonus_cents": 250}' where id = :orizona;
select pg_temp.logout();
select is(app.partner_pay(:orizona, 1), :base + 250, 'a cidade muda o valor e ele passa a valer');

-- O bônus aparece separado no pedido passado ao entregador
select pg_temp.login(:franq);
select launch_order(:burger, '62 99999-1111', 'Ana Souza', 'entrega',
  neighborhood => (select id from neighborhoods where city_id = :orizona order by name limit 1),
  street => 'Rua 5', number => '30', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as o1 \gset
select city_assign_partner(:'o1', :gabriel);
select pg_temp.logout();
select is((select partner_bonus_cents from orders where id = :'o1'), 250, 'o pedido guarda o bônus de pico do entregador');
update orders set partner_id = null where id = :'o1';

-- Fila de espera: limite de 1 entregador; quem ficou online depois espera, sem perder nada
update partners set online = false;
update partner_sessions set ended_at = now() where ended_at is null;
update partners set online = true, status = 'aprovado', position = app.point(-17.03, -48.29), position_updated_at = now() where id in (:gabriel, :reuber);
insert into partner_sessions (partner_id, city_id, started_at) values (:gabriel, :orizona, now() - interval '2 hours'), (:reuber, :orizona, now() - interval '1 hour');
select ok(not app.peak_waiting(:reuber, :orizona), 'sem limite no horário, ninguém espera');
update peak_windows set max_partners = 1 where id = '9e000000-0000-0000-0000-000000000001';
select ok(not app.peak_waiting(:gabriel, :orizona), 'quem ficou online primeiro recebe pedido');
select ok(app.peak_waiting(:reuber, :orizona), 'quem entrou depois do limite espera a vez');
select ok(not app.partner_can_take(:reuber, :orizona, 1), 'e o despacho automático não oferece para ele por enquanto');
select is((select status from partners where id = :reuber), 'aprovado', 'ninguém é punido por esperar');
select pg_temp.login(:reuber);
select is((partner_peak() ->> 'waiting')::boolean, true, 'o app avisa que ele está na fila');
select is((partner_peak() ->> 'ahead')::int, 1, 'com 1 entregador na frente');
select pg_temp.logout();
-- quem está na frente sai: a vez passa para o próximo
update partners set online = false where id = :gabriel;
select ok(not app.peak_waiting(:reuber, :orizona), 'quando o da frente sai, a vez passa para ele');
select ok(app.partner_can_take(:reuber, :orizona, 1), 'e ele volta a receber oferta');

select * from finish();
rollback;

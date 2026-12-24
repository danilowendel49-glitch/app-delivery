-- Bônus do pico com 1 clique (decisão do Danilo, 24/12): o gestor liga o bônus por 1 hora sem horário
-- cadastrado, o entregador recebe e vê o cartão, e desligar volta ao valor normal.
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
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- Sem horário de pico cadastrado e com o bônus dos horários desligado
delete from peak_windows where city_id = :orizona;
update cities set rules = coalesce(rules, '{}') - 'peak_boost_until' || '{"peak_bonus_enabled": 0}' where id = :orizona;
select app.partner_pay(:orizona, 1) as base \gset
select is(app.peak_bonus(:orizona), 0, 'fora do pico e sem bônus ligado: nada a mais');

-- Quem pode ligar
select pg_temp.login(:loja);
select throws_ok(format('select city_peak_boost(%L, true)', :orizona), null, 'a loja não liga o bônus');
select pg_temp.login(:gabriel);
select throws_ok(format('select city_peak_boost(%L, true)', :orizona), null, 'o entregador não liga');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_peak_boost(%L, true)', :orizona), null, 'a central de outra cidade não liga aqui');

-- O gestor liga por 1 hora
select pg_temp.login(:franq);
select ok((city_peak_boost(:orizona, true) ->> 'until')::timestamptz between now() + interval '59 minutes' and now() + interval '61 minutes',
  'liga por 1 hora a partir de agora');
select is((city_pulse(:orizona) ->> 'peak_bonus')::boolean, true, 'a Central mostra o bônus ligado');
select ok((city_pulse(:orizona) ->> 'boost_until') is not null, 'e até quando');
select ok((city_peak(:orizona) ->> 'boost_until') is not null, 'Horários de pico também mostra');
select pg_temp.logout();

select is(app.partner_pay(:orizona, 1), :base + 100, 'a entrega vale R$ 1,00 a mais sem horário cadastrado');
select is(app.peak_bonus(:leopoldo), 0, 'só na cidade que ligou');
select is(app.peak_bonus(:orizona, now() + interval '61 minutes'), 0, 'depois de 1 hora acaba sozinho');

select pg_temp.login(:gabriel);
select is((partner_peak() ->> 'active')::boolean, true, 'o entregador vê "Horário de pico agora"');
select is((partner_peak() ->> 'bonus_cents')::int, 100, 'com + R$ 1,00 por entrega');

-- Desligar antes
select pg_temp.login(:franq);
select lives_ok(format('select city_peak_boost(%L, false)', :orizona), 'o gestor desliga antes da hora');
select pg_temp.logout();
select is(app.partner_pay(:orizona, 1), :base, 'e a entrega volta ao valor normal');

select * from finish();
rollback;

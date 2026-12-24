-- Entrega curta no pico (decisão do Danilo, 24/12): com movimento alto, a loja só aceita endereço até 3 km;
-- o gestor desfaz por 30 minutos; sem movimento alto ou com motoboy próprio, nada muda.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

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
\set burger '''5a000000-0000-0000-0000-000000000001'''

-- Endereço perto (≈ 0,3 km) e longe (≈ 5 km) da Burger da Praça, no mesmo bairro (a taxa é por bairro)
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number, location)
values ('ad000000-0000-0000-0000-000000000141', :cli, :orizona, (select id from neighborhoods where city_id = :orizona and name = 'Centro'),
        'Rua Perto', '1', app.point(-17.0360, -48.2962)),
       ('ad000000-0000-0000-0000-000000000142', :cli, :orizona, (select id from neighborhoods where city_id = :orizona and name = 'Centro'),
        'Rua Longe', '2', app.point(-17.0781, -48.2962));
update stores set delivery_area = null, own_delivery = false where id = :burger;
update cities set rules = coalesce(rules, '{}') - 'short_radius_off_until' - 'short_radius_auto' where id = :orizona;

select ok(app.delivery_fee(:burger, 'ad000000-0000-0000-0000-000000000142', 5000) ->> 'error' is null,
  'sem movimento alto, o endereço longe é atendido normalmente');

-- Falta entregador: a central (ou o automático) liga o movimento alto
select pg_temp.login(:franq);
select lives_ok(format($$select city_set_busy(%L, 'ligado', 15)$$, :orizona), 'movimento alto ligado');
select is((city_short_radius(:orizona) ->> 'active')::boolean, true, 'a Central vê a entrega curta valendo');
select pg_temp.logout();

select ok(app.delivery_fee(:burger, 'ad000000-0000-0000-0000-000000000142', 5000) ->> 'error' like 'Muito movimento agora%3 km%',
  'endereço a 5 km: a loja avisa que está entregando só até 3 km');
select ok(app.delivery_fee(:burger, 'ad000000-0000-0000-0000-000000000141', 5000) ->> 'error' is null,
  'endereço perto continua normal');

-- Loja com motoboy próprio não depende dos entregadores do app
update stores set own_delivery = true where id = :burger;
select ok(app.delivery_fee(:burger, 'ad000000-0000-0000-0000-000000000142', 5000) ->> 'error' is null, 'motoboy próprio: nada muda');
update stores set own_delivery = false where id = :burger;

-- Quem pode desfazer
select pg_temp.login(:loja);
select throws_ok(format('select city_short_radius_normal(%L, true)', :orizona), null, 'a loja não desfaz');
select pg_temp.login(:franq_leo);
select throws_ok(format('select city_short_radius_normal(%L, true)', :orizona), null, 'outra cidade não desfaz');

-- O gestor volta ao normal por 30 minutos
select pg_temp.login(:franq);
select ok((city_short_radius_normal(:orizona, true) ->> 'off_until') is not null, 'o gestor volta ao normal por 30 minutos');
select pg_temp.logout();
select ok(app.delivery_fee(:burger, 'ad000000-0000-0000-0000-000000000142', 5000) ->> 'error' is null, 'e o endereço longe volta a ser atendido');
select is((select count(*)::int from audit_log where action = 'entrega_curta_desfeita' and city_id = :orizona), 1, 'fica registrado quem desfez');

-- A cidade pode desligar de vez
select pg_temp.login(:franq);
select lives_ok(format('select city_short_radius_normal(%L, false)', :orizona), 'religar a entrega curta');
select pg_temp.logout();
update cities set rules = coalesce(rules, '{}') || '{"short_radius_auto": 0}' where id = :orizona;
select ok(app.delivery_fee(:burger, 'ad000000-0000-0000-0000-000000000142', 5000) ->> 'error' is null, 'com a regra desligada na cidade, nunca encolhe');

select * from finish();
rollback;

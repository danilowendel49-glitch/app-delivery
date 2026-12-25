-- Aviso ao entregador perto do limite de dinheiro na mão (decisão do Danilo, 25/12: só o aviso).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

create or replace function pg_temp.login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;

\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''

-- Começa sem dinheiro na mão, limite de R$ 300 e com o app instalado
delete from wallet_entries where owner_type = 'parceiro' and owner_id = :gabriel and kind in ('dinheiro_recebido', 'dinheiro_entregue');
update cities set rules = rules - 'cash_limit_cents' where id = :orizona;
insert into push_tokens (token, profile_id, platform, target) values ('ExponentPushToken[teste-117]', :gabriel, 'android', 'parceiro')
on conflict (token) do update set profile_id = excluded.profile_id, target = excluded.target;
delete from push_outbox where profile_id = :gabriel;

create or replace function pg_temp.cash(cents int, k text default 'dinheiro_recebido') returns void language sql as $$
  insert into public.wallet_entries (city_id, owner_type, owner_id, kind, amount_cents, week)
  values ('c0000000-0000-0000-0000-00000000000a', 'parceiro', 'a0000000-0000-0000-0000-000000000008', k, cents, app.week_of(now()));
$$;
create or replace function pg_temp.notices() returns int language sql as $$
  select count(*)::int from public.push_outbox where profile_id = 'a0000000-0000-0000-0000-000000000008' and ref like 'caixa%';
$$;

select pg_temp.cash(-20000);
select is(pg_temp.notices(), 0, 'com R$ 200 (67%) não avisa');
select pg_temp.cash(-5000);
select is(pg_temp.notices(), 1, 'passou de R$ 240 (80%): avisa');
select ok((select body from push_outbox where profile_id = :gabriel and ref like 'caixa80:%') ~ 'faltam R\$ 50,00',
  'o aviso diz quanto falta até o limite');
select pg_temp.cash(-1000);
select is(pg_temp.notices(), 1, 'mais um pedido entre 80% e o limite não repete o aviso');
select pg_temp.cash(-6000);
select is(pg_temp.notices(), 2, 'bateu o limite: avisa que os pedidos em dinheiro param');

-- Acertou com a central e voltou a receber: pode ser avisado de novo
select pg_temp.cash(32000, 'dinheiro_entregue');
select pg_temp.cash(-25000);
select is(pg_temp.notices(), 3, 'depois do acerto, avisa de novo ao passar de 80%');

-- Cidade sem limite não avisa
update cities set rules = rules || '{"cash_limit_cents": 0}' where id = :orizona;
select pg_temp.cash(-20000);
select is(pg_temp.notices(), 3, 'sem limite na cidade, não avisa');
update cities set rules = rules - 'cash_limit_cents' where id = :orizona;

-- A faixa do app diz quanto falta
select pg_temp.login(:gabriel);
select is((partner_cash_status() ->> 'blocked')::boolean, true, 'com R$ 450 na mão está no limite');
select is((partner_cash_status() ->> 'left_cents')::int, 0, 'e não falta nada até o limite');

select * from finish();
rollback;

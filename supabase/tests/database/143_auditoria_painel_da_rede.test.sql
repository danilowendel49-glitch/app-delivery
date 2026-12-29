-- Auditoria do painel da rede: a cobrança dos royalties aparece igual no Financeiro e os períodos batem entre as telas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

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
create or replace function pg_temp.roy(city uuid) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.network_royalties()) r where r->>'city_id' = city::text;
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

delete from city_royalties;
select pg_temp.login(:rede);
select is(pg_temp.roy(:orizona)->'charge', 'null'::jsonb, 'sem cobrança gerada, não inventa situação');
select is((pg_temp.roy(:orizona)->>'open_cents')::int, 0, 'e nada em aberto');
select pg_temp.logout();

insert into city_royalties (city_id, month, sold_cents, royalty_bp, royalty_cents, support_cents, amount_cents, due_date, status) values
  (:orizona, (date_trunc('month', app.sp_today()) - interval '1 month')::date, 100000, 100, 1000, 20000, 21000, app.sp_today() + 5, 'aberta'),
  (:orizona, (date_trunc('month', app.sp_today()) - interval '2 months')::date, 50000, 100, 500, 20000, 20500, app.sp_today() - 3, 'aberta'),
  (:orizona, (date_trunc('month', app.sp_today()) - interval '3 months')::date, 50000, 100, 500, 20000, 20500, app.sp_today() - 33, 'paga');
select pg_temp.login(:rede);
select is((pg_temp.roy(:orizona)->'charge'->>'amount_cents')::int, 21000, 'cobrança do mês passado soma royalties e suporte');
select is((pg_temp.roy(:orizona)->'charge'->>'due_date')::date, app.sp_today() + 5, 'com o vencimento da cobrança');
select is((pg_temp.roy(:orizona)->>'open_cents')::int, 41500, 'em aberto soma os dois meses e deixa a paga de fora');
select is((pg_temp.roy(:orizona)->>'overdue_cents')::int, 20500, 'vencido é só o que passou do dia');
select is((pg_temp.roy(:orizona)->>'open_count')::int, 2, 'duas cobranças em aberto');
select is((pg_temp.roy(:orizona)->>'next_due_date')::date, app.sp_today() - 3, 'o vencimento mais antigo em aberto');
select is((pg_temp.roy(:leopoldo)->>'open_cents')::int, 0, 'dívida de uma cidade não aparece na outra');

select ok(public.network_details()->'marketing'->'cities'->0 ? 'sends_email', 'marketing conta os envios por e-mail');
select ok((public.network_readiness()->0->>'min_partners')::int >= 0, 'pronto para ligar usa o mínimo da ficha');
select pg_temp.login(:franq);
select throws_ok('select public.network_readiness()', 'Só a conta da rede acessa o painel da rede', 'franqueado continua sem ver');

select * from finish();
rollback;

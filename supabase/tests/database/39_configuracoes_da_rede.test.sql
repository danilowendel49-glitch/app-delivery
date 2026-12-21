-- Configurações da rede: padrões de comissão/cashback/taxa, aplicar a todas as lojas e feriados nacionais.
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

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set bulhoes '''c0000000-0000-0000-0000-00000000000b'''

-- 1) Só a rede
select pg_temp.login(:franq);
select throws_ok($$ select network_settings_get() $$, 'Só a rede vê as configurações da rede', 'o franqueado não vê as configurações da rede');
select throws_ok($$ select network_save_settings(1000, null, 100, 50) $$, 'Só a rede muda as configurações da rede', 'nem muda');
select throws_ok($$ select network_apply_defaults(array['commission']) $$, 'Só a rede aplica o padrão às lojas', 'nem aplica às lojas');
select throws_ok($$ select network_set_holiday('2027-01-01', 'Confraternização Universal') $$, 'Só a rede cadastra feriado nacional', 'nem cadastra feriado nacional');
select throws_ok($$ select * from network_settings $$, '42501', null, 'ninguém lê a tabela direto');
select pg_temp.login(:dono);
select throws_ok($$ select network_apply_defaults(array['commission']) $$, 'Só a rede aplica o padrão às lojas', 'a loja também não aplica');

-- 2) Salvar os padrões não mexe nas lojas que já existem
select pg_temp.login(:rede);
select throws_ok($$ select network_save_settings(10001, null, 0, 50) $$, 'A comissão vai de 0% a 100%', 'comissão acima de 100% é recusada');
select throws_ok($$ select network_save_settings(1000, null, 2001, 50) $$, 'O cashback pode ser de 0% a 20%', 'cashback acima de 20% é recusado');
select lives_ok($$ select network_save_settings(1000, 500, 100, 80) $$, 'a rede salva os padrões');
select is((network_settings_get() ->> 'default_commission_bp')::int, 1000, 'o padrão novo aparece');
select is((network_settings_get() -> 'differ' ->> 'commission')::int, (network_settings_get() ->> 'stores')::int, 'todas as lojas ficam marcadas como fora do padrão');
select pg_temp.logout();
select is((select commission_bp from stores where id = :burger), 800, 'a loja que já existe continua com a comissão dela');
select is((select count(*) from audit_log where table_name = 'network_settings' and action = 'padroes'), 1::bigint, 'a mudança do padrão fica registrada');

-- 3) Loja nova nasce com o padrão
insert into stores (id, city_id, name) values ('5a000000-0000-0000-0000-000000000039', :orizona, 'Loja nova 39');
select is((select array[commission_bp, launched_commission_bp, cashback_bp, unattended_fee_cents] from stores where id = '5a000000-0000-0000-0000-000000000039'),
          array[1000, 500, 100, 80], 'loja nova nasce com os padrões da rede');

-- 4) Aplicar a todas: só o que foi escolhido, e só na cidade escolhida
select pg_temp.login(:rede);
select throws_ok($$ select network_apply_defaults(array['pix']) $$, 'Campo desconhecido', 'campo que não existe é recusado');
select is(network_apply_defaults(array['commission'], :bulhoes), (select count(*)::int from stores where city_id = :bulhoes), 'aplica a comissão só nas lojas de uma cidade');
select pg_temp.logout();
select is((select commission_bp from stores where id = :burger), 800, 'a loja da outra cidade não mudou');
select is((select count(*) from stores where city_id = :bulhoes and (commission_bp <> 1000 or cashback_bp <> 0)), 0::bigint, 'na cidade escolhida mudou a comissão e não o cashback');
select pg_temp.login(:rede);
select is(network_apply_defaults(array['commission', 'launched', 'cashback', 'unattended']), (select count(*)::int - 1 from stores), 'aplica tudo a todas (menos a loja que já estava no padrão)');
select is(network_apply_defaults(array['commission', 'launched', 'cashback', 'unattended']), 0, 'aplicar de novo não muda nada');
select pg_temp.logout();
select is((select array[commission_bp, launched_commission_bp, cashback_bp, unattended_fee_cents] from stores where id = :burger), array[1000, 500, 100, 80], 'a loja ficou com os padrões');
select ok((select count(*) from audit_log where table_name = 'stores' and action = 'padrao_da_rede' and record_id = '5a000000-0000-0000-0000-000000000001') = 1
          and (select (before ->> 'commission_bp')::int from audit_log where table_name = 'stores' and action = 'padrao_da_rede' and record_id = '5a000000-0000-0000-0000-000000000001') = 800,
          'cada loja alterada fica registrada com o valor de antes');

-- 5) Feriados nacionais
insert into holidays (city_id, day, name) values (:orizona, '2027-09-07', 'Independência (ponto facultativo local)');
select pg_temp.login(:rede);
select network_set_holiday('2027-09-07', 'Independência do Brasil');
select network_set_holiday('2027-11-15', 'Proclamação da República');
select pg_temp.logout();
insert into cities (id, name, state) values ('c0000000-0000-0000-0000-000000000039', 'Cidade Nova 39', 'GO');
select is((select array_agg(c.name || ': ' || h.name order by c.name, h.day) from holidays h join cities c on c.id = h.city_id where h.day in ('2027-09-07', '2027-11-15')),
  array['Cidade Nova 39: Independência do Brasil', 'Cidade Nova 39: Proclamação da República',
        'Leopoldo de Bulhões: Independência do Brasil', 'Leopoldo de Bulhões: Proclamação da República',
        'Orizona: Independência (ponto facultativo local)', 'Orizona: Proclamação da República'],
  'o feriado nacional vai para todas as cidades, para a cidade nova, e não troca o que a cidade já tinha');
select pg_temp.login(:rede);
select network_remove_holiday('2027-09-07');
select pg_temp.logout();
select is((select array_agg(c.name order by c.name) from holidays h join cities c on c.id = h.city_id where h.day = '2027-09-07'),
  array['Orizona'], 'remover tira das cidades, menos da que tinha um feriado próprio no dia');

select * from finish();
rollback;

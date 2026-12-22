-- Lote 6: equipe da cidade com permissão por tela (subgerente), usuários da rede e padrão de cupom da rede.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(37);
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
\set franq_b '''a0000000-0000-0000-0000-000000000003'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set novo '''a0000000-0000-0000-0000-000000000011'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set bulhoes '''c0000000-0000-0000-0000-00000000000b'''

-- ---------------------------------------------------------------- Operador de sempre continua abrindo tudo
select pg_temp.login(:operador);
select lives_ok(format($$select city_cash_day(%L)$$, :orizona), 'operador sem lista de telas abre o Caixa como antes');
select lives_ok(format($$select city_payouts(%L)$$, :orizona), 'e os Repasses');
select throws_ok(format($$select city_team(%L)$$, :orizona), null, null, 'mas não mexe na equipe');

-- ---------------------------------------------------------------- O franqueado monta a equipe
select pg_temp.login(:franq);
select is(jsonb_array_length(city_team(:orizona) -> 'members'), 2, 'o franqueado vê a equipe: ele e o operador');
select id as role_op from user_roles where profile_id = :operador and role = 'cidade_operador' \gset
select city_set_operator_screens(:'role_op', array['mapa', 'pessoas']);
select is((select permissions from user_roles where id = :'role_op'), array['central', 'mapa', 'pessoas'], 'as telas escolhidas ficam gravadas, com a Central sempre junto');
select throws_ok(format($$select city_set_operator_screens(%L, array['cofre'])$$, :'role_op'), 'Tela desconhecida na lista', 'tela que não existe não entra');
select is(city_add_operator(:orizona, '62 90000-0011', null, array['caixa']), 'ligado', 'quem já tem conta entra na hora');
select is((select permissions from user_roles where profile_id = :novo and role = 'cidade_operador' and city_id = :orizona), array['caixa', 'central'], 'com as telas escolhidas');
select is(city_add_operator(:orizona, '(62) 98888-7777', 'Subgerente Nova', array['relatorios', 'clientes']), 'convite', 'quem ainda não tem conta fica como convite');
select is(city_team(:orizona) #>> '{invites,0,name}', 'Subgerente Nova', 'o convite aparece na equipe');
select is(city_team(:orizona) #>> '{invites,0,phone_end}', '7777', 'só com o fim do telefone');
select throws_ok(format($$select city_add_operator(%L, '62 90000-0002')$$, :orizona), 'Essa pessoa já é franqueada desta cidade e abre todas as telas', 'franqueado não vira operador da própria cidade');
select throws_ok(format($$select city_add_operator(%L, '62 90000-0012')$$, :bulhoes), null, null, 'franqueado não monta equipe de outra cidade');

-- ---------------------------------------------------------------- Subgerente só abre o que foi liberado, também no banco
select pg_temp.login(:operador);
select throws_ok(format($$select city_cash_day(%L)$$, :orizona), 'Esta tela não está liberada para você. Fale com o franqueado.', 'sem a tela Caixa, o Caixa não abre');
select throws_ok(format($$select city_payouts(%L)$$, :orizona), 'Esta tela não está liberada para você. Fale com o franqueado.', 'nem os Repasses');
select throws_ok(format($$select city_reports(%L, current_date - 7, current_date)$$, :orizona), null, null, 'nem os Relatórios');
select throws_ok(format($$select city_customers(%L)$$, :orizona), null, null, 'nem os Clientes');
select throws_ok(format($$select city_marketing(%L)$$, :orizona), 'Esta tela não está liberada para você. Fale com o franqueado.', 'nem os Cupons');
select lives_ok(format($$select city_map(%L)$$, :orizona), 'o Mapa, que foi liberado, abre');
select lives_ok(format($$select city_people(%L)$$, :orizona), 'Lojas e entregadores também');
select lives_ok(format($$select city_dashboard(%L)$$, :orizona), 'e a Central continua funcionando');
update user_roles set permissions = '{}' where id = :'role_op';
select is((select permissions from user_roles where id = :'role_op'), array['central', 'mapa', 'pessoas'], 'o subgerente não muda as próprias telas');
select pg_temp.login(:novo);
select lives_ok(format($$select city_cash_day(%L)$$, :orizona), 'o outro subgerente, com a tela Caixa, abre o Caixa');
select throws_ok(format($$select city_map(%L)$$, :orizona), null, null, 'e não abre o Mapa');

-- ---------------------------------------------------------------- Convite vira acesso com as telas certas
select pg_temp.logout();
insert into auth.users (id, phone, instance_id, aud, role) values ('a0000000-0000-0000-0000-000000000056', '5562988887777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
insert into profiles (id, phone) values ('a0000000-0000-0000-0000-000000000056', '5562988887777') on conflict (id) do update set phone = excluded.phone;
select is((select permissions from user_roles where profile_id = 'a0000000-0000-0000-0000-000000000056' and role = 'cidade_operador'),
  array['central', 'clientes', 'relatorios'], 'a pessoa convidada entra no app e já ganha o acesso com as telas do convite');

select pg_temp.login(:franq);
select city_remove_operator(:'role_op');
select is((select count(*)::int from user_roles where id = :'role_op'), 0, 'o franqueado tira a pessoa da equipe');
select pg_temp.login(:operador);
select throws_ok(format($$select city_dashboard(%L)$$, :orizona), 'Sem acesso a esta cidade', 'quem saiu da equipe não abre mais nada');

-- ---------------------------------------------------------------- Usuários da rede
select pg_temp.login(:franq);
select throws_ok($$select network_team()$$, 'Só a rede vê os usuários da rede', 'franqueado não vê os usuários da rede');
select throws_ok($$select network_add_admin('62 90000-0002')$$, 'Só a rede coloca usuários da rede', 'nem se coloca na rede');
select pg_temp.login(:rede);
select is(jsonb_array_length(network_team() -> 'admins'), 1, 'a rede vê os usuários dela');
select throws_ok($$select network_add_admin('62 97777-0000')$$, 'Ninguém entrou no app com esse telefone ainda. Peça para a pessoa entrar uma vez e tente de novo.', 'só entra na rede quem já tem conta');
select lives_ok($$select network_add_admin('62 90000-0012')$$, 'a rede coloca outro usuário pelo telefone');
select id as role_meu from user_roles where profile_id = :rede and role = 'rede_admin' \gset
select id as role_outro from user_roles where profile_id = 'a0000000-0000-0000-0000-000000000012' and role = 'rede_admin' \gset
select throws_ok(format($$select network_remove_admin(%L)$$, :'role_meu'), 'Você não pode tirar o seu próprio acesso. Peça a outro usuário da rede.', 'ninguém tira o próprio acesso');
select network_remove_admin(:'role_outro');
select is((select count(*)::int from user_roles where role = 'rede_admin'), 1, 'a rede tira um usuário');
select ok((select count(*) from audit_log where table_name = 'user_roles' and actor_id = :rede) >= 2, 'entrada e saída de usuário ficam no registro');

-- ---------------------------------------------------------------- Padrão de cupom da rede
select network_save_coupon_defaults(5000, 30, 2000, 100);
select pg_temp.login(:franq);
select is(coupon_defaults(), '{"store_share_bp": 5000, "valid_days": 30, "min_order_cents": 2000, "usage_limit": 100}'::jsonb, 'a cidade lê o padrão de cupom da rede');
select throws_ok($$select network_save_coupon_defaults(0, null, 0, null)$$, 'Só a rede muda as configurações da rede', 'e não muda o padrão');
select pg_temp.logout();

select * from finish();
rollback;

-- Segurança das contas: bloqueio depois de 3 erros, dois fatores da equipe, troca de telefone,
-- dados pessoais mascarados com registro de quem viu, e registro de mudança de cupom.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(100);

-- login(conta, nível, minutos desde o código de login). nível 'aal2' = passou pelo segundo fator.
create or replace function pg_temp.login(uid uuid, aal text default 'aal1', otp_minutes int default 600) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal,
    'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint - otp_minutes * 60)))::text, true);
end $$;
create or replace function pg_temp.anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
end $$;
create or replace function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create or replace function pg_temp.factor(uid uuid) returns void language sql as $$
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at) values (gen_random_uuid(), uid, 'teste', 'totp', 'verified', 'x', now(), now());
$$;

\set rede '''a0000000-0000-0000-0000-000000000001'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set dono '''a0000000-0000-0000-0000-000000000004'''
\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set dono_leo '''a0000000-0000-0000-0000-000000000005'''
\set gabriel '''a0000000-0000-0000-0000-000000000008'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

-- ============================================================ 1. código de login: 3 erros, 15 minutos
update auth.users set updated_at = now() - interval '1 hour', created_at = now() - interval '1 day';
select pg_temp.anon();
select is((login_failed('62 90000-0006') ->> 'attempts_left')::int, 3, 'sem código pedido, ninguém consegue trancar o telefone de outra pessoa');
select pg_temp.logout();
update auth.users set confirmation_sent_at = now() where id in (:cli, :cli_leo);
update auth.users set confirmation_token = 'codigo-valendo' where id = :cli;
select pg_temp.anon();
select is(login_status('(62) 90000-0006'), '{"locked": false, "seconds_left": 0, "attempts_left": 3}'::jsonb, 'sem erros: 3 tentativas');
select is((login_failed('+55 62 90000-0006') ->> 'attempts_left')::int, 2, '1º código errado: restam 2');
select is((login_failed('62900000006') ->> 'attempts_left')::int, 1, '2º código errado: restam 1 (mesmo número escrito de outro jeito)');
select pg_temp.logout();
select is((select confirmation_token from auth.users where id = :cli)::text, 'codigo-valendo', 'antes do bloqueio o código continua valendo');
select pg_temp.anon();
select ok((login_failed('5562900000006') ->> 'locked')::boolean, '3º código errado: bloqueado');
select ok((login_status('5562900000006') ->> 'seconds_left')::int between 890 and 900, 'bloqueio dura 15 minutos');
select is((login_failed('5562900000006') ->> 'attempts_left')::int, 0, 'tentar de novo durante o bloqueio não muda nada');
select is(login_status('5562900000007') ->> 'locked', 'false', 'outro telefone não é afetado');
select is(login_status('abc') ->> 'locked', 'false', 'telefone inválido não quebra a tela');
select throws_ok($$ select * from app.auth_attempts $$, '42501', null, 'visitante não lê a tabela de tentativas');
select pg_temp.logout();
select is((select confirmation_token from auth.users where id = :cli)::text, '', 'no bloqueio, o código que estava valendo é apagado');
select ok((select locked_until - now() <= interval '15 minutes' from app.auth_attempts where kind = 'otp' and subject = '62900000006'), 'tentativas extras não esticam o bloqueio');

-- o bloqueio vence e a contagem recomeça
update app.auth_attempts set locked_until = now() - interval '1 second' where kind = 'otp' and subject = '62900000006';
update auth.users set confirmation_token = 'codigo-novo', confirmation_sent_at = now() where id = :cli;
select pg_temp.anon();
select is((login_status('5562900000006') ->> 'attempts_left')::int, 3, 'depois dos 15 minutos volta a ter 3 tentativas');
select is((login_failed('5562900000006') ->> 'attempts_left')::int, 2, 'e um erro novo conta do começo');
select pg_temp.login(:cli);
select lives_ok($$ select login_ok() $$, 'entrou com o código certo');
select is((login_status('5562900000006') ->> 'attempts_left')::int, 3, 'entrar zera a contagem');
select pg_temp.logout();

-- ============================================================ 2. segundo fator: 3 erros, 15 minutos
select is(hook_mfa_verification_attempt(jsonb_build_object('user_id', :franq, 'valid', false)) ->> 'decision', 'continue', '1º erro no segundo fator');
select is(hook_mfa_verification_attempt(jsonb_build_object('user_id', :franq, 'valid', false)) ->> 'decision', 'continue', '2º erro no segundo fator');
select is(hook_mfa_verification_attempt(jsonb_build_object('user_id', :franq, 'valid', false)) ->> 'decision', 'reject', '3º erro: bloqueado');
select is(hook_mfa_verification_attempt(jsonb_build_object('user_id', :franq, 'valid', true)) ->> 'decision', 'reject', 'bloqueado: nem o código certo passa');
select is(hook_mfa_verification_attempt(jsonb_build_object('user_id', :rede, 'valid', true)) ->> 'decision', 'continue', 'outra conta não é afetada');
update app.auth_attempts set locked_until = now() - interval '1 second' where kind = 'mfa';
select is(hook_mfa_verification_attempt(jsonb_build_object('user_id', :franq, 'valid', true)) ->> 'decision', 'continue', 'depois dos 15 minutos o código certo passa');
select is((select count(*) from app.auth_attempts where kind = 'mfa')::int, 0, 'e a contagem é zerada');
select pg_temp.login(:franq);
select throws_ok($$ select hook_mfa_verification_attempt('{}') $$, '42501', null, 'só o serviço de login chama o gancho');
select pg_temp.logout();

-- ============================================================ 3. dois fatores para cidade e rede
select pg_temp.login(:franq);
select lives_ok(format($$ select city_alerts(%L) $$, :orizona), 'sem exigência e sem fator cadastrado, o painel abre como antes');
select is(my_security() - 'lock', '{"team": true, "required": false, "has_factor": false, "verified": false}'::jsonb, 'a tela sabe que ainda não precisa pedir');
select pg_temp.logout();

select pg_temp.factor(:franq);
select pg_temp.login(:franq);
select throws_ok(format($$ select city_alerts(%L) $$, :orizona), 'Sem acesso a esta cidade', 'quem cadastrou o segundo fator só entra depois de confirmar');
select is((select count(*) from orders)::int, 0, 'sem o segundo fator, a conta da cidade não lê nenhum pedido');
select is((select count(*) from stores where status <> 'ativa')::int, 0, 'nem as lojas que só a equipe vê');
select ok((my_security() ->> 'has_factor')::boolean and not (my_security() ->> 'verified')::boolean, 'a tela sabe que falta confirmar');
select pg_temp.login(:franq, 'aal2');
select lives_ok(format($$ select city_alerts(%L) $$, :orizona), 'com o segundo fator confirmado, o painel abre');
select ok((select count(*) from orders) > 0, 'e os pedidos da cidade aparecem');

-- a rede liga a exigência para todos
select pg_temp.login(:franq, 'aal2');
select throws_ok($$ select network_set_two_factor(true) $$, 'Só a conta da rede muda esta regra', 'franqueado não muda a regra da rede');
select pg_temp.login(:rede);
select throws_ok($$ select network_set_two_factor(true) $$, 'Cadastre e confirme o segundo fator na sua conta antes de exigir de todos',
  'a rede só exige de todos depois de confirmar o próprio fator');
select pg_temp.logout();
select pg_temp.factor(:rede);
select pg_temp.login(:rede, 'aal2');
select lives_ok($$ select network_set_two_factor(true) $$, 'a rede liga a exigência');
select is((select count(*) from audit_log where action = 'dois_fatores')::int, 1, 'ligar a exigência fica registrado');
select is((select count(*) from jsonb_array_elements(network_two_factor() -> 'people') p where (p ->> 'has_factor')::boolean)::int, 2,
  'a rede vê quem já tem o segundo fator');

select pg_temp.login(:operador);
select throws_ok(format($$ select city_alerts(%L) $$, :orizona), 'Sem acesso a esta cidade', 'com a exigência ligada, operador sem segundo fator não entra');
select ok((my_security() ->> 'required')::boolean, 'e a tela manda cadastrar');
select pg_temp.login(:rede);
select throws_ok($$ select network_details() $$, 'Só a conta da rede acessa o painel da rede', 'conta da rede sem confirmar o fator não abre o painel');
select pg_temp.login(:dono);
select ok((select count(*) from orders where store_id = :burger) > 0, 'a loja não precisa de segundo fator');
select pg_temp.login(:cli);
select is((select count(*) from profiles)::int, 1, 'o cliente segue vendo só o próprio perfil');

-- perdeu o celular do segundo fator
select pg_temp.logout();
insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), :franq, now(), now());
select pg_temp.login(:franq, 'aal2');
select throws_ok(format($$ select network_reset_two_factor(%L, 'perdeu o celular') $$, :operador), 'Só a conta da rede zera o segundo fator', 'franqueado não zera o fator de ninguém');
select pg_temp.login(:rede, 'aal2');
select throws_ok(format($$ select network_reset_two_factor(%L, '') $$, :franq), 'Escreva o motivo', 'zerar pede o motivo');
select lives_ok(format($$ select network_reset_two_factor(%L, 'perdeu o celular') $$, :franq), 'a rede zera o fator do franqueado');
select throws_ok(format($$ select network_reset_two_factor(%L, 'teste teste') $$, :rede), 'Para a sua conta, use Remover na tela de segurança', 'ninguém zera o próprio fator por aqui');
select lives_ok($$ select network_set_two_factor(false) $$, 'a rede desliga a exigência');
select pg_temp.logout();
select is((select count(*) from auth.mfa_factors where user_id = :franq)::int, 0, 'o fator foi apagado');
select is((select count(*) from auth.sessions where user_id = :franq)::int, 0, 'e a pessoa precisa entrar de novo');
select is((select after ->> 'reason' from audit_log where action = 'zerar_dois_fatores'), 'perdeu o celular', 'zerar fica registrado com o motivo');
delete from auth.mfa_factors;

-- ============================================================ 4. trocar de telefone
select pg_temp.login(:cli);
select throws_ok($$ select phone_change_start('62 98888-0001') $$, 'Confirme primeiro o código enviado ao seu número atual',
  'login antigo não basta: precisa do código no número atual agora');
select pg_temp.login(:cli, 'aal1', 2);
select throws_ok($$ select phone_change_start('62 90000-0007') $$, 'Este número já tem uma conta. Fale com a central.', 'não troca para o número de outra conta');
select throws_ok($$ select phone_change_start('62 90000-0006') $$, 'Este já é o seu número', 'não troca para o mesmo número');
select throws_ok($$ select phone_change_start('123') $$, 'Telefone inválido. Use DDD + número.', 'número novo precisa ser válido');
select pg_temp.logout();
-- quem tenta trocar direto no login, sem o passo do código, é barrado
select throws_ok(format($$ update auth.users set phone = '5562988880001' where id = %L $$, :cli),
  'Para trocar o telefone, confirme primeiro o código enviado ao número atual', 'sem o passo do código, o telefone do login não muda');
select pg_temp.login(:cli, 'aal1', 2);
select is(phone_change_start('(62) 98888-0001') ->> 'phone', '5562988880001', 'com o código do número atual, o pedido de troca é aceito');
select pg_temp.logout();
select throws_ok(format($$ update auth.users set phone = '5562988880002' where id = %L $$, :cli),
  'Para trocar o telefone, confirme primeiro o código enviado ao número atual', 'o pedido vale só para o número informado');
select lives_ok(format($$ update auth.users set phone = '5562988880001' where id = %L $$, :cli), 'o login troca para o número pedido');
select is((select phone from profiles where id = :cli), '5562988880001', 'o perfil acompanha o número novo');
select ok((select done_at is not null from phone_changes where profile_id = :cli), 'o pedido de troca fica concluído');
select is((select before || after from audit_log where action = 'trocar_telefone' and record_id = :cli::text),
  '{"phone": "(62) 9••••-0001", "method": "codigo", "reason": null}'::jsonb, 'a troca fica registrada, com o número mascarado');
select throws_ok(format($$ update auth.users set phone = '5562988880003' where id = %L $$, :cli),
  'Para trocar o telefone, confirme primeiro o código enviado ao número atual', 'o mesmo pedido não serve para uma segunda troca');

-- pela central
select pg_temp.logout();
insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), :gabriel, now(), now());
-- o dono de uma loja de Leopoldo já pediu em Orizona
select pg_temp.login(:franq);
select launch_order(:burger, '62 90000-0005', 'Dono Leopoldo', 'retirada', subtotal_cents => 5000, confirmed => true);
select pg_temp.login(:operador);
select throws_ok(format($$ select staff_change_phone(%L, '62 97777-0001', 'perdeu o chip') $$, :gabriel), 'Só o franqueado da cidade pode fazer isso', 'operador não troca telefone de ninguém');
select pg_temp.login(:franq_leo);
select throws_ok(format($$ select staff_change_phone(%L, '62 97777-0001', 'perdeu o chip') $$, :gabriel), 'Só o franqueado da cidade pode fazer isso', 'franqueado de outra cidade também não');
select pg_temp.login(:franq);
select throws_ok(format($$ select staff_change_phone(%L, '62 97777-0001', '') $$, :gabriel), 'Escreva o motivo da troca', 'a central precisa escrever o motivo');
select throws_ok(format($$ select staff_change_phone(%L, '62 97777-0001', 'perdeu o chip') $$, :operador), 'Só a rede troca o telefone de contas da cidade e da rede',
  'franqueado não troca o telefone de conta da cidade');
select throws_ok(format($$ select staff_change_phone(%L, '62 90000-0007', 'perdeu o chip') $$, :gabriel), 'Este número já tem outra conta', 'a central não usa número de outra conta');
select throws_ok(format($$ select staff_change_phone(%L, '62 97777-0002', 'perdeu o chip') $$, :dono_leo), 'Esta conta também trabalha em outra cidade. Só a rede troca o telefone.',
  'dono de loja de outra cidade que pediu aqui não tem a conta trocada pelo franqueado daqui');
select lives_ok(format($$ select staff_change_phone(%L, '62 97777-0001', 'perdeu o chip') $$, :gabriel), 'o franqueado troca o telefone do entregador da cidade');
select pg_temp.logout();
select is((select phone from auth.users where id = :gabriel)::text || '/' || (select phone from profiles where id = :gabriel), '5562977770001/5562977770001', 'login e perfil ficam com o número novo');
select is((select count(*) from auth.sessions where user_id = :gabriel)::int, 0, 'a pessoa cai e entra de novo com o número novo');
select is((select actor_id::text || ' ' || (after ->> 'method') || ' ' || (after ->> 'reason') from audit_log where action = 'trocar_telefone' and record_id = :gabriel::text),
  :franq::text || ' central perdeu o chip', 'fica registrado quem trocou e por quê');

-- ============================================================ 5. dados mascarados e registro de quem viu
select is(app.mask_phone('5562999991234') || ' ' || app.mask_phone('6233331234') || ' ' || coalesce(app.mask_phone(null), 'nulo'),
  '(62) 9••••-1234 (62) ••••-1234 nulo', 'telefone mascarado');
select is(app.mask_cpf('123.456.789-09') || ' ' || app.mask_email('maria.silva@exemplo.com.br'), '•••.456.•••-09 m•••@exemplo.com.br', 'CPF e e-mail mascarados');

select pg_temp.login(:franq_leo);
select launch_order('5b000000-0000-0000-0000-000000000001'::uuid, '62 90000-0007', 'Cliente Leopoldo', 'retirada', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as pedido_leo \gset

select pg_temp.login(:franq);
select launch_order(:burger, '62 98888-0001', 'Cliente Orizona', 'retirada', subtotal_cents => 5000, confirmed => true) ->> 'order_id' as pedido \gset

select pg_temp.login(:operador);
select is((select count(*) from profiles where id <> :operador)::int, 0, 'a equipe não lê mais os perfis direto da tabela');
select ok(not exists (select 1 from jsonb_array_elements(city_customers(:orizona, null, 'todos', 0) -> 'rows') r where r ->> 'phone' !~ '•'),
  'lista de clientes: todo telefone vem mascarado');
select throws_ok(format($$ select order_full(%L) $$, :'pedido_leo'), 'Pedido não encontrado', 'pedido de outra cidade continua fora do alcance');
select is(order_full(:'pedido') #>> '{customer,phone}', '(62) 9••••-0001', 'pedido na central: telefone do cliente mascarado');
select is((order_full(:'pedido') #>> '{customer,id}')::uuid, :cli, 'e vem o id da pessoa para o botão Ver número');
select is(order_full(:'pedido') #>> '{store,phone}', '(62) 9••••-0004', 'telefone do dono da loja mascarado');
select is((select r ->> 'customer_phone' from jsonb_array_elements(city_orders_search(:orizona, current_date - 1, current_date + 1) -> 'rows') r where r ->> 'id' = :'pedido'),
  '(62) 9••••-0001', 'busca de pedidos: telefone mascarado');
select is(reveal_contact(:cli, 'phone', :'pedido'), '5562988880001', 'Ver número pelo pedido devolve o telefone inteiro');
select is(reveal_contact(:dono), '5562900000004', 'Ver número devolve o telefone inteiro para a equipe da cidade');
select throws_ok(format($$ select reveal_contact(%L) $$, :cli_leo), 'Sem acesso a este contato', 'equipe de Orizona não vê contato de quem é só de Leopoldo');
select throws_ok(format($$ select reveal_contact(%L, 'phone', %L) $$, :cli_leo, :'pedido_leo'), 'Sem acesso a este contato', 'nem pelo pedido de outra cidade');
select throws_ok(format($$ select reveal_contact(%L, 'senha') $$, :dono), 'Dado desconhecido', 'só telefone, CPF e e-mail');
select is((select count(*) from personal_data_access)::int, 0, 'operador não lê o registro de consultas');
select throws_ok(format($$ select city_security_log(%L) $$, :orizona), 'Só o franqueado da cidade pode fazer isso', 'nem abre a tela de Segurança');
select pg_temp.login(:dono);
select throws_ok(format($$ select reveal_contact(%L) $$, :cli), 'Sem acesso a este contato', 'loja não vê telefone de cliente');
select pg_temp.login(:franq);
select is(city_security_log(:orizona) #>> '{views,0,actor}', 'Operador Orizona (teste)', 'o franqueado vê quem consultou');
select is(city_security_log(:orizona) #>> '{views,0,person}', 'Dono Burger Orizona (teste)', 'e de quem era o contato');
select is((select count(*) from personal_data_access)::int, 2, 'só as consultas que deram certo ficam no registro');
select pg_temp.logout();
insert into personal_data_access (actor_id, subject_id, field, city_id) select :operador, :dono, 'phone', :orizona from generate_series(1, 118);
select pg_temp.login(:operador);
select throws_ok(format($$ select reveal_contact(%L) $$, :dono), 'Muitas consultas na última hora. Fale com o franqueado.', 'limite de 120 consultas por hora');

-- ============================================================ 6. registro de mudança de cupom
select pg_temp.login(:franq);
insert into coupons (city_id, code, type, value) values (:orizona, 'NATAL10', 'percentual', 10);
update coupons set value = 25, usage_limit = 50 where code = 'NATAL10';
select is(city_security_log(:orizona) #> '{coupons,0,changes}', '{"value": {"from": 10, "to": 25}, "usage_limit": {"from": null, "to": 50}}'::jsonb,
  'mudança de cupom mostra o que era e o que ficou');
select is(city_security_log(:orizona) #>> '{coupons,0,actor}', 'Franqueado Orizona (teste)', 'e quem mudou');
select is(city_security_log(:orizona) #>> '{coupons,1,action}', 'insert', 'a criação do cupom também fica registrada');
delete from coupons where code = 'NATAL10';
select is(city_security_log(:orizona) #>> '{coupons,0,snapshot,code}', 'NATAL10', 'e a exclusão guarda como o cupom era');
select is(jsonb_array_length(city_security_log(:orizona) -> 'phones'), 2, 'a tela de Segurança lista as trocas de telefone da cidade');
select pg_temp.login(:franq_leo);
select is((select count(*) from jsonb_array_elements(city_security_log(:leopoldo) -> 'coupons') c where c ->> 'code' = 'NATAL10')::int
  + jsonb_array_length(city_security_log(:leopoldo) -> 'views') + jsonb_array_length(city_security_log(:leopoldo) -> 'phones'), 0,
  'nada de Orizona aparece para Leopoldo');

select * from finish();
rollback;

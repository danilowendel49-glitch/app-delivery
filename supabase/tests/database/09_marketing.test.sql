-- Marketing: indique e ganhe, cashback (sem tirar da loja), cupons da cidade, banners e campanhas por gatilho.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(50);

-- O código de entrega só o cliente enxerga; o teste lê como dono do banco
create or replace function pg_temp.code(o uuid) returns text language sql security definer as $$
  select delivery_code::text from public.orders where id = o;
$$;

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
create or replace function pg_temp.balance(p uuid) returns int language sql as $$
  select coalesce(sum(amount_cents), 0)::int from public.wallet_entries
  where owner_type = 'cliente' and owner_id = p and city_id = 'c0000000-0000-0000-0000-00000000000a';
$$;

\set cli '''a0000000-0000-0000-0000-000000000006'''
\set cli_leo '''a0000000-0000-0000-0000-000000000007'''
\set loja '''a0000000-0000-0000-0000-000000000004'''
\set franq '''a0000000-0000-0000-0000-000000000002'''
\set franq_leo '''a0000000-0000-0000-0000-000000000003'''
\set operador '''a0000000-0000-0000-0000-000000000010'''
\set reuber '''a0000000-0000-0000-0000-000000000011'''
\set burger '''5a000000-0000-0000-0000-000000000001'''
\set orizona '''c0000000-0000-0000-0000-00000000000a'''
-- Sem horário de silêncio e sem limite por semana (regras das notificações, testadas no 68): o teste roda a qualquer hora
update cities set rules = coalesce(rules, '{}') || '{"quiet_start": 0, "quiet_end": 0, "message_week_cap": 0}' where id = :orizona;
\set leopoldo '''c0000000-0000-0000-0000-00000000000b'''

delete from store_hours where store_id = :burger;
insert into store_hours (store_id, weekday, opens_at, closes_at) select :burger, d, '00:00', '00:00' from generate_series(0, 6) d;
insert into addresses (id, profile_id, city_id, neighborhood_id, street, number)
select 'ad000000-0000-0000-0000-000000000001', :cli, :orizona, n.id, 'Rua 5', '30'
from neighborhoods n where n.city_id = :orizona and n.name = 'Campo Formoso';
update profiles set full_name = 'Karoline Souza', cpf = '12345678909' where id = :cli;
update profiles set full_name = 'Leandro Prado' where id = :cli_leo;
update partner_goals set active = false;
select format('[{"product_id": "%s", "quantity": 2}]', id) as itens from products where store_id = :burger and name = 'Item simples' \gset

-- ---------------------------------------------------------------------------
-- Indique e ganhe
-- ---------------------------------------------------------------------------
select is((select count(*) from profiles where referral_code is null), 0::bigint, 'todo mundo tem um código para indicar');
select referral_code as code_leo from profiles where id = :cli_leo \gset
select referral_code as code_cli from profiles where id = :cli \gset

select pg_temp.login(:cli);
select throws_ok(format($$update profiles set referred_by = '%s' where id = '%s'$$, :cli_leo, :cli),
  'Este dado não pode ser alterado por aqui', 'ninguém se marca como indicado por conta própria');
select throws_ok(format($$select apply_referral('%s')$$, :'code_cli'), 'Este é o seu próprio código', 'não vale o próprio código');
select throws_ok($$select apply_referral('NAOEXISTE1')$$, 'Código não encontrado', 'código errado');
select is((apply_referral(lower(:'code_leo')) ->> 'bonus_cents')::int, 1000, 'código do amigo promete R$ 10,00 de boas-vindas');
select throws_ok(format($$select apply_referral('%s')$$, :'code_leo'), 'Você já usou um código de indicação', 'só uma vez');
select is((my_wallet() ->> 'balance_cents')::int, 0, 'o bônus de boas-vindas só entra depois do primeiro pedido entregue');
select pg_temp.logout();
-- Saldo de R$ 10,00 que o cliente já tinha (para os testes do uso do saldo, abaixo)
select app.customer_credit(:cli, (select city_id from stores where id = :burger), 'cashback', 1000, null, 'teste:saldo');

-- ---------------------------------------------------------------------------
-- Cashback: a cidade liga 5% na loja
-- ---------------------------------------------------------------------------
select pg_temp.login(:operador);
select throws_ok(format($$select city_set_store_cashback('%s', 500)$$, :burger), 'Só o franqueado da cidade pode fazer isso', 'operador não mexe no cashback');
select pg_temp.login(:franq_leo);
select throws_ok(format($$select city_set_store_cashback('%s', 500)$$, :burger), 'Só o franqueado da cidade pode fazer isso', 'franqueado de outra cidade também não');
select pg_temp.login(:franq);
select throws_ok(format($$select city_set_store_cashback('%s', 5000)$$, :burger), 'O cashback pode ser de 0% a 20%', 'cashback tem limite');
select city_set_store_cashback(:burger, 500);
select pg_temp.logout();

-- 2 x R$ 12,00 = R$ 24,00 + entrega R$ 7,00 = R$ 31,00. Loja fica com R$ 24,00 - 8% = R$ 22,08.
-- O saldo só cobre a parte da cidade: até R$ 8,92.
select pg_temp.login(:cli);
select quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', null, true) as q \gset
select is((:'q'::jsonb ->> 'cashback_usable_cents')::int, 892, 'o saldo cobre só a parte da cidade (a loja recebe inteiro)');
select is((:'q'::jsonb ->> 'total_cents')::int, 2208, 'total já com o saldo descontado');
select is((:'q'::jsonb ->> 'cashback_earn_cents')::int, 120, 'e mostra os 5% que volta (R$ 1,20)');
select is((quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens') ->> 'total_cents')::int, 3100,
  'sem marcar "usar saldo", nada muda');
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'pix_online', null, null, null, null, null, null, true)
  ->> 'order_id' as pa \gset
select pg_temp.logout();
select is((select cashback_used_cents from orders where id = :'pa'), 892, 'pedido guarda o saldo usado');
select is(pg_temp.balance(:cli), 108, 'saldo sai da carteira na hora');
select is((select amount_cents from payments where order_id = :'pa'), 2208, 'a cobrança é só do que falta');
select is((select (split ->> 'store_cents')::int from payments where order_id = :'pa'), 2208, 'a parte da loja no split continua inteira');

update payments set gateway_id = 'pay_mkt' where order_id = :'pa';
set local role service_role;
select payment_event('pay_mkt', 'PAYMENT_RECEIVED', 2208);
reset role;
select pg_temp.login(:loja);
select store_accept_order(:'pa');
select pg_temp.login(:franq);
select city_assign_partner(:'pa', :reuber);
select pg_temp.login(:reuber);
select partner_pickup_order(:'pa');
select complete_order(:'pa', pg_temp.code(:'pa'));
select pg_temp.logout();
select is(pg_temp.balance(:cli), 1228, 'entregue: volta o cashback de R$ 1,20 e entra o bônus de boas-vindas de R$ 10,00');
select is((select amount_cents from wallet_entries where owner_id = :cli and kind = 'indicacao_boas_vindas'), 1000,
  'quem foi indicado ganha R$ 10,00 depois do primeiro pedido entregue');
select is((select amount_cents from wallet_entries where owner_id = :cli_leo and kind = 'indicacao'), 1000,
  'quem indicou ganha R$ 10,00 no primeiro pedido entregue do amigo');

-- Segundo pedido usa o saldo e a loja cancela: o saldo volta
select pg_temp.login(:cli);
select throws_ok(format($$select apply_referral('%s')$$, :'code_leo'), 'Você já usou um código de indicação', 'depois de pedir, não usa mais código');
select place_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'dinheiro_entrega', null, null, null, null, null, null, true)
  ->> 'order_id' as pc \gset
select pg_temp.logout();
select is((select cashback_used_cents from orders where id = :'pc'), 892, 'usa o saldo até a parte da cidade');
select is(pg_temp.balance(:cli), 336, 'o resto fica na carteira');
select pg_temp.login(:loja);
select store_accept_order(:'pc');
select store_cancel_order(:'pc', 'Acabou o pão');
select pg_temp.logout();
select is(pg_temp.balance(:cli), 1228, 'cancelou: o saldo volta');
select is((select count(*) from wallet_entries where owner_id = :cli_leo and kind = 'indicacao'), 1::bigint, 'prêmio da indicação é uma vez só');

-- ---------------------------------------------------------------------------
-- Cupons da cidade
-- ---------------------------------------------------------------------------
select pg_temp.login(:operador);
select throws_ok(format($$select city_save_coupon('%s', '{"code": "SEXTA10", "type": "percentual", "value": 1000}')$$, :orizona),
  'Só o franqueado da cidade pode fazer isso', 'operador não cria cupom');
select pg_temp.login(:franq);
select throws_ok(format($$select city_save_coupon('%s', '{"code": "com espaço!", "type": "valor", "value": 500}')$$, :orizona),
  'O código precisa ter de 3 a 20 letras ou números, sem espaço', 'código inválido');
select throws_ok(format($$select city_save_coupon('%s', '{"code": "bemvindo", "type": "valor", "value": 500}')$$, :orizona),
  'Já existe um cupom com este código', 'código repetido');
select lives_ok(format($$select city_save_coupon('%s', '{"code": "sexta10", "title": "10%% na sexta", "type": "percentual", "value": 1000,
  "rules": {"max_discount_cents": 1500, "show_in_app": true}}')$$, :orizona), 'franqueado cria cupom de 10%');
select pg_temp.logout();
insert into coupons (city_id, code, type, value, profile_id) values (:orizona, 'SOPROLEANDRO', 'valor', 800, :cli_leo);
select pg_temp.login(:cli);
select ok(exists (select 1 from jsonb_array_elements(my_wallet() -> 'coupons') c where c ->> 'code' = 'SEXTA10'), 'cupom aparece em "meus cupons"');
select is((quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'SEXTA10') ->> 'discount_cents')::int, 240,
  'cupom de 10% calcula certo');
select is(quote_order(:burger, 'entrega', 'ad000000-0000-0000-0000-000000000001', :'itens', 'SOPROLEANDRO') ->> 'coupon_error',
  'Cupom não encontrado', 'cupom pessoal de outra pessoa não funciona');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Banners
-- ---------------------------------------------------------------------------
select pg_temp.login(:franq);
select throws_ok(format($$select city_save_banner('%s', '{}')$$, :orizona), 'Coloque um título ou uma imagem', 'banner vazio não');
select city_save_banner(:orizona, jsonb_build_object('title', 'Só nesta sexta', 'subtitle', 'Frete grátis acima de R$ 40', 'cta_label', 'Ver lojas'));
select pg_temp.login(:cli);
select is((select title from banners), 'Só nesta sexta', 'cliente de Orizona vê o banner');
select pg_temp.login(:cli_leo);
select is((select count(*) from banners), 0::bigint, 'Leopoldo não vê banner de Orizona');
select pg_temp.logout();

-- ---------------------------------------------------------------------------
-- Campanhas por gatilho
-- ---------------------------------------------------------------------------
select pg_temp.login(:franq);
select throws_ok(format($$select city_save_campaign('%s', '{"trigger": "carrinho", "channel": "push", "message": "oi"}')$$, :orizona),
  'Escreva a mensagem (pelo menos 10 letras)', 'mensagem curta demais');
select city_save_campaign(:orizona, jsonb_build_object('title', 'Carrinho abandonado', 'trigger', 'carrinho', 'channel', 'push',
  'message', '{nome}, sua sacola da {loja} está esperando! Use {cupom}.',
  'coupon_id', (select id from coupons where code = 'SEXTA10'))) as camp_cart \gset
select city_save_campaign(:orizona, jsonb_build_object('title', 'Chuva', 'trigger', 'chuva', 'channel', 'whatsapp',
  'message', 'Choveu, {nome}? Fica em casa que a gente leva.'));
select city_save_campaign(:orizona, jsonb_build_object('title', 'Aviso geral', 'trigger', 'manual', 'channel', 'push',
  'message', 'Novidade na cidade: lojas novas no app!')) as camp_manual \gset
select pg_temp.logout();

-- Karoline aceitou receber; o dono da loja não. Os dois deixaram a sacola há 30 min.
update profiles set marketing_consent = true where id = :cli;
update profiles set city_id = :orizona where id = :loja;
update orders set created_at = now() - interval '2 hours' where customer_id = :cli; -- pedidos de antes da sacola
insert into carts (profile_id, store_id, city_id, items, updated_at) values
  (:cli, :burger, :orizona, '[{"product_id": "x", "quantity": 1}]', now() - interval '30 minutes'),
  (:loja, :burger, :orizona, '[{"product_id": "x", "quantity": 1}]', now() - interval '30 minutes');
select app.run_campaigns();
select is((select count(*) from campaign_sends where campaign_id = :'camp_cart'), 1::bigint, 'carrinho abandonado: só quem aceitou receber');
select is((select message from campaign_sends where campaign_id = :'camp_cart'),
  'Karoline, sua sacola da Burger da Praça (teste) está esperando! Use SEXTA10.', 'mensagem com nome, loja e cupom');
select app.run_campaigns();
select is((select count(*) from campaign_sends where campaign_id = :'camp_cart'), 1::bigint, 'não manda de novo a mesma sacola');
update carts set updated_at = now() - interval '25 minutes' where profile_id = :cli; -- mexeu depois do lembrete
select app.run_campaigns();
select is((select count(*) from campaign_sends where campaign_id = :'camp_cart'), 2::bigint, 'mexeu na sacola de novo: vale outro lembrete');

select is((select count(*) from campaign_sends s join campaigns c on c.id = s.campaign_id where c.trigger = 'chuva'), 0::bigint, 'sem chuva, sem aviso');
update cities set rules = rules || jsonb_build_object('rain_bonus_cents', 200, 'rain_until', now() + interval '1 hour') where id = :orizona;
select app.run_campaigns();
select app.run_campaigns();
select is((select count(*) from campaign_sends s join campaigns c on c.id = s.campaign_id where c.trigger = 'chuva'), 1::bigint,
  'chuva ligada: um aviso por pessoa');

select pg_temp.login(:operador);
select throws_ok(format($$select city_send_campaign('%s')$$, :'camp_manual'), 'Só o franqueado da cidade pode fazer isso', 'operador não dispara');
select pg_temp.login(:franq);
select is(city_send_campaign(:'camp_manual'), 1, 'franqueado dispara a campanha manual para quem aceitou');
select throws_ok(format($$select city_send_campaign('%s')$$, :'camp_cart'), 'Esta campanha sai sozinha; só as manuais são enviadas na hora',
  'automáticas não são disparadas na mão');
select is((select (c ->> 'sent_30d')::int from jsonb_array_elements(city_marketing(:orizona) -> 'campaigns') c where c ->> 'title' = 'Carrinho abandonado'),
  2, 'painel mostra quantos receberam');
select pg_temp.login(:cli);
select throws_ok(format($$select city_marketing('%s')$$, :orizona), 'Sem acesso a esta cidade', 'cliente não vê o marketing da cidade');
select is((select count(*) from campaign_sends), 0::bigint, 'nem os envios');
select throws_ok($$select * from pending_sends()$$, '42501', null, 'contatos dos envios só para o servidor');
select pg_temp.logout();

select * from finish();
rollback;

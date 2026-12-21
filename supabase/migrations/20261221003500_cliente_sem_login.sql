-- App do cliente (briefing seções 2, 18, 22 e 23):
-- 1) Quem só está olhando não precisa de conta. O visitante escolhe a cidade e vê a vitrine dela.
--    O login aparece só no pagamento.
-- 2) Primeiro acesso: nome e aceite dos termos (texto provisório até o advogado entregar).
-- 3) Excluir a conta pelo Perfil: os pedidos ficam guardados pelo prazo legal, o resto é apagado.

-- 1) Cidade do visitante -------------------------------------------------------------
-- Logado: continua sendo a cidade guardada no perfil (o cabeçalho é ignorado).
-- Sem login: o app manda a cidade escolhida no cabeçalho "x-city". Só vale cidade ativa.
-- O visitante só lê a vitrine (lojas ativas, cardápio, bairros, banners, avaliações visíveis).
-- Nada que ele mande no cabeçalho abre dado de operação: pedidos, clientes e dinheiro
-- continuam exigindo login e papel.
create or replace function app.current_city()
returns uuid language sql stable security definer set search_path = '' as $$
  select case
    when (select auth.uid()) is not null then
      (select city_id from public.profiles where id = (select auth.uid()))
    else (
      select c.id from public.cities c
      where c.status = 'ativa'
        and c.id::text = (
          select h from (select nullif(current_setting('request.headers', true), '')::json ->> 'x-city' as h) x
          where h ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        )
    )
  end;
$$;

-- As regras de leitura da vitrine passam a valer também para o visitante (papel anon).
-- As condições são as mesmas de antes: para o visitante, app.can_manage_store e
-- app.is_city_staff são sempre falsos, então só sobra "ativo e da cidade escolhida".
alter policy cities_select on public.cities to anon, authenticated;
alter policy segments_select on public.segments to anon, authenticated;
alter policy banners_select on public.banners to anon, authenticated;
alter policy neighborhoods_select on public.neighborhoods to anon, authenticated;
alter policy stores_select on public.stores to anon, authenticated;
alter policy store_hours_select on public.store_hours to anon, authenticated;
alter policy menu_categories_select on public.menu_categories to anon, authenticated;
alter policy products_select on public.products to anon, authenticated;
alter policy option_groups_select on public.option_groups to anon, authenticated;
alter policy options_select on public.options to anon, authenticated;
alter policy product_components_select on public.product_components to anon, authenticated;
alter policy reviews_select on public.reviews to anon, authenticated;
-- Combos: a tabela nova do PR 37 não tinha leitura para o visitante
grant select on public.product_components to anon;

-- O visitante nunca escreve nada: tira os direitos de escrita que o Supabase dá por padrão.
-- (As regras de acesso já barravam, isto é a segunda tranca.)
do $$
declare t record;
begin
  for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('revoke insert, update, delete, truncate on public.%I from anon', t.relname);
  end loop;
end $$;

-- Avaliações da loja para a aba "Avaliações": nota, comentário, resposta e data.
-- Não mostra quem avaliou (nem nome, nem id).
create function public.store_reviews(store uuid, max_rows integer default 30)
returns table (id uuid, store_rating smallint, comment text, store_reply text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.store_rating, r.comment, r.store_reply, r.created_at
  from public.reviews r
  where r.store_id = store_reviews.store and not r.hidden and r.store_rating is not null
    and app.can_view_store(r.store_id)
  order by r.created_at desc
  limit least(greatest(coalesce(max_rows, 30), 1), 100);
$$;
revoke execute on function public.store_reviews(uuid, integer) from public;
grant execute on function public.store_reviews(uuid, integer) to anon, authenticated;

-- 2) Primeiro acesso: nome e termos -------------------------------------------------
alter table public.profiles
  add column terms_accepted_at timestamptz,
  add column terms_version text;

-- Versão do texto dos termos. Quando o advogado entregar o texto final, uma migração nova
-- troca esta versão e todo cliente aceita de novo no próximo acesso.
create function app.terms_version()
returns text language sql immutable set search_path = '' as $$ select 'provisorio-2026-12'::text $$;

create function public.my_signup_state()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'needs_name', coalesce(length(trim(p.full_name)), 0) < 2,
    'needs_terms', p.terms_version is distinct from app.terms_version(),
    'terms_version', app.terms_version(),
    'full_name', p.full_name)
  from public.profiles p where p.id = (select auth.uid());
$$;
revoke execute on function public.my_signup_state() from public, anon;
grant execute on function public.my_signup_state() to authenticated;

create function public.complete_signup(full_name text, accept_terms boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  nm text := regexp_replace(trim(coalesce(complete_signup.full_name, '')), '\s+', ' ', 'g');
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  if length(nm) < 2 then raise exception 'Informe seu nome'; end if;
  if length(nm) > 80 then raise exception 'Nome muito longo'; end if;
  if not coalesce(accept_terms, false) then raise exception 'Para continuar, aceite os termos de uso e a política de privacidade'; end if;
  update public.profiles
     set full_name = nm, terms_accepted_at = now(), terms_version = app.terms_version(), updated_at = now()
   where id = uid;
end $$;
revoke execute on function public.complete_signup(text, boolean) from public, anon;
grant execute on function public.complete_signup(text, boolean) to authenticated;

-- 3) Excluir a conta -------------------------------------------------------------------
-- Regra do briefing (seção 22): fica em Perfil, com confirmação. Os dados de pedidos são
-- mantidos pelo prazo legal, e o restante é apagado.
-- Como os pedidos apontam para o perfil, o perfil fica como "Conta excluída", sem nome,
-- telefone, CPF, e-mail, data de nascimento nem cidade. Endereços, favoritos, sacola,
-- e avisos no celular são apagados. O saldo de cashback não pode mais ser usado (o extrato fica, é dinheiro). O login é desligado e o telefone
-- fica livre para uma conta nova.
create function public.delete_my_account(confirm text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  p public.profiles;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  if upper(trim(coalesce(confirm, ''))) <> 'EXCLUIR' then raise exception 'Digite EXCLUIR para confirmar'; end if;
  if exists (select 1 from public.user_roles where profile_id = uid and role <> 'cliente') then
    raise exception 'Esta conta também é de loja, entregador ou equipe. Fale com a central para excluir.';
  end if;
  if exists (select 1 from public.orders where customer_id = uid
             and status not in ('entregue', 'cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')) then
    raise exception 'Você tem um pedido em andamento. Espere ele terminar para excluir a conta.';
  end if;
  select * into p from public.profiles where id = uid;

  delete from public.addresses where profile_id = uid;
  delete from public.favorite_stores where profile_id = uid;
  delete from public.carts where profile_id = uid;
  delete from public.push_tokens where profile_id = uid;

  perform app.as_server(); -- o telefone sai do perfil (só o servidor pode)
  update public.profiles set
    full_name = 'Conta excluída', phone = null, cpf = null, email = null, birth_date = null, city_id = null,
    marketing_consent = false, marketing_email_consent = false, marketing_email_consent_at = null,
    gateway_customer_id = null, referral_code = null, updated_at = now()
  where id = uid;

  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (p.city_id, uid, 'profiles', uid::text, 'excluir_conta', null, jsonb_build_object('at', now()));

  -- Desliga o login: apaga as sessões, tira telefone e e-mail e bloqueia a entrada.
  delete from auth.sessions where user_id = uid;
  delete from auth.identities where user_id = uid;
  update auth.users set phone = null, email = null, phone_confirmed_at = null, email_confirmed_at = null,
    banned_until = 'infinity', raw_user_meta_data = '{}'::jsonb, updated_at = now()
  where id = uid;
end $$;
revoke execute on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

-- Resposta de avaliação com IA: na tela de Avaliações da loja, o botão "Sugerir resposta com IA" escreve um
-- rascunho de resposta ao cliente. A IA NÃO responde sozinha: a loja lê, ajusta e envia.
-- O que vai para a IA é montado aqui no banco: nota, comentário, nome da loja e itens do pedido.
-- Não vai nome, telefone nem endereço do cliente. Liga por cidade (regra "ai_store_enabled") e tem limite por pessoa.

alter table public.ai_usage drop constraint ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('copiloto', 'avaliacao'));
create index ai_usage_profile on public.ai_usage (profile_id, kind, created_at desc);

-- A loja precisa saber se a cidade ligou (o botão só aparece ligado).
create function public.store_ai_enabled(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select coalesce(c.rules ->> 'ai_store_enabled', '0') = '1'
    from public.stores s join public.cities c on c.id = s.city_id
    where s.id = p_store and app.is_store_staff(s.id)), false);
$$;
revoke all on function public.store_ai_enabled(uuid) from public, anon;
grant execute on function public.store_ai_enabled(uuid) to authenticated;

create function public.review_ai_context(p_review uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.reviews;
  s public.stores;
  c public.cities;
  v_limit integer;
begin
  select * into r from public.reviews where id = p_review;
  if not found or r.store_rating is null or not app.is_store_staff(r.store_id) then
    raise exception 'Avaliação não encontrada' using errcode = '42501';
  end if;
  select * into s from public.stores where id = r.store_id;
  select * into c from public.cities where id = s.city_id;
  if coalesce(c.rules ->> 'ai_store_enabled', '0') <> '1' then
    return jsonb_build_object('error', 'A ajuda da inteligência artificial para lojas está desligada nesta cidade.', 'code', 'desligado');
  end if;
  v_limit := least(500, greatest(1, coalesce(
    case when c.rules ->> 'ai_store_daily_limit' ~ '^\d{1,3}$' then (c.rules ->> 'ai_store_daily_limit')::int end, 30)));
  if (select count(*) from public.ai_usage u where u.profile_id = (select auth.uid()) and u.kind = 'avaliacao' and u.created_at > now() - interval '24 hours') >= v_limit then
    return jsonb_build_object('error', 'Você já pediu muitas sugestões hoje. Responda esta avaliação à mão.', 'code', 'limite');
  end if;

  return jsonb_build_object(
    'city_id', s.city_id, 'city', c.name, 'store', s.name,
    'rating', r.store_rating, 'comment', left(r.comment, 600),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', left(i.product_snapshot ->> 'name', 80), 'quantity', i.quantity)), '[]'::jsonb)
              from public.order_items i where i.order_id = r.order_id));
end $$;
revoke all on function public.review_ai_context(uuid) from public, anon;
grant execute on function public.review_ai_context(uuid) to authenticated;

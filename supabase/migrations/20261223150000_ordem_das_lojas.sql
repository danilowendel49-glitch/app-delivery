-- Ordem das lojas no app do cliente (pedido do Danilo em 22/12, escolha por card: "Misturada com destaques").
--
-- 1. cities.rules.store_order_mode: 'misturada' (padrão, quando vazio), 'perto' ou 'manual'.
--    A conta da ordem fica no app (packages/shared/src/store-ranking.ts); o banco só guarda a escolha.
-- 2. stores.app_featured: loja fixada como destaque pela cidade (até 5 por cidade). Só a cidade altera.
-- 3. public.store_distances(lat, lng): distância de cada loja visível até o ponto do endereço do cliente.
-- 4. city_app_info devolve também o modo de ordem da cidade.

-- ---------------------------------------------------------------------------------------------- 2. destaques
alter table public.stores add column app_featured boolean not null default false;
comment on column public.stores.app_featured is
  'Loja fixada no alto da lista do app (modo misturado), na ordem de app_position. Só a cidade altera.';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

create or replace function app.stores_city_settings_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.app_position is distinct from old.app_position or new.kanban_hidden is distinct from old.kanban_hidden
       or new.app_featured is distinct from old.app_featured) then
    raise exception 'A ordem da loja no app e as colunas do kanban só a cidade altera';
  end if;
  return new;
end $$;
drop trigger stores_city_settings_guard on public.stores;
create trigger stores_city_settings_guard before update of app_position, kanban_hidden, app_featured on public.stores
  for each row execute function app.stores_city_settings_guard();

-- Loja nova (ou copiada) nunca nasce como destaque
create function app.stores_new_not_featured()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.app_featured := false;
  return new;
end $$;
create trigger stores_new_not_featured before insert on public.stores
  for each row execute function app.stores_new_not_featured();
revoke all on function app.stores_new_not_featured() from public, anon, authenticated;

-- Grava os destaques de uma vez: a lista na ordem em que devem aparecer (até 5).
-- Os destaques usam app_position para a ordem entre eles; as outras lojas mantêm a posição que tinham.
create function public.city_set_featured_stores(city uuid, store_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then
    raise exception 'Só a central da cidade escolhe os destaques';
  end if;
  store_ids := coalesce(store_ids, '{}');
  if cardinality(store_ids) > 5 then
    raise exception 'No máximo 5 lojas em destaque';
  end if;
  if exists (select 1 from unnest(store_ids) x where not exists (select 1 from public.stores s where s.id = x and s.city_id = city)) then
    raise exception 'Loja de outra cidade na lista';
  end if;
  update public.stores s set app_featured = false where s.city_id = city and s.app_featured and s.id <> all (store_ids);
  update public.stores s set app_featured = true, app_position = o.pos::int
  from unnest(store_ids) with ordinality as o(id, pos)
  where s.id = o.id;
  -- quem não é destaque vai para depois dos destaques, mantendo a ordem relativa
  update public.stores s set app_position = r.pos
  from (select s2.id, (cardinality(store_ids) + row_number() over (order by s2.app_position nulls last, s2.name))::int as pos
        from public.stores s2 where s2.city_id = city and s2.id <> all (store_ids)) r
  where s.id = r.id and s.app_position is distinct from r.pos;
end $$;
revoke all on function public.city_set_featured_stores(uuid, uuid[]) from public, anon;
grant execute on function public.city_set_featured_stores(uuid, uuid[]) to authenticated;

-- --------------------------------------------------------------------------------------------- 3. distâncias
-- Roda com a permissão de quem chama: só aparecem as lojas que o cliente já pode ver (a cidade dele).
create function public.store_distances(lat double precision, lng double precision)
returns table (store_id uuid, meters integer) language sql stable security invoker set search_path = '' as $$
  select s.id, round(extensions.st_distance(s.location,
           extensions.st_setsrid(extensions.st_makepoint(store_distances.lng, store_distances.lat), 4326)::extensions.geography))::int
  from public.stores s
  where s.location is not null and store_distances.lat between -90 and 90 and store_distances.lng between -180 and 180;
$$;
revoke all on function public.store_distances(double precision, double precision) from public;
grant execute on function public.store_distances(double precision, double precision) to anon, authenticated;

-- ------------------------------------------------------------------------------------------ 4. info do app
create or replace function public.city_app_info(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'holiday', (select jsonb_build_object('name', h.name, 'block', h.block) from public.holidays h
                where h.city_id = c.id and h.day = (now() at time zone c.time_zone)::date and h.block <> 'liberado'),
    'whatsapp_group_url', nullif(c.rules ->> 'whatsapp_group_url', ''),
    'store_order_mode', case when c.rules ->> 'store_order_mode' in ('misturada', 'perto', 'manual')
                             then c.rules ->> 'store_order_mode' else 'misturada' end)
  from public.cities c where c.id = city;
$$;

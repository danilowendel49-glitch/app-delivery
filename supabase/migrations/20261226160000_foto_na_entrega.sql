-- Foto como prova na entrega de comida (26/12, regra do Danilo por card).
-- A foto é obrigatória quando ninguém confirma a entrega com o código:
--   * o pedido não pede código de entrega; ou
--   * o cliente não atende e a central confirma a entrega sem o código.
-- Com o código, o próprio código é a prova e a foto é opcional.
-- Regra da cidade (cities.rules.delivery_photo): 0 desliga, 1 = como acima (padrão), 2 = em toda entrega.
-- Vale só para entrega feita por entregador do app (não para retirada nem para motoboy próprio da loja).

-- ---------------------------------------------------------------------------
-- 1. Onde a foto fica no pedido
-- ---------------------------------------------------------------------------
alter table public.orders add column dropoff_photo text check (dropoff_photo is null or length(dropoff_photo) <= 300);
alter table public.orders add column dropoff_photo_at timestamptz;
comment on column public.orders.dropoff_photo is 'Foto do pedido entregue (bucket delivery-photos). Gravada só por partner_delivery_photo.';
-- Coluna nova em orders: o código de entrega continua escondido
select app.hide_columns('public.orders', array['delivery_code']);

-- Só as funções do banco gravam a foto (o app não troca nem apaga)
create function app.orders_photo_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.dropoff_photo is distinct from old.dropoff_photo or new.dropoff_photo_at is distinct from old.dropoff_photo_at) then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  return new;
end $$;
create trigger orders_photo_guard before update of dropoff_photo, dropoff_photo_at on public.orders
  for each row execute function app.orders_photo_guard();

-- Fotos ficam em delivery-photos/<id do pedido>/entrega-<marca>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('delivery-photos', 'delivery-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Quem manda: o entregador do pedido a caminho do cliente. Quem vê: cliente, entregador, loja e central.
create function app.delivery_photo_access(name text, writing boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.id = app.path_owner(name)
      and (case when writing
             then o.partner_id = (select auth.uid()) and o.status = 'coletado'
             else (select auth.uid()) in (o.customer_id, o.partner_id)
                  or app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id) end));
$$;
revoke all on function app.delivery_photo_access(text, boolean) from public, anon;
grant execute on function app.delivery_photo_access(text, boolean) to authenticated;

create policy delivery_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'delivery-photos' and app.delivery_photo_access(name, true));
create policy delivery_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'delivery-photos' and app.delivery_photo_access(name, false));

-- ---------------------------------------------------------------------------
-- 2. Regra: este pedido pede foto?
-- ---------------------------------------------------------------------------
create function app.delivery_photo_mode(city uuid)
returns int language sql stable security definer set search_path = '' as $$
  select least(2, greatest(0, coalesce((select nullif(c.rules->>'delivery_photo', '')::int from public.cities c where c.id = city), 1)));
$$;
revoke all on function app.delivery_photo_mode(uuid) from public, anon;

-- Foto obrigatória para o entregador finalizar sozinho
create function app.delivery_photo_needed(o public.orders)
returns boolean language sql stable security definer set search_path = '' as $$
  select o.type = 'entrega' and o.partner_id is not null and not coalesce(o.own_delivery, false)
    and case app.delivery_photo_mode(o.city_id) when 2 then true when 1 then not o.delivery_code_required else false end;
$$;
revoke all on function app.delivery_photo_needed(public.orders) from public, anon;

-- Foto obrigatória para a central confirmar sem o código (cliente não atende)
create function app.delivery_photo_needed_absent(o public.orders)
returns boolean language sql stable security definer set search_path = '' as $$
  select o.type = 'entrega' and o.partner_id is not null and not coalesce(o.own_delivery, false)
    and app.delivery_photo_mode(o.city_id) > 0;
$$;
revoke all on function app.delivery_photo_needed_absent(public.orders) from public, anon;

-- O que a tela do entregador precisa saber
create function public.order_delivery_photo(order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders x where x.id = order_delivery_photo.order_id;
  if o.id is null or not ((select auth.uid()) in (o.customer_id, o.partner_id)
      or app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id)) then
    raise exception 'Pedido não encontrado';
  end if;
  return jsonb_build_object(
    'required', app.delivery_photo_needed(o),
    'required_if_absent', app.delivery_photo_needed_absent(o),
    'photo', o.dropoff_photo,
    'taken_at', o.dropoff_photo_at);
end $$;
revoke all on function public.order_delivery_photo(uuid) from public, anon;
grant execute on function public.order_delivery_photo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. O entregador grava a foto que acabou de mandar
-- ---------------------------------------------------------------------------
create function public.partner_delivery_photo(order_id uuid, path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  o public.orders;
begin
  select * into o from public.orders x where x.id = partner_delivery_photo.order_id and x.partner_id = p.id for update;
  if o.id is null or o.type <> 'entrega' then raise exception 'Pedido não encontrado'; end if;
  if o.status <> 'coletado' then raise exception 'A foto é tirada na entrega, com o pedido na mão'; end if;
  if path is null or split_part(path, '/', 1) <> o.id::text or path !~ '^[0-9a-f-]{36}/entrega-[a-z0-9]+\.(jpg|png|webp)$' then
    raise exception 'Foto inválida';
  end if;
  if not exists (select 1 from storage.objects x where x.bucket_id = 'delivery-photos' and x.name = path) then
    raise exception 'A foto não chegou. Tente de novo.';
  end if;
  perform app.as_server();
  update public.orders set dropoff_photo = path, dropoff_photo_at = now(), updated_at = now() where id = o.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.partner_delivery_photo(uuid, text) from public, anon;
grant execute on function public.partner_delivery_photo(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Finalizar: o entregador só finaliza sem código depois da foto
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_order(order_id uuid, code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id for update;
  if o.id is null or not (app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id) or coalesce(o.partner_id = (select auth.uid()), false)) then
    raise exception 'Pedido não encontrado';
  end if;
  if not ((o.type = 'entrega' and o.status = 'coletado') or (o.type = 'retirada' and o.status = 'pronto')) then
    raise exception 'O pedido ainda não está pronto para ser entregue';
  end if;
  -- Foto antes do código: quem finaliza é o entregador
  if o.partner_id = (select auth.uid()) and o.dropoff_photo is null and app.delivery_photo_needed(o) then
    raise exception 'Tire a foto do pedido entregue antes de finalizar';
  end if;
  if o.delivery_code_required then
    if o.code_attempts >= 5 and not app.is_city_staff(o.city_id) then
      raise exception 'Muitas tentativas com o código errado. Peça à central para confirmar a entrega.';
    end if;
    perform app.as_server();
    if regexp_replace(coalesce(code, ''), '\D', '', 'g') <> o.delivery_code then
      update public.orders set code_attempts = code_attempts + 1 where id = o.id;
      return false;
    end if;
  end if;
  perform app.as_server();
  update public.orders set status = 'entregue', updated_at = now() where id = o.id;
  return true;
end $function$;

-- Central confirma sem o código (cliente não atende): só com a foto do entregador
create or replace function public.city_confirm_delivery(order_id uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  o public.orders;
  why text := nullif(left(trim(coalesce(reason, '')), 200), '');
begin
  select * into o from public.orders x where x.id = city_confirm_delivery.order_id for update;
  if o.id is null or not app.is_city_staff(o.city_id) then raise exception 'Pedido não encontrado'; end if;
  if not ((o.type = 'entrega' and o.status = 'coletado') or (o.type = 'retirada' and o.status = 'pronto')) then
    raise exception 'O pedido ainda não está pronto para ser entregue';
  end if;
  if why is null or char_length(why) < 5 then raise exception 'Escreva o motivo de confirmar sem o código'; end if;
  if o.dropoff_photo is null and app.delivery_photo_needed_absent(o) then
    raise exception 'Peça ao entregador a foto do pedido no local antes de confirmar';
  end if;
  perform app.as_server();
  update public.orders set status = 'entregue', updated_at = now() where id = o.id;
  update public.order_events e set note = 'Entrega confirmada pela central sem o código: ' || why, by_profile = uid
  where e.id = (select max(x.id) from public.order_events x where x.order_id = o.id and x.status = 'entregue');
end $$;
revoke all on function public.city_confirm_delivery(uuid, text) from public, anon;
grant execute on function public.city_confirm_delivery(uuid, text) to authenticated;

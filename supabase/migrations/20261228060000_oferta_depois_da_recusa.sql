-- Oferta depois da recusa (regra aprovada pelo Danilo em 28/12, por cartão: "Aprovar com 5 minutos").
--   1. Quem recusou um pedido fica alguns minutos sem receber aquele pedido de novo
--      (regra da cidade decline_cooldown_min, padrão 5; 0 desliga a espera).
--   2. O aumento por falta de aceite (dispatch_bonus_cents do pedido) serve para achar OUTRO entregador:
--      quem já recusou ou deixou o tempo da oferta acabar naquele pedido recebe a oferta sem esse aumento.
--   O pedido continua sendo oferecido aos demais com o aumento. Chuva, pico e acréscimo de horário não mudam.
-- O valor do aumento que valeu para a oferta fica guardado nos detalhes dela e é o que entra no pagamento.

create or replace function app.offer_bonus_for(o public.orders, pid uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.dispatch_offers d
                           where d.order_id = o.id and d.partner_id = pid and d.response in ('recusou', 'expirou'))
              then 0 else o.dispatch_bonus_cents end;
$$;
revoke all on function app.offer_bonus_for(public.orders, uuid) from public, anon, authenticated;

alter table public.cities add constraint cities_decline_cooldown_check
  check (coalesce((rules->>'decline_cooldown_min')::numeric, 5) between 0 and 60);

CREATE OR REPLACE FUNCTION app.dispatch_order_nearest(p_order uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
  other public.orders;
  st public.stores;
  cand record;
  r int;
  per_round int;
  gid uuid := gen_random_uuid();
  secs int;
  radius numeric;
  max_radius numeric;
  tried int := 0;
begin
  -- Pedido sendo mexido agora (loja, entregador): fica para a próxima volta em vez de esperar
  select * into o from public.orders where id = p_order for update skip locked;
  if o.id is null or o.type <> 'entrega' or o.partner_id is not null
     or o.status not in ('aceito', 'em_preparo', 'pronto') then
    return null;
  end if;
  if exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.responded_at is null) then
    return null;
  end if;
  select * into st from public.stores where id = o.store_id;
  secs := app.city_rule(o.city_id, 'offer_seconds', 30);
  per_round := app.city_rule(o.city_id, 'dispatch_bonus_rounds', 3);
  max_radius := app.city_rule(o.city_id, 'dispatch_radius_km', 5) * 1000;
  r := greatest(o.dispatch_round, 1);

  perform app.as_server();
  if o.dispatch_round = 0 then
    update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = o.id returning * into o;
  end if;
  radius := app.dispatch_radius_m(o);

  loop
    -- Online, aprovado, com GPS recente, dentro da área de agora, com vaga e que ainda não recebeu nesta rodada.
    -- O mais perto primeiro; empate: quem está sem entrega, depois a nota e a taxa de aceite.
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = o.city_id and p.status = 'aprovado' and p.online
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and st.location is not null and extensions.st_dwithin(p.position, st.location, radius)
      and app.partner_can_take(p.id, o.city_id, 1)
      and app.partner_allowed(p.id, o)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.partner_id = p.id and d.round = r)
      -- Quem recusou este pedido fica alguns minutos sem recebê-lo de novo (regra da cidade, padrão 5 min)
      and not exists (select 1 from public.dispatch_offers d
                      where d.order_id = o.id and d.partner_id = p.id and d.response = 'recusou'
                        and d.responded_at > now() - make_interval(mins => app.city_rule(o.city_id, 'decline_cooldown_min', 5)::int))
    order by round(extensions.st_distance(p.position, st.location) / 100),
             app.partner_active_orders(p.id),
             p.rating desc nulls last, p.accept_rate desc nulls last,
             extensions.st_distance(p.position, st.location)
    limit 1;

    exit when cand.id is not null;

    -- Ninguém novo nesta rodada. Se a área ainda vai crescer, espera o próximo passo do relógio.
    if not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.round = r)
       or tried > 0 or radius < max_radius then
      -- Ninguém aceitou ainda: alerta a cidade se já passou de 2 minutos
      if coalesce(o.dispatch_started_at, now()) < now() - interval '2 minutes' and not o.dispatch_alert then
        update public.orders set dispatch_alert = true where id = o.id;
      end if;
      return null;
    end if;
    -- Área já no máximo e todos recusaram ou deixaram passar: nova rodada; a cada N rodadas sobe o valor e alerta a cidade
    r := r + 1;
    tried := tried + 1;
    update public.orders set dispatch_round = r where id = o.id;
    if (r - 1) % per_round = 0 and o.dispatch_bonus_cents < 3 * app.city_rule(o.city_id, 'dispatch_bonus_cents', 200) then
      update public.orders
        set dispatch_bonus_cents = dispatch_bonus_cents + app.city_rule(o.city_id, 'dispatch_bonus_cents', 200)::int,
            dispatch_alert = true
        where id = o.id returning * into o;
    end if;
  end loop;

  -- Junta outro pedido parecido (mesma loja ou loja a até 300 m, destino perto), só para quem tem vaga para os dois
  if app.partner_can_take(cand.id, o.city_id, 2) then
    select x.* into other
    from public.orders x join public.stores xs on xs.id = x.store_id
    where x.city_id = o.city_id and x.id <> o.id and x.type = 'entrega' and x.partner_id is null and not x.own_delivery
      and x.status in ('aceito', 'em_preparo', 'pronto') and app.dispatch_due(x)
      and app.partner_allowed(cand.id, x)
      and not exists (select 1 from public.dispatch_offers d where d.order_id = x.id and d.responded_at is null)
      and (x.store_id = o.store_id or extensions.st_dwithin(xs.location, st.location, app.city_rule(o.city_id, 'group_store_m', 300)))
      and ((x.address_snapshot->>'neighborhood') = (o.address_snapshot->>'neighborhood')
           or extensions.st_dwithin(app.order_destination(x), app.order_destination(o), app.city_rule(o.city_id, 'group_dest_m', 1500)))
    order by x.created_at
    limit 1
    for update of x skip locked;
  end if;

  insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values (o.city_id, o.id, cand.id,
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + app.offer_bonus_for(o, cand.id) + o.delivery_surcharge_cents,
          r, gid, now() + make_interval(secs => secs),
          app.offer_details(o, cand.position) || jsonb_build_object('dispatch_bonus_cents', app.offer_bonus_for(o, cand.id)));

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + app.offer_bonus_for(other, cand.id) + other.delivery_surcharge_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position) || jsonb_build_object('dispatch_bonus_cents', app.offer_bonus_for(other, cand.id)));
  end if;
  return gid;
end $function$;
revoke all on function app.dispatch_order_nearest(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.partner_accept_offer(offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  o public.orders;
  first_order uuid;
  n int;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null then raise exception 'Oferta não encontrada'; end if;
  if d.ride_id is not null then raise exception 'Esta oferta é de encomenda. Atualize o app.'; end if;
  if d.responded_at is not null then raise exception 'Esta oferta já foi respondida'; end if;
  if d.expires_at + interval '3 seconds' < now() then raise exception 'O tempo para aceitar acabou'; end if;
  select count(*) into n from public.dispatch_offers x where x.group_id = d.group_id and x.responded_at is null;
  if app.partner_active_orders(p.id) + n > app.partner_max_orders(p.id, p.city_id) then
    raise exception 'Você já está com o máximo de entregas. Termine uma para pegar outra.';
  end if;
  perform app.as_server();
  for d in select * from public.dispatch_offers where group_id = d.group_id and responded_at is null order by sent_at, id for update loop
    select * into o from public.orders where id = d.order_id for update;
    if o.partner_id is not null or o.status not in ('aceito', 'em_preparo', 'pronto') then
      update public.dispatch_offers set responded_at = now(), response = 'cancelado' where id = d.id;
      continue;
    end if;
    update public.dispatch_offers set responded_at = now(), response = 'aceitou' where id = d.id;
    update public.orders set partner_id = p.id, partner_accepted_at = now(), dispatch_alert = false,
      partner_amount_cents = d.amount_cents, partner_bonus_cents = coalesce((d.details->>'dispatch_bonus_cents')::int, o.dispatch_bonus_cents) + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
      partner_km = coalesce((d.details->>'total_km')::numeric, 0), updated_at = now()
    where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador a caminho da loja');
    first_order := coalesce(first_order, o.id);
  end loop;
  perform app.refresh_accept_rate(p.id);
  if first_order is null then raise exception 'Este pedido já foi pego por outro entregador'; end if;
  return first_order;
end $function$;
revoke all on function public.partner_accept_offer(uuid) from public, anon;
grant execute on function public.partner_accept_offer(uuid) to authenticated;

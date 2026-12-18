-- Despacho pelo mais perto, com área que cresce e até 2 entregas por entregador (pedido do Danilo, 18/12)
--
-- 1. A oferta vai primeiro para o entregador mais perto da loja (antes o nível Ouro passava na frente).
-- 2. No começo só procura perto da loja. A cada 30 s sem ninguém aceitar, a área cresce 1 km,
--    até o raio máximo da cidade. Assim mais entregadores entram na disputa com o tempo.
-- 3. Quem já está com 1 entrega ainda pode receber outra (até 2). Com 2, a oferta passa para o
--    próximo mais perto. Oferta dupla (2 pedidos juntos) só vai para quem está sem nenhuma.
--
-- Regras novas da cidade (cities.rules), com o padrão entre parênteses:
--   dispatch_start_radius_km (2)   área inicial em volta da loja
--   dispatch_radius_step_km (1)    quanto a área cresce a cada passo
--   dispatch_step_seconds (30)     tempo de cada passo
--   dispatch_radius_km (5)         área máxima (já existia)
--   partner_max_orders (2)         entregas ao mesmo tempo por entregador

-- Entregas em andamento do entregador
create or replace function app.partner_active_orders(pid uuid)
returns integer language sql stable set search_path = '' as $$
  select count(*)::int from public.orders o
  where o.partner_id = pid and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado');
$$;

-- Pode receber mais n pedidos agora? (sem oferta aberta e sem passar do limite da cidade)
create or replace function app.partner_can_take(pid uuid, city uuid, n integer)
returns boolean language sql stable set search_path = '' as $$
  select app.partner_active_orders(pid) + n <= app.city_rule(city, 'partner_max_orders', 2)
     and not exists (select 1 from public.dispatch_offers d where d.partner_id = pid and d.responded_at is null);
$$;

-- Área de busca agora, em metros: começa pequena e cresce com o tempo desde o início do despacho
create or replace function app.dispatch_radius_m(o public.orders)
returns numeric language sql stable set search_path = '' as $$
  select least(
    app.city_rule(o.city_id, 'dispatch_radius_km', 5),
    app.city_rule(o.city_id, 'dispatch_start_radius_km', 2)
      + app.city_rule(o.city_id, 'dispatch_radius_step_km', 1)
        * floor(greatest(0, extract(epoch from now() - coalesce(o.dispatch_started_at, now())))
                / greatest(1, app.city_rule(o.city_id, 'dispatch_step_seconds', 30)))
  ) * 1000;
$$;

create or replace function app.dispatch_order(p_order uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  select * into o from public.orders where id = p_order for update;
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
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.partner_id = p.id and d.round = r)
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
    where x.city_id = o.city_id and x.id <> o.id and x.type = 'entrega' and x.partner_id is null
      and x.status in ('aceito', 'em_preparo', 'pronto')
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
          app.partner_pay(o.city_id, app.km(st.location, app.order_destination(o))) + o.dispatch_bonus_cents,
          r, gid, now() + make_interval(secs => secs), app.offer_details(o, cand.position));

  if other.id is not null then
    if other.dispatch_round = 0 then
      update public.orders set dispatch_round = 1, dispatch_started_at = now() where id = other.id;
    end if;
    insert into public.dispatch_offers (city_id, order_id, partner_id, amount_cents, round, group_id, expires_at, details)
    values (other.city_id, other.id, cand.id,
            app.partner_pay(other.city_id, app.km((select s.location from public.stores s where s.id = other.store_id), app.order_destination(other)))
              + other.dispatch_bonus_cents,
            greatest(other.dispatch_round, 1), gid, now() + make_interval(secs => secs),
            app.offer_details(other, cand.position));
  end if;
  return gid;
end $$;

-- Aceitar: confere de novo o limite de entregas (a oferta pode ter ficado aberta enquanto ele pegou outra)
create or replace function public.partner_accept_offer(offer_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  o public.orders;
  first_order uuid;
  n int;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null then raise exception 'Oferta não encontrada'; end if;
  if d.responded_at is not null then raise exception 'Esta oferta já foi respondida'; end if;
  if d.expires_at + interval '3 seconds' < now() then raise exception 'O tempo para aceitar acabou'; end if;
  select count(*) into n from public.dispatch_offers x where x.group_id = d.group_id and x.responded_at is null;
  if app.partner_active_orders(p.id) + n > app.city_rule(p.city_id, 'partner_max_orders', 2) then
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
      partner_amount_cents = d.amount_cents, partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id),
      partner_km = coalesce((d.details->>'total_km')::numeric, 0), updated_at = now()
    where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador a caminho da loja');
    first_order := coalesce(first_order, o.id);
  end loop;
  perform app.refresh_accept_rate(p.id);
  if first_order is null then raise exception 'Este pedido já foi pego por outro entregador'; end if;
  return first_order;
end $$;

-- Entregou um e ficou com vaga: procura na hora outro pedido esperando
create or replace function app.orders_partner_free_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.partner_id is not null and new.status = 'entregue' and old.status <> 'entregue' then
    perform app.run_dispatch();
  end if;
  return null;
end $$;
create trigger orders_partner_free after update of status on public.orders
  for each row execute function app.orders_partner_free_trigger();

revoke execute on function public.partner_accept_offer(uuid) from public, anon;
grant execute on function public.partner_accept_offer(uuid) to authenticated;
do $$
declare f text;
begin
  foreach f in array array['partner_active_orders(uuid)', 'partner_can_take(uuid, uuid, integer)', 'dispatch_radius_m(public.orders)',
                           'dispatch_order(uuid)', 'orders_partner_free_trigger()'] loop
    execute format('revoke execute on function app.%s from public, anon, authenticated', f);
  end loop;
end $$;

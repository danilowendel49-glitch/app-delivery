-- Encomenda no pico só para entregador livre (escolha do Danilo por card, 24/12)
--
-- Na simulação de pico com encomendas, elas usaram os mesmos entregadores da comida, ocuparam ~30% do tempo deles
-- e a comida entregue em 1 hora caiu de 46 para 29. Agora, no horário de pico da cidade ou com o "movimento alto"
-- ligado, a encomenda só é oferecida a quem não está com nenhuma entrega. Pode demorar mais (e cancelar sem custo
-- depois do tempo de procura da cidade), mas não atrasa a comida. Fora do pico nada muda.
-- A cidade escolhe em Taxas e regras: rules.parcel_peak_mode = 'livre' (padrão) ou 'junto' (como era antes).

alter table public.cities add constraint cities_parcel_peak_mode_check
  check (coalesce(rules->>'parcel_peak_mode', 'livre') in ('livre', 'junto'));

create function app.parcel_free_only(city uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select c.rules->>'parcel_peak_mode' from public.cities c where c.id = city), 'livre') = 'livre'
     and ((app.peak_now(city)).id is not null or coalesce((app.city_capacity(city)->>'active')::boolean, false));
$$;
revoke all on function app.parcel_free_only(uuid) from public, anon, authenticated;

create or replace function app.dispatch_ride(p_ride uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.rides;
  cand record;
  rnd int;
  secs int;
  radius numeric;
  max_radius numeric;
  tried int := 0;
  gid uuid := gen_random_uuid();
  free_only boolean;
begin
  select * into r from public.rides where id = p_ride for update;
  if r.id is null or r.status <> 'procurando' or r.partner_id is not null then return null; end if;
  if exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.responded_at is null) then return null; end if;
  perform app.as_server();
  -- Despacho automático desligado na cidade: a central passa na mão
  if app.city_rule(r.city_id, 'auto_dispatch', 0) <> 1 then
    if not r.dispatch_alert then update public.rides set dispatch_alert = true where id = r.id; end if;
    return null;
  end if;
  secs := app.city_rule(r.city_id, 'offer_seconds', 30);
  max_radius := app.city_rule(r.city_id, 'dispatch_radius_km', 5) * 1000;
  if r.dispatch_round = 0 then
    update public.rides set dispatch_round = 1, dispatch_started_at = now() where id = r.id returning * into r;
  end if;
  rnd := r.dispatch_round;
  free_only := r.kind = 'encomenda' and app.parcel_free_only(r.city_id);
  radius := least(max_radius, (app.city_rule(r.city_id, 'dispatch_start_radius_km', 2)
    + app.city_rule(r.city_id, 'dispatch_radius_step_km', 1)
      * floor(greatest(0, extract(epoch from now() - r.dispatch_started_at)) / greatest(1, app.city_rule(r.city_id, 'dispatch_step_seconds', 30)))) * 1000);

  loop
    select p.id, p.position into cand
    from public.partners p
    where p.city_id = r.city_id and p.status = 'aprovado' and p.online
      and p.work_mode = case r.kind when 'moto' then 'moto' else 'entregas' end
      and (r.kind = 'moto' or r.package->>'size' <> 'G' or p.vehicle <> 'bicicleta')
      -- Pix direto: só quem tem chave Pix cadastrada no perfil
      and (r.payment_method <> 'pix_direto' or p.tip_pix_key is not null)
      and p.position is not null and p.position_updated_at > now() - interval '5 minutes'
      and extensions.st_dwithin(p.position, r.pickup_point, radius)
      and app.partner_can_take(p.id, r.city_id, case r.kind when 'moto' then 99 else 1 end)
      -- No pico (horário de pico ou movimento alto) a encomenda só vai para quem não está levando comida
      and (not free_only or app.partner_active_orders(p.id) = 0)
      -- Mototáxi: cadastro aprovado, piloto mulher quando pedido e 1ª corrida só com piloto bem avaliado (nos 2 primeiros minutos)
      and (r.kind <> 'moto' or exists (select 1 from public.moto_pilots m where m.partner_id = p.id and m.status = 'aprovado'
             and (not r.women_only or m.is_woman)))
      and (r.kind <> 'moto' or not r.first_ride or r.dispatch_started_at < now() - interval '2 minutes' or coalesce(p.rating, 0) >= 4.7)
      and not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.partner_id = p.id and d.round = rnd)
    order by round(extensions.st_distance(p.position, r.pickup_point) / 100),
             app.partner_active_orders(p.id),
             p.rating desc nulls last, p.accept_rate desc nulls last,
             extensions.st_distance(p.position, r.pickup_point)
    limit 1;
    exit when cand.id is not null;
    if not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.round = rnd)
       or tried > 0 or radius < max_radius then
      if r.dispatch_started_at < now() - interval '3 minutes' and not r.dispatch_alert then
        update public.rides set dispatch_alert = true where id = r.id;
      end if;
      return null;
    end if;
    -- Área no máximo e todos já receberam: nova rodada para os mesmos entregadores
    rnd := rnd + 1;
    tried := tried + 1;
    update public.rides set dispatch_round = rnd where id = r.id;
  end loop;

  insert into public.dispatch_offers (city_id, ride_id, partner_id, amount_cents, round, group_id, expires_at, details)
  values (r.city_id, r.id, cand.id, r.partner_cents, rnd, gid, now() + make_interval(secs => secs),
          app.ride_offer_details(r, cand.position));
  return gid;
end $$;
revoke all on function app.dispatch_ride(uuid) from public, anon, authenticated;

-- Entrega curta no pico (decisão do Danilo por card, 24/12): quando falta entregador (movimento alto da
-- cidade ligado, sozinho ou pela central), as lojas param de aceitar pedidos para endereços longe
-- (padrão: mais de 3 km em linha reta da loja). Volta sozinho quando o movimento alto acaba.
-- A Central avisa e o gestor desfaz com 1 clique por 30 minutos. Referência: iFood encolhe o raio na chuva.
-- Regras da cidade (cities.rules): short_radius_auto (1 liga, 0 desliga; padrão 1), short_radius_km (padrão 3,
-- de 1 a 20), short_radius_off_until (fim do "voltar ao normal" do gestor).
-- Pedido já feito não muda. Retirada na loja continua normal (não passa pela taxa de entrega).

create function app.short_radius_km(c uuid)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb := (select rules from public.cities where id = c);
begin
  if app.city_rule(c, 'short_radius_auto', 1) <> 1 then return null; end if;
  if (r->>'short_radius_off_until') is not null and (r->>'short_radius_off_until')::timestamptz > now() then return null; end if;
  if not coalesce((app.city_capacity(c)->>'active')::boolean, false) then return null; end if;
  return least(greatest(app.city_rule(c, 'short_radius_km', 3), 1), 20);
end $$;
revoke all on function app.short_radius_km(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION app.delivery_fee(p_store uuid, p_address uuid, p_subtotal integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  st public.stores;
  ad public.addresses;
  rule public.delivery_fee_rules;
  nb public.neighborhoods;
  km numeric;
  fee int;
  rng jsonb;
  extra int;
  short_km numeric;
begin
  select * into st from public.stores where id = p_store;
  select * into ad from public.addresses where id = p_address;
  if ad.id is null or ad.city_id <> st.city_id then
    return jsonb_build_object('error', 'Escolha um endereço desta cidade');
  end if;
  if st.delivery_area is not null and ad.location is not null
     and not extensions.st_covers(st.delivery_area, ad.location) then
    return jsonb_build_object('error', 'Este endereço fica fora da área de entrega da loja');
  end if;
  -- Entrega curta no pico: só até X km da loja enquanto falta entregador
  -- (loja com motoboy próprio não depende dos entregadores do app)
  short_km := case when st.own_delivery then null else app.short_radius_km(st.city_id) end;
  if short_km is not null and st.location is not null and ad.location is not null
     and extensions.st_distance(st.location, ad.location) / 1000.0 > short_km then
    return jsonb_build_object('error', format('Muito movimento agora: esta loja está entregando só até %s km. Tente de novo daqui a pouco ou retire na loja.',
      case when short_km = trunc(short_km) then trunc(short_km)::text else replace(round(short_km, 1)::text, '.', ',') end),
      'short_radius', true);
  end if;

  select * into rule from public.delivery_fee_rules where city_id = st.city_id order by updated_at desc limit 1;
  -- Bandeira 2: acréscimo por dia da semana e horário (0 fora das faixas)
  extra := app.delivery_surcharge(st.city_id, now());

  if coalesce(rule.type, 'bairro') = 'km' then
    if st.location is null or ad.location is null then
      return jsonb_build_object('error', 'Marque o endereço no mapa para calcular a entrega');
    end if;
    km := extensions.st_distance(st.location, ad.location) / 1000.0;
    select r into rng from jsonb_array_elements(rule.ranges) r
    where (r->>'up_to_km')::numeric >= km order by (r->>'up_to_km')::numeric limit 1;
    if rng is null then
      return jsonb_build_object('error', 'Este endereço fica longe demais da loja');
    end if;
    fee := (rng->>'fee_cents')::int;
  else
    select n.* into nb from public.neighborhoods n where n.id = ad.neighborhood_id and n.city_id = st.city_id;
    if nb.id is null and ad.location is not null then
      select n.* into nb from public.neighborhoods n
      where n.city_id = st.city_id and n.area is not null and extensions.st_covers(n.area, ad.location) limit 1;
    end if;
    if nb.id is null then
      return jsonb_build_object('error', 'Escolha o bairro do endereço');
    end if;
    fee := nb.delivery_fee_cents;
    if st.free_delivery_above_cents is not null and p_subtotal >= st.free_delivery_above_cents and nb.free_delivery_eligible then
      -- waived_cents: o que o cliente pagaria de entrega; paid_by: quem banca esse valor (loja ou operação)
      return jsonb_build_object('fee_cents', 0, 'free_by_store', true, 'neighborhood', nb.name,
        'waived_cents', fee + extra + case when rule.rain_extra_on then rule.rain_extra_cents else 0 end,
        'paid_by', st.free_delivery_paid_by);
    end if;
  end if;

  if st.free_delivery_above_cents is not null and p_subtotal >= st.free_delivery_above_cents and coalesce(rule.type, 'bairro') = 'km' then
    return jsonb_build_object('fee_cents', 0, 'free_by_store', true,
      'waived_cents', fee + extra + case when rule.rain_extra_on then rule.rain_extra_cents else 0 end,
      'paid_by', st.free_delivery_paid_by);
  end if;
  if rule.rain_extra_on then
    fee := fee + rule.rain_extra_cents;
  end if;
  fee := fee + extra;
  return jsonb_build_object('fee_cents', fee, 'rain', coalesce(rule.rain_extra_on, false), 'neighborhood', nb.name,
                            'surcharge_cents', extra);
end $function$;

-- Central: estado da entrega curta
create function public.city_short_radius(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform app.require_city_staff(city);
  r := (select c.rules from public.cities c where c.id = city);
  return jsonb_build_object(
    'auto', app.city_rule(city, 'short_radius_auto', 1) = 1,
    'km', least(greatest(app.city_rule(city, 'short_radius_km', 3), 1), 20),
    'active', app.short_radius_km(city) is not null,
    'off_until', case when (r->>'short_radius_off_until')::timestamptz > now() then (r->>'short_radius_off_until')::timestamptz end);
end $$;
revoke all on function public.city_short_radius(uuid) from public, anon;
grant execute on function public.city_short_radius(uuid) to authenticated;

-- Gestor: "voltar ao normal por 30 min" (normal = true) ou deixar valer de novo (normal = false)
create function public.city_short_radius_normal(city uuid, normal boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare after timestamptz := case when normal then now() + interval '30 minutes' end;
begin
  perform app.require_city_staff(city);
  update public.cities
     set rules = case when after is null then coalesce(rules, '{}') - 'short_radius_off_until'
                      else coalesce(rules, '{}') || jsonb_build_object('short_radius_off_until', after) end
   where id = city;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
  values (city, (select auth.uid()), 'cities', city::text,
          case when normal then 'entrega_curta_desfeita' else 'entrega_curta_religada' end, null,
          jsonb_build_object('short_radius_off_until', after));
  return public.city_short_radius(city);
end $$;
revoke all on function public.city_short_radius_normal(uuid, boolean) from public, anon;
grant execute on function public.city_short_radius_normal(uuid, boolean) to authenticated;

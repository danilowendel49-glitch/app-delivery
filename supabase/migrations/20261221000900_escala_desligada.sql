-- Escala de entregadores retirada por enquanto (Danilo, 20/12): pode voltar no futuro, depois da revisão
-- com advogado. Nada é apagado. A escala passa a depender da regra cities.rules.shifts_enabled
-- (ausente ou 0 = desligada, 1 = ligada) e só a rede altera. Desligada, o despacho volta a ser como antes:
-- qualquer entregador aprovado e online pode receber pedido, exista turno ou não.

create or replace function app.partner_on_shift(pid uuid, city uuid, at_time timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  select app.city_rule(city, 'shifts_enabled', 0) <> 1
      or not exists (select 1 from public.shift_slots sl where sl.city_id = city and sl.starts_at <= at_time and sl.ends_at > at_time)
      or exists (select 1 from public.shift_signups s join public.shift_slots sl on sl.id = s.slot_id
                 where s.partner_id = pid and s.status = 'confirmado' and sl.city_id = city
                   and sl.starts_at <= at_time and sl.ends_at > at_time);
$$;

create function app.cities_shifts_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.rules->>'shifts_enabled', '0') is distinct from coalesce(old.rules->>'shifts_enabled', '0')
     and not app.is_server() and not app.is_network_admin() then
    raise exception 'Só a rede liga ou desliga a escala da cidade';
  end if;
  return new;
end $$;
create trigger cities_shifts_guard before update on public.cities
  for each row execute function app.cities_shifts_guard();

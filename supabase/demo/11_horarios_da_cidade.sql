-- Demonstração do horário do app na cidade (26/12): Orizona funciona de segunda a sábado das 08:00 às 23:00
-- e no domingo das 10:00 às 23:00 (exemplo do Danilo). Leopoldo de Bulhões fica sem horário (o dia todo),
-- para mostrar que cada cidade coordena o seu. Uma data especial de exemplo: Ano Novo com horário reduzido.
do $$
declare
  orizona uuid := 'c0000000-0000-0000-0000-00000000000a';
begin
  if exists (select 1 from public.city_hours where city_id = orizona) then return; end if;
  insert into public.city_hours (city_id, weekday, opens_at, closes_at)
  select orizona, d, case when d = 0 then time '10:00' else time '08:00' end, time '23:00' from generate_series(0, 6) d;
  insert into public.special_hours (city_id, day, closed, opens_at, closes_at, note)
  values (orizona, date '2027-01-01', false, '16:00', '23:00', 'Ano Novo')
  on conflict do nothing;
  update public.cities set rules = coalesce(rules, '{}') || '{"auto_close_missed": 2}' where id = orizona;
end $$;

-- Aceite do entregador volta ao combinado (achado na simulação de pico de 24/12)
--
-- A migração das encomendas (20261224030000) refez partner_accept_offer a partir de uma versão antiga e,
-- sem querer, tirou duas regras que o Danilo já tinha aprovado:
--   * o bônus de pico por entrega (app.peak_bonus) deixou de ser gravado quando o entregador aceita pelo app;
--   * o limite de entregas ao mesmo tempo voltou a ler só o número da cidade, ignorando o limite do horário de pico
--     (partner_max_orders_peak, padrão 3) e o limite próprio de cada entregador (partner_restrictions).
-- partner_accept_ride tinha o mesmo limite antigo. O despacho (app.partner_can_take) já usava a regra certa,
-- então no pico ele oferecia a 3ª entrega e o aceite recusava.
-- Nada de regra nova: é só voltar ao que já valia.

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
      partner_amount_cents = d.amount_cents, partner_bonus_cents = o.dispatch_bonus_cents + app.rain_bonus(o.city_id) + app.peak_bonus(o.city_id),
      partner_km = coalesce((d.details->>'total_km')::numeric, 0), updated_at = now()
    where id = o.id;
    insert into public.order_events (order_id, status, by_profile, note) values (o.id, o.status, p.id, 'Entregador a caminho da loja');
    first_order := coalesce(first_order, o.id);
  end loop;
  perform app.refresh_accept_rate(p.id);
  if first_order is null then raise exception 'Este pedido já foi pego por outro entregador'; end if;
  return first_order;
end $$;

create or replace function public.partner_accept_ride(offer_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  d public.dispatch_offers;
  r public.rides;
begin
  select * into d from public.dispatch_offers where id = offer_id and partner_id = p.id for update;
  if d.id is null or d.ride_id is null then raise exception 'Oferta não encontrada'; end if;
  if d.responded_at is not null then raise exception 'Esta oferta já foi respondida'; end if;
  if d.expires_at + interval '3 seconds' < now() then raise exception 'O tempo para aceitar acabou'; end if;
  select * into r from public.rides where id = d.ride_id for update;
  perform app.as_server();
  if r.partner_id is not null or r.status <> 'procurando' then
    update public.dispatch_offers set responded_at = now(), response = 'cancelado' where id = d.id;
    raise exception 'Esta encomenda já foi pega ou cancelada';
  end if;
  if app.partner_active_orders(p.id) + (case r.kind when 'moto' then 99 else 1 end) > app.partner_max_orders(p.id, p.city_id)
     and not (r.kind = 'moto' and app.partner_active_orders(p.id) = 0) then
    raise exception 'Você já está com o máximo de entregas. Termine uma para pegar outra.';
  end if;
  update public.dispatch_offers set responded_at = now(), response = 'aceitou' where id = d.id;
  update public.rides set partner_id = p.id, status = 'a_caminho', accepted_at = now(), dispatch_alert = false, updated_at = now()
  where id = r.id;
  perform app.refresh_accept_rate(p.id);
  return r.id;
end $$;
revoke all on function public.partner_accept_ride(uuid) from public, anon;
grant execute on function public.partner_accept_ride(uuid) to authenticated;

-- Entregador sem sinal há 5 minutos conta como desligado (decisão do Danilo por card, 27/12).
-- Antes eram 15 min: com o pico parado a Central mostrava 9 de 12 "livres" sem ninguém mandando sinal,
-- enquanto o despacho (que já olha só sinal dos últimos 5 min) via 0. Agora a Central, o mapa e o despacho
-- contam igual. Quem saiu por falta de sinal volta sozinho para o ar no próximo sinal do celular,
-- se ainda puder ficar online; quem desligou no botão continua desligado.

alter table public.partners add column if not exists offline_auto_at timestamptz;
comment on column public.partners.offline_auto_at is 'Quando o servidor tirou do ar por falta de sinal (null = online ou desligou no botão)';

create or replace function app.partners_offline_without_signal()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rec record;
  n int := 0;
begin
  perform app.as_server();
  for rec in select id from public.partners
    where online and (position_updated_at is null or position_updated_at < now() - interval '5 minutes') loop
    perform app.set_partner_offline(rec.id);
    update public.partners set offline_auto_at = now() where id = rec.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.partners_offline_without_signal() from public, anon, authenticated;

create or replace function app.run_dispatch()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rec record;
  n int := 0;
  t0 timestamptz;
begin
  -- Um despacho por vez: o relógio (a cada 10 s) e o gatilho de "entregador ficou livre" não brigam pelos mesmos
  -- pedidos. Se já tem um rodando, este sai na hora (o que está rodando ou o próximo do relógio cuida).
  if not pg_try_advisory_xact_lock(hashtext('app.run_dispatch')) then return 0; end if;
  perform app.as_server();
  -- Sem sinal do celular há 5 min: sai do ar (decisão do Danilo, 27/12). Volta sozinho quando o sinal voltar.
  perform app.partners_offline_without_signal();

  t0 := clock_timestamp();
  for rec in
    update public.dispatch_offers set responded_at = now(), response = 'expirou'
    where responded_at is null and expires_at < now()
    returning partner_id
  loop
    perform app.refresh_accept_rate(rec.partner_id);
  end loop;

  for rec in
    select o.id from public.orders o
    where o.type = 'entrega' and o.partner_id is null and o.status in ('aceito', 'em_preparo', 'pronto')
      and not exists (select 1 from public.dispatch_offers d where d.order_id = o.id and d.responded_at is null)
    order by o.created_at
  loop
    -- No pico com muita fila, cada volta fica curta (os mais antigos primeiro); o resto vai na próxima volta.
    -- Antes uma volta com 130 pedidos esperando levava 4 a 12 s e travava o "entreguei" do entregador.
    exit when clock_timestamp() - t0 > interval '1500 milliseconds';
    if app.dispatch_order(rec.id) is not null then n := n + 1; end if;
  end loop;

  -- Ninguém pegou no tempo da cidade: cancela sem custo e avisa o cliente
  update public.rides r set status = 'cancelada', cancelled_at = now(), cancelled_by = 'sistema',
         cancel_reason = case r.kind when 'moto' then 'Nenhum piloto disponível agora' else 'Nenhum entregador disponível agora' end, updated_at = now()
  from public.ride_settings s
  where s.city_id = r.city_id and s.kind = r.kind and r.status = 'procurando' and r.partner_id is null
    and r.created_at < now() - make_interval(mins => s.search_minutes);

  for rec in
    select r.id from public.rides r
    where r.status = 'procurando' and r.partner_id is null
      and not exists (select 1 from public.dispatch_offers d where d.ride_id = r.id and d.responded_at is null)
    order by r.created_at
  loop
    exit when clock_timestamp() - t0 > interval '2500 milliseconds';
    if app.dispatch_ride(rec.id) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

revoke all on function app.run_dispatch() from public, anon, authenticated;

-- Ficar online ou desligar no botão: limpa a marca de "saiu por falta de sinal"
create or replace function public.partner_set_online(online boolean, lat float8 default null, lng float8 default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if not online then
    perform app.set_partner_offline(p.id);
    perform app.as_server();
    update public.partners set offline_auto_at = null where id = p.id;
    return;
  end if;
  if p.status <> 'aprovado' then raise exception 'Seu cadastro ainda não foi aprovado pela cidade'; end if;
  if p.work_mode = 'moto' then
    if not exists (select 1 from public.moto_pilots m where m.partner_id = p.id and m.status = 'aprovado') then
      raise exception 'Seu cadastro de mototaxista ainda não foi aprovado pela cidade';
    end if;
    if not exists (select 1 from public.ride_settings s where s.city_id = p.city_id and s.kind = 'moto' and s.enabled) then
      raise exception 'O mototáxi ainda não está ligado na sua cidade';
    end if;
  end if;
  if lat is null or lng is null then raise exception 'Ligue a localização do celular para receber pedidos'; end if;
  perform app.as_server();
  update public.partners set online = true, offline_auto_at = null, position = app.point(lat, lng), position_updated_at = now() where id = p.id;
  if not exists (select 1 from public.partner_sessions s where s.partner_id = p.id and s.ended_at is null) then
    insert into public.partner_sessions (partner_id, city_id) values (p.id, p.city_id);
  end if;
  perform app.run_dispatch();
end $$;

-- Sinal do celular: quem saiu do ar por falta de sinal (nas últimas 8 horas) volta sozinho,
-- com as mesmas checagens de ficar online. Se não puder mais (cadastro suspenso, mototáxi desligado), fica fora.
create or replace function public.partner_ping(lat float8, lng float8)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
begin
  if not p.online and p.offline_auto_at > now() - interval '8 hours' and lat is not null and lng is not null then
    begin
      perform public.partner_set_online(true, lat, lng);
      return;
    exception when others then
      perform app.as_server();
      update public.partners set offline_auto_at = null where id = p.id;
    end;
  end if;
  perform app.as_server();
  update public.partners set position = app.point(lat, lng), position_updated_at = now() where id = p.id;
end $$;

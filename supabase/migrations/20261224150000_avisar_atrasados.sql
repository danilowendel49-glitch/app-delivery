-- Avisar de uma vez os clientes atrasados (decisão do Danilo por card, 24/12: só a mensagem, sem cupom).
-- No pico, o gestor aperta "Avisar os atrasados" na Central e cada cliente cujo pedido passou da previsão
-- que o app mostrou recebe no celular e na central de avisos do app: "Seu pedido #N da Loja atrasou por
-- causa do movimento. A nova previsão é até HH:MM." Cada pedido recebe esse aviso uma vez só.
-- Previsão que o cliente viu: aceito + preparo + 20 min (entrega) ou + 5 (retirada), igual a order-watch.ts.
-- Nova previsão (arredondada para 5 min): coletado = agora + 10; pronto = agora + 20 (retirada: agora);
-- em preparo = fim do preparo com cozinha cheia + 20, no mínimo agora + 25.

create function app.order_promised_at(o public.orders)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select case when o.scheduled_for is not null then o.scheduled_for
              else coalesce(app.status_at(o.id, 'aceito'), app.status_at(o.id, 'em_preparo'))
                   + make_interval(mins => coalesce((select s.prep_minutes from public.stores s where s.id = o.store_id), 0)
                                           + case when o.type = 'entrega' then 20 else 5 end) end;
$$;
revoke all on function app.order_promised_at(public.orders) from public, anon, authenticated;

create function app.order_new_eta(o public.orders)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  t timestamptz;
  s public.stores := (select st from public.stores st where st.id = o.store_id);
begin
  t := case
    when o.status = 'coletado' then now() + interval '10 minutes'
    when o.status = 'pronto' then now() + case when o.type = 'entrega' then interval '20 minutes' else interval '0' end
    else greatest(coalesce(app.status_at(o.id, 'aceito'), now())
                  + make_interval(mins => coalesce(s.prep_minutes, 0) + coalesce(s.busy_extra_minutes, 0)
                                          + case when o.type = 'entrega' then 20 else 5 end),
                  now() + interval '25 minutes') end;
  -- arredonda para cima, de 5 em 5 minutos
  return to_timestamp(ceil(extract(epoch from t) / 300) * 300);
end $$;
revoke all on function app.order_new_eta(public.orders) from public, anon, authenticated;

-- Pedidos em andamento que já passaram da previsão do cliente (a mesma conta de promise_broken em order-watch.ts)
create function app.late_orders(city uuid)
returns setof public.orders language sql stable security definer set search_path = '' as $$
  select o.* from public.orders o
  where o.city_id = city and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado')
    and app.order_promised_at(o) < now()
    -- retirada pronta é o cliente que ainda não buscou: não é atraso (igual a order-watch.ts)
    and (o.type = 'entrega' or o.status in ('aceito', 'em_preparo'));
$$;
revoke all on function app.late_orders(uuid) from public, anon, authenticated;

create function public.city_notify_late(city uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  sname text;
  eta timestamptz;
  n int := 0;
  already int := 0;
  got int;
begin
  perform app.require_city_staff(city);
  for o in select * from app.late_orders(city) loop
    sname := (select s.name from public.stores s where s.id = o.store_id);
    eta := app.order_new_eta(o);
    insert into public.campaign_sends (campaign_id, city_id, profile_id, channel, message, ref, title, url)
    values (null, city, o.customer_id, 'push',
            format('Seu pedido #%s da %s atrasou por causa do movimento. A nova previsão é até %s. Desculpe a espera!',
                   o.number, sname, to_char(eta at time zone 'America/Sao_Paulo', 'HH24:MI')),
            'atraso:' || o.id, 'Seu pedido atrasou', '/pedido/' || o.id)
    on conflict (profile_id, ref) where campaign_id is null do nothing;
    get diagnostics got = row_count;
    if got > 0 then n := n + 1; else already := already + 1; end if;
  end loop;
  if n > 0 then
    insert into public.audit_log (city_id, actor_id, table_name, record_id, action, before, after)
    values (city, (select auth.uid()), 'campaign_sends', city::text, 'avisar_atrasados', null, jsonb_build_object('sent', n));
  end if;
  return jsonb_build_object('sent', n, 'already', already);
end $$;
revoke all on function public.city_notify_late(uuid) from public, anon;
grant execute on function public.city_notify_late(uuid) to authenticated;

-- Central: quantos atrasados ainda não receberam o aviso
create function public.city_late_pending(city uuid)
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_staff(city);
  return (select count(*)::int from app.late_orders(city) o
          where not exists (select 1 from public.campaign_sends c where c.campaign_id is null
                              and c.profile_id = o.customer_id and c.ref = 'atraso:' || o.id));
end $$;
revoke all on function public.city_late_pending(uuid) from public, anon;
grant execute on function public.city_late_pending(uuid) to authenticated;

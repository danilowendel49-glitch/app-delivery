-- Chave do despacho automático, por cidade (resposta do Reinaldo, 20/12).
--
-- A regra "mais perto primeiro, até 2 entregas" só roda onde a chave estiver ligada.
-- Padrão: DESLIGADA, até a revisão trabalhista. No ambiente de testes ela é ligada em Orizona.
-- Com a chave desligada, nenhuma oferta é enviada sozinha: o pedido aparece na central
-- como "sem entregador" e a central passa o pedido na mão (como já existe).
--
-- Regra da cidade (cities.rules): auto_dispatch = 1 liga, ausente ou 0 desliga. Só a rede altera.

alter function app.dispatch_order(uuid) rename to dispatch_order_nearest;

create function app.dispatch_order(p_order uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order;
  if o.id is null then return null; end if;
  if app.city_rule(o.city_id, 'auto_dispatch', 0) = 1 then
    return app.dispatch_order_nearest(p_order);
  end if;
  if o.type = 'entrega' and o.partner_id is null and o.status in ('aceito', 'em_preparo', 'pronto') and not o.dispatch_alert then
    perform app.as_server();
    update public.orders set dispatch_alert = true where id = o.id;
  end if;
  return null;
end $$;
revoke all on function app.dispatch_order(uuid) from public, anon, authenticated;

create or replace function app.cities_dispatch_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.rules->>'auto_dispatch', '0') is distinct from coalesce(old.rules->>'auto_dispatch', '0')
     and not app.is_server() and not app.is_network_admin() then
    raise exception 'Só a rede liga ou desliga o despacho automático';
  end if;
  return new;
end $$;
create trigger cities_dispatch_guard before update on public.cities
  for each row execute function app.cities_dispatch_guard();

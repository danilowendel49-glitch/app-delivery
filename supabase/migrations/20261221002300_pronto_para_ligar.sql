-- "Pronto para ligar": o que falta em cada cidade antes de abrir para clientes de verdade.
create or replace function public.network_readiness()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;
  return (select coalesce(jsonb_agg(d order by d.name), '[]') from (
    select c.id, c.name, c.status,
      app.city_payment_gateway(c.id) as gateway,
      (select count(*) from public.stores s where s.city_id = c.id and s.status = 'ativa') as stores_active,
      (select count(*) from public.stores s where s.city_id = c.id and s.status = 'ativa' and nullif(trim(coalesce(s.pix_key, '')), '') is null) as stores_no_pix,
      (select count(*) from public.stores s where s.city_id = c.id and s.status = 'ativa'
         and not exists (select 1 from public.store_hours h where h.store_id = s.id)) as stores_no_hours,
      (select count(*) from public.stores s where s.city_id = c.id and s.status = 'ativa'
         and not exists (select 1 from public.products p where p.store_id = s.id and p.active)) as stores_no_products,
      (select count(*) from public.stores s where s.city_id = c.id and s.name ilike '%(teste)%') as test_stores,
      (select count(*) from public.neighborhoods n where n.city_id = c.id) as neighborhoods,
      (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado') as partners_approved,
      (select count(distinct r.profile_id) from public.user_roles r where r.city_id = c.id and r.role in ('cidade_admin', 'cidade_operador')) as staff,
      (select count(*) from public.orders o where o.city_id = c.id and o.created_at > now() - interval '30 days') as orders_30d
    from public.cities c) d);
end $$;
revoke all on function public.network_readiness() from public, anon;
grant execute on function public.network_readiness() to authenticated;

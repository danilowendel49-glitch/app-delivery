-- Link de loja compartilhado (WhatsApp, Instagram): quem abre sem ter escolhido a cidade,
-- ou está em outra cidade, via "Loja não encontrada". Esta função diz só em qual cidade
-- atendida fica uma loja ativa (nome e estado da cidade), para o app trocar a cidade e abrir a loja.
-- Não mostra nada da loja nem da operação: o cardápio continua pela regra de leitura de sempre.
create or replace function public.store_link_city(store uuid)
returns table (id uuid, name text, state text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.state
  from public.stores s
  join public.cities c on c.id = s.city_id
  where s.id = store and s.status = 'ativa' and c.status = 'ativa';
$$;

revoke all on function public.store_link_city(uuid) from public;
grant execute on function public.store_link_city(uuid) to anon, authenticated;

-- Entregador no cartão do pedido da loja (como o gestor de pedidos do iFood mostra):
-- primeiro nome, veículo e a hora em que ele marcou "Cheguei na loja". Sem telefone nem placa.
-- Só pedidos em andamento da própria loja, para quem trabalha na loja ou na central da cidade.
create or replace function public.store_order_couriers(store uuid)
returns table (order_id uuid, partner_name text, vehicle text, at_store_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_manage_store(store) then
    raise exception 'Sem acesso a esta loja' using errcode = '42501';
  end if;
  return query
    select o.id, split_part(trim(coalesce(nullif(pf.full_name, ''), 'Entregador')), ' ', 1), p.vehicle::text, o.partner_at_store_at
    from public.orders o
    join public.partners p on p.id = o.partner_id
    join public.profiles pf on pf.id = p.id
    where o.store_id = store and o.status in ('aceito', 'em_preparo', 'pronto', 'coletado');
end;
$$;

revoke all on function public.store_order_couriers(uuid) from public, anon;
grant execute on function public.store_order_couriers(uuid) to authenticated;

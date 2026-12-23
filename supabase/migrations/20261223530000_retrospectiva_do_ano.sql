-- Retrospectiva do ano do cliente ("Seu 2026"): resumo só dos pedidos entregues da própria pessoa.
-- Só lê; não muda dinheiro nem pedido. Nenhum dado de outra pessoa sai daqui: a posição entre os
-- clientes da cidade é só um número (percentual), sem nomes.

create or replace function public.my_year_review(review_year int default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  y int := coalesce(review_year, extract(year from now() at time zone 'America/Sao_Paulo')::int);
  starts timestamptz;
  ends timestamptz;
  n int;
  main_city uuid;
  result jsonb;
  mine int;
  above int;
  total_customers int;
begin
  if uid is null then raise exception 'Faça login primeiro'; end if;
  if y < 2020 or y > 2100 then raise exception 'Ano inválido'; end if;
  starts := make_timestamptz(y, 1, 1, 0, 0, 0, 'America/Sao_Paulo');
  ends := make_timestamptz(y + 1, 1, 1, 0, 0, 0, 'America/Sao_Paulo');

  select count(*) into n from public.orders o
  where o.customer_id = uid and o.status = 'entregue' and o.created_at >= starts and o.created_at < ends;
  if n = 0 then
    return jsonb_build_object('year', y, 'orders', 0);
  end if;

  -- Cidade onde a pessoa mais pediu (para a comparação com os outros clientes)
  select o.city_id into main_city from public.orders o
  where o.customer_id = uid and o.status = 'entregue' and o.created_at >= starts and o.created_at < ends
  group by o.city_id order by count(*) desc limit 1;

  -- Posição: quantos clientes da cidade pediram mais que a pessoa
  with per as (
    select o.customer_id, count(*) c from public.orders o
    where o.city_id = main_city and o.status = 'entregue' and o.created_at >= starts and o.created_at < ends
    group by o.customer_id)
  select (select c from per where customer_id = uid), count(*) filter (where c > (select c from per where customer_id = uid)), count(*)
    into mine, above, total_customers from per;

  with mine_orders as (
    select o.* from public.orders o
    where o.customer_id = uid and o.status = 'entregue' and o.created_at >= starts and o.created_at < ends),
  local_time as (
    select m.id, m.created_at at time zone 'America/Sao_Paulo' as t from mine_orders m)
  select jsonb_build_object(
    'year', y,
    'orders', n,
    'stores', (select count(distinct store_id) from mine_orders),
    'spent_cents', (select coalesce(sum(total_cents), 0) from mine_orders),
    'saved_cents', (select coalesce(sum(discount_cents + cashback_earn_cents), 0) from mine_orders),
    'items', (select coalesce(sum(i.quantity), 0) from public.order_items i join mine_orders m on m.id = i.order_id),
    'first_order_at', (select min(created_at) from mine_orders),
    'top_store', (select jsonb_build_object('name', s.name, 'cover_url', s.cover_url, 'logo_url', s.logo_url, 'orders', count(*))
      from mine_orders m join public.stores s on s.id = m.store_id
      group by s.id, s.name, s.cover_url, s.logo_url order by count(*) desc, max(m.created_at) desc limit 1),
    'top_item', (select jsonb_build_object('name', i.product_snapshot->>'name', 'quantity', sum(i.quantity))
      from public.order_items i join mine_orders m on m.id = i.order_id
      where coalesce(i.product_snapshot->>'name', '') <> ''
      group by i.product_snapshot->>'name' order by sum(i.quantity) desc limit 1),
    -- 0 = domingo ... 6 = sábado
    'top_weekday', (select extract(dow from t)::int from local_time group by 1 order by count(*) desc limit 1),
    'top_period', (select case when h < 6 then 'madrugada' when h < 12 then 'manha' when h < 18 then 'tarde' else 'noite' end
      from (select extract(hour from t)::int h from local_time) x
      group by 1 order by count(*) desc limit 1),
    'top_month', (select extract(month from t)::int from local_time group by 1 order by count(*) desc limit 1),
    -- Em que fatia dos clientes da cidade a pessoa está (ex.: 10 = entre os 10% que mais pediram)
    'top_percent', case when total_customers >= 5 then greatest(1, ceil((above + 1) * 100.0 / total_customers)::int) end
  ) into result from (select 1) one;

  return result;
end $$;

revoke execute on function public.my_year_review(int) from public, anon;
grant execute on function public.my_year_review(int) to authenticated;

-- Consertos da sexta auditoria (27/12). Nenhuma regra de negócio, de pagamento ou de custo muda.
--
-- 1) Carteira do entregador: "Entregas", "Km rodados" e a lista de entregas contavam pela
--    última alteração do pedido (updated_at). Uma avaliação ou um ajuste depois da entrega
--    jogava pedido antigo para "hoje" e para "esta semana", e o número de entregas não batia
--    com o ganho mostrado ao lado. Agora conta pela hora da entrega (evento 'entregue' em
--    order_events), igual à meta e ao "Hoje" do entregador. Os valores em dinheiro não mudam.
-- 2) Índices nas ligações entre tabelas que as telas mais consultam e que estavam sem índice
--    (itens do pedido, avaliações da loja, endereços do cliente, horários da loja, papéis).
-- 3) Um índice repetido em orders sai.

create or replace function public.partner_wallet(period text default 'semana')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  since timestamptz;
  wk date := app.week_of(now());
begin
  since := case period
    when 'hoje' then app.sp_day(now())::timestamp at time zone 'America/Sao_Paulo'
    when 'mes' then date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
    else wk::timestamp at time zone 'America/Sao_Paulo' end;
  return (
    with done as (
      -- Entregas do período, pela hora em que o pedido foi marcado como entregue
      select o.id, o.number, o.store_id, o.address_snapshot, o.partner_km, o.partner_amount_cents, o.partner_bonus_cents, d.at
      from public.orders o
      cross join lateral (select max(e.at) as at from public.order_events e
                          where e.order_id = o.id and e.status = 'entregue') d
      where o.partner_id = p.id and o.status = 'entregue' and d.at >= since
    )
    select jsonb_build_object(
      'payout_date', wk + 7,
      'balance_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
        where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk),
      'cash_cents', (select coalesce(-sum(w.amount_cents), 0) from public.wallet_entries w
        where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('dinheiro_recebido', 'dinheiro_entregue')),
      'adjustments_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
        where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('vale', 'bonificacao', 'desconto')),
      'earned_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
        where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind = 'entrega'),
      'bonus_cents', (select coalesce(sum(w.amount_cents), 0) from public.wallet_entries w
        where w.owner_type = 'parceiro' and w.owner_id = p.id and w.created_at >= since and w.kind in ('bonus', 'meta')),
      'deliveries', (select count(*) from done),
      'km', (select coalesce(sum(d.partner_km), 0) from done d),
      'week_days', (select jsonb_agg(coalesce(x.total, 0) order by d.n) from generate_series(0, 6) d(n)
        left join (select app.sp_day(w.created_at) - wk as n, sum(w.amount_cents) as total from public.wallet_entries w
                   where w.owner_type = 'parceiro' and w.owner_id = p.id and w.week = wk and w.kind in ('entrega', 'bonus', 'meta') group by 1) x on x.n = d.n),
      'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]') from (
        select d.id, d.number, d.at, s.name as store_name, d.address_snapshot->>'neighborhood' as neighborhood,
               d.partner_km as km, d.partner_amount_cents as amount_cents, d.partner_bonus_cents as bonus_cents
        from done d join public.stores s on s.id = d.store_id
        order by d.at desc limit 15) r)));
end $$;

-- Índices das ligações mais consultadas
create index if not exists order_items_order_id_idx on public.order_items (order_id);
create index if not exists order_items_product_id_idx on public.order_items (product_id);
create index if not exists reviews_store_id_created_at_idx on public.reviews (store_id, created_at desc);
create index if not exists reviews_customer_id_idx on public.reviews (customer_id);
create index if not exists addresses_profile_id_idx on public.addresses (profile_id);
create index if not exists store_hours_store_id_idx on public.store_hours (store_id);
create index if not exists special_hours_store_id_idx on public.special_hours (store_id) where store_id is not null;
create index if not exists user_roles_store_id_idx on public.user_roles (store_id) where store_id is not null;
create index if not exists user_roles_city_id_idx on public.user_roles (city_id) where city_id is not null;
create index if not exists wallet_entries_order_id_idx on public.wallet_entries (order_id) where order_id is not null;
create index if not exists products_category_id_idx on public.products (category_id);
create index if not exists coupons_store_id_idx on public.coupons (store_id) where store_id is not null;
create index if not exists print_jobs_order_id_idx on public.print_jobs (order_id);
create index if not exists support_tickets_order_id_idx on public.support_tickets (order_id) where order_id is not null;
create index if not exists support_tickets_store_id_idx on public.support_tickets (store_id) where store_id is not null;
create index if not exists partner_adjustments_partner_id_idx on public.partner_adjustments (partner_id);
create index if not exists banners_city_id_idx on public.banners (city_id);
create index if not exists profiles_city_id_idx on public.profiles (city_id) where city_id is not null;

-- Índice repetido (igual ao orders_customer_id_created_at_idx)
drop index if exists public.orders_customer_id_created_at_idx1;

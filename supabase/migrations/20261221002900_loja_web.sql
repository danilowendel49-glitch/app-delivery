-- Painel da loja no computador (briefing, seção 7): o que faltava.
-- 1. Até quatro segmentos por loja (Danilo, 21/12): o principal continua em segment_id e até três extras.
-- 2. Relatórios da loja: cancelamentos por motivo, tempos de preparo e de entrega, cupons e notas.
-- 3. Extrato: os pedidos de um período com a parte da loja e quem recebeu, mais devoluções e itens que faltaram.
-- Nada aqui muda dinheiro: as contas do extrato usam a mesma função do repasse (app.order_split).

-- ---------------------------------------------------------------------------
-- 1. Segmentos extras
-- ---------------------------------------------------------------------------
alter table public.stores add column extra_segment_ids uuid[] not null default '{}'
  check (cardinality(extra_segment_ids) <= 3);
comment on column public.stores.extra_segment_ids is
  'Até três segmentos além do principal (segment_id). Todos da cidade da loja, sem repetir.';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

create function app.stores_segments_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.segment_id is null and cardinality(new.extra_segment_ids) > 0 then
    raise exception 'Escolha o segmento principal antes dos outros';
  end if;
  if new.segment_id = any (new.extra_segment_ids) then
    raise exception 'O segmento principal já está escolhido';
  end if;
  if (select count(distinct x) from unnest(new.extra_segment_ids) x) <> cardinality(new.extra_segment_ids) then
    raise exception 'Segmento repetido';
  end if;
  if exists (select 1 from unnest(array_append(new.extra_segment_ids, new.segment_id)) x
             where x is not null and not exists (select 1 from public.segments g where g.id = x and g.city_id = new.city_id)) then
    raise exception 'Segmento de outra cidade';
  end if;
  return new;
end $$;
create trigger stores_segments_check before insert or update of segment_id, extra_segment_ids, city_id on public.stores
  for each row execute function app.stores_segments_check();

-- ---------------------------------------------------------------------------
-- 2. Relatórios da loja
-- ---------------------------------------------------------------------------
create function public.store_report(store uuid, days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(days, 365)));
begin
  if not app.store_can(store, 'numeros') and not app.is_city_staff(app.store_city(store)) then
    raise exception 'Sem acesso a esta loja';
  end if;
  return jsonb_build_object(
    -- quem cancelou e por quê (motivos da lista pronta; sem motivo = "Sem motivo informado")
    'cancellations', (select coalesce(jsonb_agg(t order by t.n desc, t.reason), '[]') from (
        select o.status::text as status, coalesce(nullif(trim(o.cancel_reason), ''), 'Sem motivo informado') as reason, count(*)::int as n
        from public.orders o
        where o.store_id = store and o.created_at >= since
          and o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')
        group by 1, 2) t),
    -- tempos médios em minutos, só de pedidos entregues no período
    'times', (select jsonb_build_object(
        'accept_min', round(avg(extract(epoch from (t.accepted - t.sent)) / 60) filter (where t.accepted > t.sent))::int,
        'prep_min', round(avg(extract(epoch from (t.ready - t.accepted)) / 60) filter (where t.ready > t.accepted))::int,
        'delivery_min', round(avg(extract(epoch from (t.done - t.picked)) / 60) filter (where t.done > t.picked))::int,
        'total_min', round(avg(extract(epoch from (t.done - t.sent)) / 60) filter (where t.done > t.sent))::int,
        'late', count(*) filter (where t.done - t.sent > make_interval(mins => t.prep_minutes + 30))::int,
        'orders', count(*)::int)
      from (select app.status_at(o.id, 'enviado_loja') as sent, app.status_at(o.id, 'aceito') as accepted,
                   app.status_at(o.id, 'pronto') as ready, app.status_at(o.id, 'coletado') as picked,
                   app.status_at(o.id, 'entregue') as done, s.prep_minutes
            from public.orders o join public.stores s on s.id = o.store_id
            where o.store_id = store and o.status = 'entregue' and o.created_at >= since) t),
    -- cupons usados em pedidos entregues: quanto saiu da loja
    'coupons', (select coalesce(jsonb_agg(t order by t.uses desc, t.code), '[]') from (
        select c.code, (c.store_id is not null) as own, count(*)::int as uses,
               coalesce(sum(o.discount_cents), 0)::int as discount_cents,
               coalesce(sum(o.discount_store_cents), 0)::int as store_cents
        from public.orders o join public.coupons c on c.id = o.coupon_id
        where o.store_id = store and o.status = 'entregue' and o.created_at >= since
        group by c.id, c.code, c.store_id) t),
    -- notas do período (1 a 5) e quantas notas baixas ainda estão sem resposta
    'ratings', (select jsonb_build_object(
        'by_star', jsonb_build_array(
          count(*) filter (where r.store_rating = 1), count(*) filter (where r.store_rating = 2),
          count(*) filter (where r.store_rating = 3), count(*) filter (where r.store_rating = 4),
          count(*) filter (where r.store_rating = 5)),
        'low_unanswered', count(*) filter (where r.store_rating <= 2 and r.store_reply is null))
      from public.reviews r where r.store_id = store and r.store_rating is not null and r.created_at >= since));
end $$;
revoke all on function public.store_report(uuid, integer) from public, anon;
grant execute on function public.store_report(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Extrato da loja
-- ---------------------------------------------------------------------------
-- Pedidos entregues entre p_from e p_to (dias de Brasília), com a parte da loja pela mesma conta do
-- repasse e quem ficou com o dinheiro do cliente. Mais devoluções, itens que faltaram e a taxa de
-- "não atendido" do período. Período de no máximo 62 dias.
create function public.store_statement(store uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.store_can(store, 'repasses') and not app.is_city_staff(app.store_city(store)) then
    raise exception 'Sem acesso a esta loja';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Escolha um período de até 62 dias';
  end if;
  return jsonb_build_object(
    'orders', (select coalesce(jsonb_agg(t order by t.day, t.number), '[]') from (
        select o.id, o.number, x.day, o.type, o.payment_method, o.source, o.subtotal_cents, o.delivery_fee_cents,
               o.discount_cents, o.total_cents, o.commission_cents, o.discount_store_cents, o.free_delivery_store_cents,
               (app.order_split(o)->>'store_cents')::int as store_cents,
               case when o.payment_method in ('pix_online', 'cartao_online') then 'operacao'
                    when o.payment_method in ('cartao_entrega', 'pix_loja') or o.type = 'retirada' then 'loja'
                    else 'entregador' end as received_by
        from public.orders o
        cross join lateral (select app.sp_day(app.status_at(o.id, 'entregue')) as day) x
        where o.store_id = store and o.status = 'entregue' and x.day between p_from and p_to
          -- só olha pedidos que podem ter terminado no período
          and o.created_at >= (p_from - 2)::timestamp at time zone 'America/Sao_Paulo') t),
    'issues', (select coalesce(jsonb_agg(t order by t.created_at), '[]') from (
        select i.id, o.number, i.resolution, i.items, i.refund_cents, i.store_charge_cents, i.created_at
        from public.order_issues i join public.orders o on o.id = i.order_id
        where i.store_id = store and app.sp_day(i.created_at) between p_from and p_to) t),
    'refunds', (select coalesce(jsonb_agg(t order by t.created_at), '[]') from (
        select r.id, o.number, r.amount_cents, r.reason, r.status, r.created_at, (r.issue_id is not null) as item_only
        from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
        where o.store_id = store and app.sp_day(r.created_at) between p_from and p_to) t),
    'unattended', (select coalesce(jsonb_agg(t order by t.number), '[]') from (
        select o.number, o.unattended_fee_cents as fee_cents
        from public.orders o
        where o.store_id = store and o.status = 'cancelado_loja' and o.unattended_fee_cents > 0
          and app.sp_day(app.status_at(o.id, 'cancelado_loja')) between p_from and p_to) t));
end $$;
revoke all on function public.store_statement(uuid, date, date) from public, anon;
grant execute on function public.store_statement(uuid, date, date) to authenticated;

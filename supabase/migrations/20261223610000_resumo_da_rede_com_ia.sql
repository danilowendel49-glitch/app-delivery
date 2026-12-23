-- Resumo da semana da rede escrito pela IA: na Visão geral da rede, o botão "Escrever o resumo da semana"
-- pede à inteligência artificial um texto curto comparando as cidades. A IA NÃO muda nada: só escreve.
-- O que vai para ela é montado aqui: números por cidade dos últimos 7 dias contra os 7 anteriores.
-- Só nomes de cidades e números; nenhum nome de pessoa. Só a conta da rede lê, e a rede liga ou desliga.

alter table public.network_settings add column ai_report_enabled boolean not null default false;

-- O uso da rede não pertence a uma cidade
alter table public.ai_usage alter column city_id drop not null;
alter table public.ai_usage drop constraint ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('copiloto', 'avaliacao', 'resumo', 'resumo_rede'));

create function public.network_ai_report()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede' using errcode = '42501'; end if;
  return (select s.ai_report_enabled from public.network_settings s);
end $$;

create function public.network_set_ai_report(enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede' using errcode = '42501'; end if;
  update public.network_settings set ai_report_enabled = coalesce(enabled, false), updated_at = now(), updated_by = (select auth.uid()) where id;
end $$;

create function public.network_week_ai_context()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  from_ts timestamptz := (app.sp_day(now()) - 6)::timestamp at time zone 'America/Sao_Paulo';
  prev_from timestamptz := (app.sp_day(now()) - 13)::timestamp at time zone 'America/Sao_Paulo';
  prev_to timestamptz;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede' using errcode = '42501'; end if;
  if not (select s.ai_report_enabled from public.network_settings s) then
    return jsonb_build_object('error', 'O resumo da semana com inteligência artificial está desligado na rede.', 'code', 'desligado');
  end if;
  if (select count(*) from public.ai_usage u where u.kind = 'resumo_rede' and u.created_at > now() - interval '24 hours') >= 20 then
    return jsonb_build_object('error', 'O resumo já foi pedido muitas vezes hoje. Tente de novo amanhã.', 'code', 'limite');
  end if;
  -- Semana anterior até o mesmo ponto, para comparar igual com igual
  prev_to := prev_from + (now() - from_ts);

  return jsonb_build_object('cities', (select coalesce(jsonb_agg(x order by x.sold_cents desc, x.name), '[]'::jsonb) from (
    select c.name, c.status,
      coalesce(cur.sold, 0) as sold_cents, coalesce(prev.sold, 0) as sold_prev_cents,
      coalesce(cur.orders, 0) as orders, coalesce(prev.orders, 0) as orders_prev,
      coalesce(cur.commission, 0) as commission_cents, coalesce(cur.cancelled, 0) as cancelled,
      (select count(*) from public.stores s where s.city_id = c.id and s.status = 'ativa') as stores_active,
      (select count(distinct o.store_id) from public.orders o where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= from_ts) as stores_selling,
      (select count(*) from public.partners p where p.city_id = c.id and p.status = 'aprovado') as partners_approved,
      (select count(distinct o.partner_id) from public.orders o where o.city_id = c.id and o.status = 'entregue' and o.created_at >= from_ts) as partners_delivering,
      (select round(avg(r.store_rating)::numeric, 1) from public.reviews r where r.city_id = c.id and not r.hidden and r.store_rating is not null and r.created_at >= from_ts) as rating,
      (select count(*) from public.reviews r where r.city_id = c.id and not r.hidden and r.store_rating <= 2 and r.created_at >= from_ts) as low_ratings,
      (select count(*) from public.support_tickets t where t.city_id = c.id and t.status = 'aberto') as open_tickets,
      (select round(avg(extract(epoch from app.status_at(o.id, 'entregue') - o.created_at) / 60)) from public.orders o
        where o.city_id = c.id and o.status = 'entregue' and o.type = 'entrega' and o.created_at >= from_ts) as avg_delivery_min
    from public.cities c
    left join lateral (
      select sum(o.total_cents) filter (where app.is_sale(o.status)) as sold, count(*) filter (where app.is_sale(o.status)) as orders,
             sum(o.commission_cents) filter (where app.is_sale(o.status)) as commission,
             count(*) filter (where o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado')) as cancelled
      from public.orders o where o.city_id = c.id and o.created_at >= from_ts) cur on true
    left join lateral (
      select sum(o.total_cents) as sold, count(*) as orders
      from public.orders o where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= prev_from and o.created_at < prev_to) prev on true
  ) x));
end $$;

revoke all on function public.network_ai_report(), public.network_set_ai_report(boolean), public.network_week_ai_context() from public, anon;
grant execute on function public.network_ai_report(), public.network_set_ai_report(boolean), public.network_week_ai_context() to authenticated;

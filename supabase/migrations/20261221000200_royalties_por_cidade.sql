-- Royalties por cidade (Danilo, 20/12): a regra ainda vai ser configurada, mas a previsão é 1% do valor
-- vendido, por cidade, com vencimento todo dia 10. Por isso os dois números ficam editáveis pela rede:
-- cities.rules.royalty_bp (padrão 100 = 1%) e cities.rules.royalty_due_day (padrão 10).
-- Os royalties de um mês vencem no dia escolhido do mês seguinte. Valor vendido = total dos pedidos
-- que contam como venda (o mesmo "Vendido" do painel da rede). Aqui é só a conta: ainda não há cobrança
-- nem baixa de pagamento.

create function app.cities_royalty_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  bp numeric;
  due numeric;
begin
  if (new.rules->>'royalty_bp') is distinct from (old.rules->>'royalty_bp')
     or (new.rules->>'royalty_due_day') is distinct from (old.rules->>'royalty_due_day') then
    if not app.is_server() and not app.is_network_admin() then
      raise exception 'Só a rede altera os royalties da cidade';
    end if;
    bp := coalesce((new.rules->>'royalty_bp')::numeric, 100);
    due := coalesce((new.rules->>'royalty_due_day')::numeric, 10);
    if bp <> trunc(bp) or bp < 0 or bp > 10000 then
      raise exception 'Percentual de royalties inválido';
    end if;
    if due <> trunc(due) or due < 1 or due > 28 then
      raise exception 'Dia de vencimento dos royalties deve ficar entre 1 e 28';
    end if;
  end if;
  return new;
end $$;
create trigger cities_royalty_guard before update on public.cities
  for each row execute function app.cities_royalty_guard();

-- Uma linha por cidade: percentual, vencimento, mês passado (fechado) e mês atual (em andamento).
create function public.network_royalties()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := 'America/Sao_Paulo';
  this_month date := date_trunc('month', now() at time zone 'America/Sao_Paulo')::date;
  month_start timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  prev_start timestamptz := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month') at time zone 'America/Sao_Paulo';
  result jsonb;
begin
  if not app.is_network_admin() then raise exception 'Só a conta da rede acessa o painel da rede'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'city_id', x.id, 'royalty_bp', x.bp, 'due_day', x.due_day,
      'prev_month', to_char(this_month - interval '1 month', 'YYYY-MM'),
      'prev_sold_cents', x.prev_sold,
      'prev_royalty_cents', round(x.prev_sold * x.bp / 10000.0)::bigint,
      'prev_due_date', this_month + (x.due_day - 1),
      'month', to_char(this_month, 'YYYY-MM'),
      'sold_cents', x.sold,
      'royalty_cents', round(x.sold * x.bp / 10000.0)::bigint,
      'due_date', (this_month + interval '1 month')::date + (x.due_day - 1)
    ) order by x.name), '[]') into result
  from (
    select c.id, c.name,
      app.city_rule(c.id, 'royalty_bp', 100)::int as bp,
      app.city_rule(c.id, 'royalty_due_day', 10)::int as due_day,
      (select coalesce(sum(o.total_cents), 0) from public.orders o
        where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= prev_start and o.created_at < month_start) as prev_sold,
      (select coalesce(sum(o.total_cents), 0) from public.orders o
        where o.city_id = c.id and app.is_sale(o.status) and o.created_at >= month_start) as sold
    from public.cities c
  ) x;
  return result;
end $$;
revoke all on function public.network_royalties() from public, anon;
grant execute on function public.network_royalties() to authenticated;

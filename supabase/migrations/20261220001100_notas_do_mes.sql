-- Notas do mês (etapa 1 do Emissor de NFS-e): o app soma a comissão do mês de cada loja e gera
-- o arquivo que o emissor atual lê no lugar do relatório de repasse. A emissão continua fora do app.
-- Aqui só fica a marcação de "já emitida", feita pelo franqueado.
create table public.store_invoice_marks (
  store_id uuid not null references public.stores (id) on delete cascade,
  month date not null check (month = date_trunc('month', month)::date),
  city_id uuid not null references public.cities (id),
  issued_at timestamptz not null default now(),
  marked_by uuid references public.profiles (id),
  primary key (store_id, month)
);
alter table public.store_invoice_marks enable row level security;
create policy store_invoice_marks_select on public.store_invoice_marks for select to authenticated
  using (app.is_city_staff(city_id) or app.can_manage_store(store_id));
revoke all on public.store_invoice_marks from anon, authenticated;
grant select on public.store_invoice_marks to authenticated;

-- Comissão do mês por loja: pedidos entregues no mês (pelo dia da entrega)
create function public.city_invoices_month(city uuid, month date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  m date := date_trunc('month', coalesce(month, app.sp_day(now())))::date;
  m_end date := (m + interval '1 month' - interval '1 day')::date;
begin
  perform app.require_city_staff(city);
  return jsonb_build_object(
    'month', m,
    'month_end', m_end,
    'this_month', date_trunc('month', app.sp_day(now()))::date,
    'can_mark', app.is_city_admin(city),
    'city_name', (select c.name from public.cities c where c.id = city),
    'stores', (select coalesce(jsonb_agg(x order by x.name), '[]') from (
      select s.id, s.name, count(o.id)::int as orders,
             coalesce(sum(o.subtotal_cents), 0)::int as sales_cents,
             coalesce(sum(o.commission_cents), 0)::int as commission_cents,
             (select k.issued_at from public.store_invoice_marks k where k.store_id = s.id and k.month = m) as issued_at
      from public.stores s
      left join public.orders o on o.store_id = s.id and o.status = 'entregue'
        and app.sp_day(app.status_at(o.id, 'entregue')) between m and m_end
      where s.city_id = city
      group by s.id, s.name
      having count(o.id) > 0 or exists (select 1 from public.store_invoice_marks k where k.store_id = s.id and k.month = m)) x));
end $$;

create function public.city_mark_invoice(store uuid, month date, issued boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
  m date := date_trunc('month', month)::date;
begin
  select s.city_id into c from public.stores s where s.id = store;
  perform app.require_city_admin(c);
  if issued then
    insert into public.store_invoice_marks (store_id, month, city_id, marked_by) values (store, m, c, (select auth.uid()))
    on conflict on constraint store_invoice_marks_pkey do nothing;
  else
    delete from public.store_invoice_marks k where k.store_id = store and k.month = m;
  end if;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (c, (select auth.uid()), 'store_invoice_marks', store::text, case when issued then 'nota_emitida' else 'nota_desmarcada' end,
          jsonb_build_object('month', m));
end $$;

revoke execute on function public.city_invoices_month(uuid, date) from public, anon;
grant execute on function public.city_invoices_month(uuid, date) to authenticated;
revoke execute on function public.city_mark_invoice(uuid, date, boolean) from public, anon;
grant execute on function public.city_mark_invoice(uuid, date, boolean) to authenticated;

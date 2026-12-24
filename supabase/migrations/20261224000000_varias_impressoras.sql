-- Várias impressoras na mesma loja (caixa, cozinha, bar, quem cuida do app).
-- Cada loja cadastra as suas impressoras ("estações"). Cada uma pode imprimir:
--   * completa: a comanda inteira, com preço, pagamento e endereço (caixa, balcão, quem cuida do app);
--   * producao: só os itens das categorias escolhidas, sem preço, letra grande (cozinha, bar, chapa).
-- Quando o pedido é aceito, o banco cria um trabalho de impressão para cada estação ligada.
-- Loja sem estação cadastrada continua como antes: um trabalho só, para a impressora de sempre.
-- Se o pedido for cancelado depois de aceito, a cozinha recebe um aviso "CANCELADO" impresso.

create table public.store_printers (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  mode text not null default 'producao' check (mode in ('completa', 'producao')),
  -- Só vale para "producao". Vazio = todos os itens do pedido.
  category_ids uuid[] not null default '{}',
  copies smallint not null default 1 check (copies between 1 and 3),
  order_types public.order_type[] not null default '{entrega,retirada}' check (cardinality(order_types) between 1 and 2),
  print_cancel boolean not null default true,
  active boolean not null default true,
  position integer not null default 0,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (store_id, name)
);
create index on public.store_printers (store_id, position);
alter table public.store_printers enable row level security;
alter table public.store_printers force row level security;

create policy store_printers_select on public.store_printers for select to authenticated
  using (app.store_can(store_id, 'pedidos') or app.store_can(store_id, 'dados') or app.is_city_staff(city_id));
create policy store_printers_write on public.store_printers for all to authenticated
  using (app.can_edit_store(store_id, 'dados'))
  with check (app.can_edit_store(store_id, 'dados'));

-- Cidade vem da loja; categorias precisam ser da própria loja; no máximo 8 impressoras por loja
create or replace function app.store_printers_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.store_id <> old.store_id then
    raise exception 'A impressora não muda de loja';
  end if;
  new.city_id := app.store_city(new.store_id);
  new.name := trim(new.name);
  new.category_ids := coalesce((select array_agg(distinct c) from unnest(new.category_ids) c), '{}');
  if new.mode = 'completa' then new.category_ids := '{}'; end if;
  if exists (select 1 from unnest(new.category_ids) c
             where not exists (select 1 from public.menu_categories m where m.id = c and m.store_id = new.store_id)) then
    raise exception 'Escolha só categorias do cardápio desta loja';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.store_printers p where p.store_id = new.store_id) >= 8 then
    raise exception 'Uma loja pode ter no máximo 8 impressoras';
  end if;
  return new;
end $$;
create trigger store_printers_guard before insert or update on public.store_printers
  for each row execute function app.store_printers_guard();

-- ---------------------------------------------------------------------------
-- Fila de impressão: agora sabe para qual impressora vai e quais itens leva
-- ---------------------------------------------------------------------------
alter table public.print_jobs
  add column printer_id uuid references public.store_printers (id) on delete cascade,
  -- Itens do pedido que saem nesta impressora (null = o pedido inteiro)
  add column item_ids uuid[],
  add column copies smallint not null default 1 check (copies between 1 and 3);
alter table public.print_jobs drop constraint print_jobs_reason_check;
alter table public.print_jobs add constraint print_jobs_reason_check check (reason in ('aceito', 'reimpressao', 'cancelado'));
create index on public.print_jobs (printer_id, created_at) where printed_at is null;

-- O guarda antigo passa a proteger também a impressora e os itens
create or replace function app.print_jobs_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.order_id <> old.order_id or new.store_id <> old.store_id or new.city_id <> old.city_id or new.reason <> old.reason
     or new.printer_id is distinct from old.printer_id or new.item_ids is distinct from old.item_ids or new.copies <> old.copies then
    raise exception 'Só dá para marcar como impresso';
  end if;
  return new;
end $$;

-- Itens do pedido que vão para uma estação de produção (pelas categorias escolhidas)
create or replace function app.station_items(o uuid, station public.store_printers)
returns uuid[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(oi.id order by oi.id), '{}')
  from public.order_items oi
  left join public.products p on p.id = oi.product_id
  where oi.order_id = o
    and (cardinality(station.category_ids) = 0 or p.category_id = any (station.category_ids));
$$;

-- Distribui cada trabalho de impressão entre as estações da loja.
-- Roda com os direitos de quem inseriu: pela loja (reimpressão), cada linha nova passa pelas regras de acesso;
-- pelas funções do banco (aceite, faltou item), entra como sempre entrou.
create or replace function app.print_jobs_route()
returns trigger language plpgsql set search_path = '' as $$
declare
  st public.store_printers;
  otype public.order_type;
  items uuid[];
  made integer := 0;
begin
  if new.printer_id is not null then
    select * into st from public.store_printers where id = new.printer_id;
    if not found or st.store_id <> new.store_id then
      raise exception 'Impressora não encontrada nesta loja';
    end if;
    if new.item_ids is null and st.mode = 'producao' then
      new.item_ids := app.station_items(new.order_id, st);
      if cardinality(new.item_ids) = 0 then
        raise exception 'Este pedido não tem itens para a impressora %', st.name;
      end if;
    end if;
    if new.reason <> 'cancelado' then new.copies := st.copies; end if;
    return new;
  end if;

  if not exists (select 1 from public.store_printers p where p.store_id = new.store_id and p.active) then
    return new; -- loja sem estações: um trabalho só, como antes
  end if;

  select o.type into otype from public.orders o where o.id = new.order_id;
  for st in select * from public.store_printers p
            where p.store_id = new.store_id and p.active and otype = any (p.order_types)
            order by p.position, p.created_at loop
    if st.mode = 'producao' then
      items := app.station_items(new.order_id, st);
      continue when cardinality(items) = 0; -- nada desta estação neste pedido
    else
      items := null;
    end if;
    insert into public.print_jobs (city_id, store_id, order_id, reason, printer_id, item_ids, copies)
    values (new.city_id, new.store_id, new.order_id, new.reason, st.id, items, st.copies);
    made := made + 1;
  end loop;

  if made = 0 then
    return new; -- nenhuma estação pegou o pedido: vai para a impressora de sempre, para não sumir
  end if;
  return null;
end $$;
create trigger print_jobs_route before insert on public.print_jobs
  for each row execute function app.print_jobs_route();

-- Pedido cancelado depois de aceito: as estações que já receberam o pedido imprimem "CANCELADO"
create or replace function app.print_cancel_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.print_jobs (city_id, store_id, order_id, reason, printer_id, item_ids, copies)
  select distinct on (j.printer_id) new.city_id, new.store_id, new.id, 'cancelado', j.printer_id, j.item_ids, 1
  from public.print_jobs j
  join public.store_printers p on p.id = j.printer_id
  where j.order_id = new.id and j.reason in ('aceito', 'reimpressao') and p.active and p.print_cancel
  order by j.printer_id, j.created_at desc;
  return new;
end $$;
create trigger print_cancel_notice after update of status on public.orders
  for each row
  when (old.status in ('aceito', 'em_preparo', 'pronto')
        and new.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema'))
  execute function app.print_cancel_notice();

-- O aparelho que imprime avisa que está ligado (o painel mostra "conectada há 1 min")
create or replace function public.printer_heartbeat(printer_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.store_printers p set last_seen_at = now()
  where p.id = any (printer_ids) and app.store_can(p.store_id, 'pedidos');
end $$;
revoke all on function public.printer_heartbeat(uuid[]) from public, anon;
grant execute on function public.printer_heartbeat(uuid[]) to authenticated;

revoke all on function app.station_items(uuid, public.store_printers), app.print_jobs_route(), app.print_cancel_notice(), app.store_printers_guard() from public;
grant execute on function app.station_items(uuid, public.store_printers) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.store_printers;
  end if;
end $$;

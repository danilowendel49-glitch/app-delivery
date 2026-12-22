-- Lote 7 da conferência final: o que faltava no painel da cidade (inventário do Mais Delivery, docs/09).
--
-- 1. Avisos da central para as lojas, com "Li e concordo" (store_notices e store_notice_reads).
-- 2. Feriado com tipo de bloqueio, aplicado no pedido novo (holidays.block).
-- 3. Ordem das lojas no app (stores.app_position), definida pela cidade.
-- 4. Colunas escondidas no kanban da loja (stores.kanban_hidden), definidas pela cidade.
-- 5. Ações em massa nas lojas: abrir, fechar, ativar e pausar várias de uma vez.
-- 6. Copiar loja (dados, horários e cardápio) para a mesma cidade ou outra.
-- 7. Extrato geral da fidelidade da cidade (créditos e débitos de cashback e indicação dos clientes).
-- 8. Link do grupo de WhatsApp da cidade (cities.rules.whatsapp_group_url), mostrado no app do cliente.
-- Nenhuma regra de dinheiro muda aqui.

-- ---------------------------------------------------------------------------
-- 1. Avisos para as lojas
-- ---------------------------------------------------------------------------
create table public.store_notices (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  title text not null check (length(btrim(title)) between 1 and 120),
  body text not null check (length(btrim(body)) between 1 and 4000),
  must_accept boolean not null default true,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.store_notices is
  'Aviso da central para as lojas da cidade. Com must_accept, a loja só segue depois de clicar em "Li e concordo".';
create index store_notices_city_idx on public.store_notices (city_id, created_at desc);

create table public.store_notice_reads (
  notice_id uuid not null references public.store_notices (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  read_by uuid not null references public.profiles (id),
  read_at timestamptz not null default now(),
  primary key (notice_id, store_id)
);
comment on table public.store_notice_reads is 'Quem da loja leu (e aceitou) cada aviso, e quando.';
create index store_notice_reads_store_idx on public.store_notice_reads (store_id);

alter table public.store_notices enable row level security;
alter table public.store_notice_reads enable row level security;
-- Leitura e escrita só pelas funções abaixo
revoke all on public.store_notices, public.store_notice_reads from anon, authenticated;

create function public.city_save_notice(city uuid, title text, body text, must_accept boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  nid uuid;
begin
  if not app.is_city_staff(city) then
    raise exception 'Só a central da cidade manda avisos para as lojas';
  end if;
  insert into public.store_notices (city_id, title, body, must_accept, created_by)
  values (city, btrim(city_save_notice.title), btrim(city_save_notice.body), coalesce(city_save_notice.must_accept, true), (select auth.uid()))
  returning id into nid;
  return nid;
end $$;

create function public.city_archive_notice(notice_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  select n.city_id into c from public.store_notices n where n.id = notice_id;
  if c is null or not app.is_city_staff(c) then
    raise exception 'Aviso não encontrado';
  end if;
  update public.store_notices set archived_at = coalesce(archived_at, now()) where id = notice_id;
end $$;

-- Lista da central: cada aviso com quem já leu e quem falta (lojas ativas ou pausadas da cidade).
create function public.city_notices(city uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then
    raise exception 'Sem acesso a esta cidade';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', n.id, 'title', n.title, 'body', n.body, 'must_accept', n.must_accept,
      'created_at', n.created_at, 'archived_at', n.archived_at,
      'read', (select coalesce(jsonb_agg(jsonb_build_object('store_id', s.id, 'name', s.name, 'read_at', r.read_at,
                 'by', coalesce(p.full_name, 'Equipe da loja')) order by r.read_at), '[]')
               from public.store_notice_reads r join public.stores s on s.id = r.store_id
               left join public.profiles p on p.id = r.read_by
               where r.notice_id = n.id),
      'missing', (select coalesce(jsonb_agg(jsonb_build_object('store_id', s.id, 'name', s.name) order by s.name), '[]')
                  from public.stores s
                  where s.city_id = n.city_id and s.status in ('ativa', 'pausada')
                    and not exists (select 1 from public.store_notice_reads r where r.notice_id = n.id and r.store_id = s.id))
    ) order by n.created_at desc)
    from public.store_notices n where n.city_id = city
  ), '[]');
end $$;

-- Avisos que a loja ainda não leu (não arquivados). O painel e o app da loja mostram em janela.
create function public.store_pending_notices(store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_store_staff(store) then
    raise exception 'Loja não encontrada';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'must_accept', n.must_accept,
      'created_at', n.created_at) order by n.created_at)
    from public.store_notices n join public.stores s on s.city_id = n.city_id and s.id = store
    where n.archived_at is null
      and not exists (select 1 from public.store_notice_reads r where r.notice_id = n.id and r.store_id = store)
  ), '[]');
end $$;

create function public.store_accept_notice(notice_id uuid, store uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_store_staff(store) then
    raise exception 'Loja não encontrada';
  end if;
  if not exists (select 1 from public.store_notices n join public.stores s on s.city_id = n.city_id
                 where n.id = notice_id and s.id = store) then
    raise exception 'Aviso não encontrado';
  end if;
  insert into public.store_notice_reads (notice_id, store_id, read_by)
  values (notice_id, store, (select auth.uid()))
  on conflict do nothing;
end $$;

revoke all on function public.city_save_notice(uuid, text, text, boolean), public.city_archive_notice(uuid),
  public.city_notices(uuid), public.store_pending_notices(uuid), public.store_accept_notice(uuid, uuid) from public, anon;
grant execute on function public.city_save_notice(uuid, text, text, boolean), public.city_archive_notice(uuid),
  public.city_notices(uuid), public.store_pending_notices(uuid), public.store_accept_notice(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Feriado com tipo de bloqueio (como no Mais Delivery)
--   liberado        a loja abre normalmente (só aparece na lista)
--   entregador_app  sem entregadores do app: só retirada e lojas com motoboy próprio
--   entregador_loja sem motoboy da loja: as lojas com motoboy próprio não fazem entrega
--   todos           nenhuma entrega na cidade: só retirada no balcão
-- ---------------------------------------------------------------------------
alter table public.holidays add column block text not null default 'liberado'
  check (block in ('liberado', 'entregador_app', 'entregador_loja', 'todos'));
comment on column public.holidays.block is
  'O que o feriado bloqueia: liberado, entregador_app (entregadores do app), entregador_loja (motoboy da loja) ou todos (nenhuma entrega).';

-- Por que um pedido não pode ser feito por causa do feriado (null = pode). Vale para o dia da entrega
-- (o dia agendado, ou hoje), no fuso da cidade.
create function app.holiday_block_error(p_store uuid, p_type public.order_type, p_at timestamptz default now())
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_type <> 'entrega' then null
    when h.block = 'todos' then format('Feriado (%s): hoje não tem entrega na cidade. Dá para pedir para retirar na loja.', h.name)
    when h.block = 'entregador_app' and not s.own_delivery then format('Feriado (%s): hoje esta loja não faz entrega. Dá para pedir para retirar na loja.', h.name)
    when h.block = 'entregador_loja' and s.own_delivery then format('Feriado (%s): hoje esta loja não faz entrega. Dá para pedir para retirar na loja.', h.name)
  end
  from public.stores s
  join public.cities c on c.id = s.city_id
  join public.holidays h on h.city_id = s.city_id and h.day = (p_at at time zone c.time_zone)::date
  where s.id = p_store;
$$;
revoke all on function app.holiday_block_error(uuid, public.order_type, timestamptz) from public, anon, authenticated;

create function app.orders_holiday_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  err text;
begin
  -- Carga de dados pelo servidor (sem pessoa logada) não passa pela regra
  if (select auth.uid()) is null then
    return new;
  end if;
  err := app.holiday_block_error(new.store_id, new.type, coalesce(new.scheduled_for, now()));
  if err is not null then
    raise exception '%', err;
  end if;
  return new;
end $$;
create trigger orders_holiday_guard before insert on public.orders
  for each row execute function app.orders_holiday_guard();
revoke all on function app.orders_holiday_guard() from public, anon, authenticated;

-- O que o app do cliente precisa saber da cidade: feriado de hoje com bloqueio e link do grupo de WhatsApp.
create function public.city_app_info(city uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'holiday', (select jsonb_build_object('name', h.name, 'block', h.block) from public.holidays h
                where h.city_id = c.id and h.day = (now() at time zone c.time_zone)::date and h.block <> 'liberado'),
    'whatsapp_group_url', nullif(c.rules ->> 'whatsapp_group_url', ''))
  from public.cities c where c.id = city;
$$;
revoke all on function public.city_app_info(uuid) from public;
grant execute on function public.city_app_info(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3 e 4. Ordem no app e colunas escondidas no kanban (só a cidade altera)
-- ---------------------------------------------------------------------------
alter table public.stores add column app_position integer;
comment on column public.stores.app_position is
  'Ordem da loja na lista do app (menor primeiro). Sem número, vem depois, por nome. Só a cidade altera.';
alter table public.stores add column kanban_hidden text[] not null default '{}'
  check (kanban_hidden <@ array['pronto', 'rota', 'feito']::text[]);
comment on column public.stores.kanban_hidden is
  'Colunas do kanban que a loja não vê (pronto, rota, feito). Novos e Em preparo sempre aparecem. Só a cidade altera.';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

create function app.stores_city_settings_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_server() and not app.is_city_staff(old.city_id) and (
       new.app_position is distinct from old.app_position or new.kanban_hidden is distinct from old.kanban_hidden) then
    raise exception 'A ordem da loja no app e as colunas do kanban só a cidade altera';
  end if;
  return new;
end $$;
create trigger stores_city_settings_guard before update of app_position, kanban_hidden on public.stores
  for each row execute function app.stores_city_settings_guard();
revoke all on function app.stores_city_settings_guard() from public, anon, authenticated;

-- Grava a ordem de uma vez: a lista na ordem em que devem aparecer. Lojas fora da lista ficam sem número.
create function public.city_set_store_order(city uuid, store_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_city_staff(city) then
    raise exception 'Só a central da cidade ordena as lojas';
  end if;
  if exists (select 1 from unnest(store_ids) x where not exists (select 1 from public.stores s where s.id = x and s.city_id = city)) then
    raise exception 'Loja de outra cidade na lista';
  end if;
  update public.stores s set app_position = null where s.city_id = city and s.app_position is not null and s.id <> all (store_ids);
  update public.stores s set app_position = o.pos
  from unnest(store_ids) with ordinality as o(id, pos)
  where s.id = o.id and s.app_position is distinct from o.pos::int;
end $$;
revoke all on function public.city_set_store_order(uuid, uuid[]) from public, anon;
grant execute on function public.city_set_store_order(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Ações em massa nas lojas da cidade
--   abrir / fechar   liga ou desliga "aberta" (o horário continua valendo)
--   ativar / pausar  muda a situação (só o franqueado; loja em análise ou bloqueada não muda por aqui)
-- ---------------------------------------------------------------------------
create function public.city_bulk_stores(city uuid, store_ids uuid[], action text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if not app.is_city_staff(city) then
    raise exception 'Sem acesso a esta cidade';
  end if;
  if action in ('ativar', 'pausar') and not app.is_city_admin(city) then
    raise exception 'Só o franqueado ativa ou pausa lojas';
  end if;
  if coalesce(array_length(store_ids, 1), 0) = 0 then
    return 0;
  end if;
  if action = 'abrir' then
    update public.stores s set is_open = true where s.city_id = city and s.id = any (store_ids) and s.status = 'ativa' and not s.is_open;
  elsif action = 'fechar' then
    update public.stores s set is_open = false where s.city_id = city and s.id = any (store_ids) and s.is_open;
  elsif action = 'ativar' then
    update public.stores s set status = 'ativa' where s.city_id = city and s.id = any (store_ids) and s.status = 'pausada';
  elsif action = 'pausar' then
    update public.stores s set status = 'pausada', is_open = false where s.city_id = city and s.id = any (store_ids) and s.status = 'ativa';
  else
    raise exception 'Ação desconhecida';
  end if;
  get diagnostics n = row_count;
  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (city, (select auth.uid()), 'stores', null, 'lojas_em_massa', jsonb_build_object('action', action, 'stores', store_ids, 'changed', n));
  return n;
end $$;
revoke all on function public.city_bulk_stores(uuid, uuid[], text) from public, anon;
grant execute on function public.city_bulk_stores(uuid, uuid[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Copiar loja para esta cidade ou outra
-- Copia dados, horários, categorias, produtos com opções e combos. Não copia dono, equipe, chave Pix,
-- documento, conta de pagamento, avaliações, pedidos nem dinheiro. A cópia nasce "Em análise" e fechada.
-- Segmentos são procurados pelo nome na cidade de destino.
-- ---------------------------------------------------------------------------
create function public.city_copy_store(store uuid, target_city uuid, new_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  src public.stores;
  j jsonb;
  new_id uuid := gen_random_uuid();
  seg uuid;
  extra uuid[];
begin
  select * into src from public.stores s where s.id = store;
  if src.id is null or not app.is_city_admin(src.city_id) or not app.is_city_admin(target_city) then
    raise exception 'Só o franqueado das duas cidades (ou a rede) copia a loja';
  end if;

  if target_city = src.city_id then
    seg := src.segment_id;
    extra := src.extra_segment_ids;
  else
    select g2.id into seg from public.segments g join public.segments g2 on g2.city_id = target_city and g2.name = g.name
    where g.id = src.segment_id;
    select coalesce(array_agg(g2.id), '{}') into extra
    from public.segments g join public.segments g2 on g2.city_id = target_city and g2.name = g.name
    where g.id = any (src.extra_segment_ids);
  end if;

  j := to_jsonb(src) || jsonb_build_object(
    'id', new_id, 'city_id', target_city,
    'name', coalesce(nullif(btrim(new_name), ''), src.name || case when target_city = src.city_id then ' (cópia)' else '' end),
    'segment_id', seg, 'extra_segment_ids', to_jsonb(extra),
    'status', 'em_analise', 'is_open', false, 'paused_until', null, 'rating', null, 'created_at', now(),
    'document', null, 'pix_key', null, 'gateway_account_id', null, 'review_note', null, 'app_position', null);
  if j ? 'billing_block_prev' then
    j := j || jsonb_build_object('billing_block_prev', null);
  end if;
  perform app.as_server();
  insert into public.stores select * from jsonb_populate_record(null::public.stores, j);

  insert into public.store_hours (store_id, weekday, opens_at, closes_at)
  select new_id, h.weekday, h.opens_at, h.closes_at from public.store_hours h where h.store_id = src.id;

  create temp table _cat on commit drop as
    select c.id as old_id, gen_random_uuid() as nid from public.menu_categories c where c.store_id = src.id;
  insert into public.menu_categories
  select (jsonb_populate_record(null::public.menu_categories,
    to_jsonb(c) || jsonb_build_object('id', m.nid, 'store_id', new_id))).*
  from public.menu_categories c join _cat m on m.old_id = c.id;

  create temp table _prod on commit drop as
    select p.id as old_id, gen_random_uuid() as nid from public.products p where p.store_id = src.id;
  insert into public.products
  select (jsonb_populate_record(null::public.products,
    to_jsonb(p) || jsonb_build_object('id', m.nid, 'store_id', new_id,
      'category_id', (select c.nid from _cat c where c.old_id = p.category_id)))).*
  from public.products p join _prod m on m.old_id = p.id;

  create temp table _grp on commit drop as
    select g.id as old_id, gen_random_uuid() as nid from public.option_groups g join _prod m on m.old_id = g.product_id;
  insert into public.option_groups
  select (jsonb_populate_record(null::public.option_groups,
    to_jsonb(g) || jsonb_build_object('id', m.nid, 'product_id', (select p.nid from _prod p where p.old_id = g.product_id)))).*
  from public.option_groups g join _grp m on m.old_id = g.id;

  insert into public.options
  select (jsonb_populate_record(null::public.options,
    to_jsonb(o) || jsonb_build_object('id', gen_random_uuid(), 'group_id', (select m.nid from _grp m where m.old_id = o.group_id)))).*
  from public.options o where o.group_id in (select old_id from _grp);

  insert into public.product_components
  select (jsonb_populate_record(null::public.product_components,
    to_jsonb(pc) || jsonb_build_object('product_id', (select m.nid from _prod m where m.old_id = pc.product_id),
      'component_id', (select m.nid from _prod m where m.old_id = pc.component_id)))).*
  from public.product_components pc
  where pc.product_id in (select old_id from _prod) and pc.component_id in (select old_id from _prod);

  drop table _cat; drop table _prod; drop table _grp;
  perform set_config('app.server', '', true);

  insert into public.audit_log (city_id, actor_id, table_name, record_id, action, after)
  values (target_city, (select auth.uid()), 'stores', new_id::text, 'loja_copiada', jsonb_build_object('from', src.id, 'from_city', src.city_id));
  return new_id;
end $$;
revoke all on function public.city_copy_store(uuid, uuid, text) from public, anon;
grant execute on function public.city_copy_store(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Extrato geral da fidelidade da cidade (lançamentos de clientes num período)
-- ---------------------------------------------------------------------------
create function public.city_loyalty_ledger(city uuid, from_day date, to_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text;
  t0 timestamptz;
  t1 timestamptz;
begin
  if not app.is_city_staff(city) then
    raise exception 'Sem acesso a esta cidade';
  end if;
  if to_day < from_day or to_day - from_day > 366 then
    raise exception 'Escolha um período de até um ano';
  end if;
  select c.time_zone into tz from public.cities c where c.id = city;
  t0 := (from_day::timestamp at time zone tz);
  t1 := ((to_day + 1)::timestamp at time zone tz);
  return jsonb_build_object(
    'totals', (select coalesce(jsonb_object_agg(k.kind, jsonb_build_object('count', k.n, 'cents', k.cents)), '{}')
               from (select w.kind, count(*) as n, sum(w.amount_cents) as cents from public.wallet_entries w
                     where w.city_id = city and w.owner_type = 'cliente' and w.created_at >= t0 and w.created_at < t1
                     group by w.kind) k),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', e.id, 'at', e.created_at, 'kind', e.kind, 'cents', e.amount_cents,
                  'customer', coalesce(p.full_name, 'Cliente'), 'order_number', o.number, 'store', s.name)
                  order by e.created_at desc), '[]')
                from (select * from public.wallet_entries w
                      where w.city_id = city and w.owner_type = 'cliente' and w.created_at >= t0 and w.created_at < t1
                      order by w.created_at desc limit 2000) e
                left join public.profiles p on p.id = e.owner_id
                left join public.orders o on o.id = e.order_id
                left join public.stores s on s.id = o.store_id),
    'limited', (select count(*) > 2000 from public.wallet_entries w
                where w.city_id = city and w.owner_type = 'cliente' and w.created_at >= t0 and w.created_at < t1)
  );
end $$;
revoke all on function public.city_loyalty_ledger(uuid, date, date) from public, anon;
grant execute on function public.city_loyalty_ledger(uuid, date, date) to authenticated;

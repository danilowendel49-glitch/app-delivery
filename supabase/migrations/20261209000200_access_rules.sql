-- Etapa 2: quem vê o quê (Row Level Security)
-- Regra de ouro: toda consulta é limitada por cidade e por papel.
-- As funções ficam no esquema "app", que não é exposto pela API.

create schema if not exists app;
grant usage on schema app to authenticated, anon;

create or replace function app.has_role(r public.app_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where profile_id = (select auth.uid()) and role = r);
$$;

create or replace function app.is_network_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role('rede_admin');
$$;

-- Cidade em que o cliente está agora (detectada pelo GPS)
create or replace function app.current_city()
returns uuid language sql stable security definer set search_path = '' as $$
  select city_id from public.profiles where id = (select auth.uid());
$$;

-- Equipe da cidade (franqueado e operadores) ou dono da rede
create or replace function app.is_city_staff(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_network_admin() or exists (
    select 1 from public.user_roles
    where profile_id = (select auth.uid()) and city_id = c and role in ('cidade_admin', 'cidade_operador')
  );
$$;

create or replace function app.is_city_admin(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_network_admin() or exists (
    select 1 from public.user_roles
    where profile_id = (select auth.uid()) and city_id = c and role = 'cidade_admin'
  );
$$;

-- Equipe da loja (dono e funcionários)
create or replace function app.is_store_staff(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where profile_id = (select auth.uid()) and store_id = s and role in ('loja_dono', 'loja_funcionario')
  );
$$;

create or replace function app.is_store_owner(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where profile_id = (select auth.uid()) and store_id = s and role = 'loja_dono'
  );
$$;

create or replace function app.store_city(s uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select city_id from public.stores where id = s;
$$;

-- Quem pode mexer na loja: a equipe dela ou a equipe da cidade dela
create or replace function app.can_manage_store(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_store_staff(s) or app.is_city_staff(app.store_city(s));
$$;

-- Quem pode ver a loja: quem a administra, ou o cliente que está na mesma cidade (só loja ativa)
create or replace function app.can_view_store(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_manage_store(s) or exists (
    select 1 from public.stores st
    where st.id = s and st.status = 'ativa' and st.city_id = app.current_city()
  );
$$;

-- Quem vê a cidade e o que é público nela (vitrine, segmentos, bairros, banners)
create or replace function app.can_view_city(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select c = app.current_city() or app.is_city_staff(c) or exists (
    select 1 from public.user_roles where profile_id = (select auth.uid()) and city_id = c
  );
$$;

create or replace function app.can_view_order(o uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders od
    where od.id = o and (
      od.customer_id = (select auth.uid())
      or od.partner_id = (select auth.uid())
      or app.is_store_staff(od.store_id)
      or app.is_city_staff(od.city_id)
    )
  );
$$;

grant execute on all functions in schema app to authenticated;

-- Cidade a partir do GPS (pode ser chamada antes do login)
create or replace function public.detect_city(lat double precision, lng double precision)
returns table (id uuid, name text, state char(2))
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.state from public.cities c
  where c.status <> 'pausada'
    and extensions.st_covers(c.area, extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography)
  limit 1;
$$;
grant execute on function public.detect_city(double precision, double precision) to anon, authenticated;

-- Liga RLS em todas as tabelas públicas. Sem política = ninguém acessa (só o servidor).
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('alter table public.%I force row level security', t.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Rede e cidades
-- ---------------------------------------------------------------------------
create policy franchises_select on public.franchises for select to authenticated
  using (app.is_network_admin() or exists (
    select 1 from public.cities c where c.franchise_id = franchises.id and app.is_city_admin(c.id)));
create policy franchises_write on public.franchises for all to authenticated
  using (app.is_network_admin()) with check (app.is_network_admin());

create policy cities_select on public.cities for select to authenticated using (app.can_view_city(id));
create policy cities_insert on public.cities for insert to authenticated with check (app.is_network_admin());
create policy cities_update on public.cities for update to authenticated
  using (app.is_city_admin(id)) with check (app.is_city_admin(id));
create policy cities_delete on public.cities for delete to authenticated using (app.is_network_admin());

-- ---------------------------------------------------------------------------
-- Pessoas e papéis
-- ---------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or app.is_network_admin() or exists (
    select 1 from public.user_roles r where r.profile_id = profiles.id and r.city_id is not null and app.is_city_staff(r.city_id)));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy user_roles_select on public.user_roles for select to authenticated
  using (profile_id = (select auth.uid()) or app.is_network_admin()
    or (city_id is not null and app.is_city_staff(city_id))
    or (store_id is not null and app.is_store_owner(store_id)));
-- Rede cria qualquer papel; franqueado cria papéis da própria cidade (menos rede e franqueado);
-- dono da loja cria funcionários da própria loja.
create policy user_roles_write on public.user_roles for all to authenticated
  using (
    app.is_network_admin()
    or (role not in ('rede_admin', 'cidade_admin') and city_id is not null and app.is_city_admin(city_id))
    or (role = 'loja_funcionario' and app.is_store_owner(store_id)))
  with check (
    app.is_network_admin()
    or (role not in ('rede_admin', 'cidade_admin') and city_id is not null and app.is_city_admin(city_id)
        and (store_id is null or app.store_city(store_id) = city_id))
    or (role = 'loja_funcionario' and app.is_store_owner(store_id) and app.store_city(store_id) = city_id));

create policy addresses_own on public.addresses for all to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()) and city_id = app.current_city());

-- ---------------------------------------------------------------------------
-- Dados públicos da cidade (vitrine) e configuração da cidade
-- ---------------------------------------------------------------------------
create policy neighborhoods_select on public.neighborhoods for select to authenticated using (app.can_view_city(city_id));
create policy neighborhoods_write on public.neighborhoods for all to authenticated
  using (app.is_city_admin(city_id)) with check (app.is_city_admin(city_id));

create policy segments_select on public.segments for select to authenticated using (app.can_view_city(city_id));
create policy segments_write on public.segments for all to authenticated
  using (app.is_city_admin(city_id)) with check (app.is_city_admin(city_id));

create policy banners_select on public.banners for select to authenticated
  using (app.is_city_staff(city_id) or (active and app.can_view_city(city_id)));
create policy banners_write on public.banners for all to authenticated
  using (app.is_city_staff(city_id)) with check (app.is_city_staff(city_id));

create policy holidays_select on public.holidays for select to authenticated using (app.can_view_city(city_id));
create policy holidays_write on public.holidays for all to authenticated
  using (app.is_city_admin(city_id)) with check (app.is_city_admin(city_id));

create policy fee_rules_select on public.delivery_fee_rules for select to authenticated using (app.can_view_city(city_id));
create policy fee_rules_write on public.delivery_fee_rules for all to authenticated
  using (app.is_city_admin(city_id)) with check (app.is_city_admin(city_id));

-- ---------------------------------------------------------------------------
-- Lojas e cardápio
-- ---------------------------------------------------------------------------
create policy stores_select on public.stores for select to authenticated using (app.can_view_store(id));
create policy stores_insert on public.stores for insert to authenticated with check (app.is_city_admin(city_id));
-- A loja edita os próprios dados; comissão, status e cidade são protegidos pelo gatilho stores_guard.
create policy stores_update on public.stores for update to authenticated
  using (app.can_manage_store(id)) with check (app.can_manage_store(id));
create policy stores_delete on public.stores for delete to authenticated using (app.is_city_admin(city_id));

create policy store_hours_select on public.store_hours for select to authenticated using (app.can_view_store(store_id));
create policy store_hours_write on public.store_hours for all to authenticated
  using (app.can_manage_store(store_id)) with check (app.can_manage_store(store_id));

create policy menu_categories_select on public.menu_categories for select to authenticated using (app.can_view_store(store_id));
create policy menu_categories_write on public.menu_categories for all to authenticated
  using (app.can_manage_store(store_id)) with check (app.can_manage_store(store_id));

create policy products_select on public.products for select to authenticated
  using (app.can_manage_store(store_id) or (active and app.can_view_store(store_id)));
create policy products_write on public.products for all to authenticated
  using (app.can_manage_store(store_id)) with check (app.can_manage_store(store_id));

create policy option_groups_select on public.option_groups for select to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and app.can_view_store(p.store_id)));
create policy option_groups_write on public.option_groups for all to authenticated
  using (exists (select 1 from public.products p where p.id = product_id and app.can_manage_store(p.store_id)))
  with check (exists (select 1 from public.products p where p.id = product_id and app.can_manage_store(p.store_id)));

create policy options_select on public.options for select to authenticated
  using (exists (select 1 from public.option_groups g join public.products p on p.id = g.product_id
                 where g.id = group_id and app.can_view_store(p.store_id)));
create policy options_write on public.options for all to authenticated
  using (exists (select 1 from public.option_groups g join public.products p on p.id = g.product_id
                 where g.id = group_id and app.can_manage_store(p.store_id)))
  with check (exists (select 1 from public.option_groups g join public.products p on p.id = g.product_id
                      where g.id = group_id and app.can_manage_store(p.store_id)));

create policy carts_own on public.carts for all to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()) and city_id = app.current_city() and app.store_city(store_id) = city_id);
create policy carts_city_select on public.carts for select to authenticated using (app.is_city_staff(city_id));

-- ---------------------------------------------------------------------------
-- Parceiros
-- ---------------------------------------------------------------------------
create policy partners_select on public.partners for select to authenticated
  using (id = (select auth.uid()) or app.is_city_staff(city_id));
-- O parceiro se cadastra na cidade atual e fica "em análise"; status e cidade só a equipe da cidade muda (gatilho partners_guard).
create policy partners_insert_self on public.partners for insert to authenticated
  with check (id = (select auth.uid()) and status = 'em_analise' and city_id = app.current_city());
create policy partners_update on public.partners for update to authenticated
  using (id = (select auth.uid()) or app.is_city_staff(city_id))
  with check (id = (select auth.uid()) or app.is_city_staff(city_id));

-- ---------------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------------
create policy orders_select on public.orders for select to authenticated
  using (customer_id = (select auth.uid()) or partner_id = (select auth.uid())
         or app.is_store_staff(store_id) or app.is_city_staff(city_id));
-- O cliente só pede em loja ativa da cidade em que está. (Na etapa 5 a criação passa a ser feita pelo servidor.)
create policy orders_insert on public.orders for insert to authenticated
  with check (
    (customer_id = (select auth.uid()) and status = 'criado' and city_id = app.current_city()
      and exists (select 1 from public.stores s where s.id = store_id and s.city_id = orders.city_id and s.status = 'ativa'))
    or app.is_city_staff(city_id));
create policy orders_update on public.orders for update to authenticated
  using (app.is_store_staff(store_id) or app.is_city_staff(city_id) or partner_id = (select auth.uid()))
  with check (app.is_store_staff(store_id) or app.is_city_staff(city_id) or partner_id = (select auth.uid()));

create policy order_items_select on public.order_items for select to authenticated using (app.can_view_order(order_id));
create policy order_items_insert on public.order_items for insert to authenticated
  with check (exists (select 1 from public.orders o where o.id = order_id
                      and (o.customer_id = (select auth.uid()) or app.is_city_staff(o.city_id)) and o.status = 'criado'));

create policy order_events_select on public.order_events for select to authenticated using (app.can_view_order(order_id));

create policy payments_select on public.payments for select to authenticated using (app.can_view_order(order_id));
create policy refunds_select on public.refunds for select to authenticated
  using (exists (select 1 from public.payments p where p.id = payment_id and app.can_view_order(p.order_id)));

create policy dispatch_offers_select on public.dispatch_offers for select to authenticated
  using (partner_id = (select auth.uid()) or app.is_city_staff(city_id));
create policy dispatch_offers_answer on public.dispatch_offers for update to authenticated
  using (partner_id = (select auth.uid()) and responded_at is null)
  with check (partner_id = (select auth.uid()));

create policy rides_select on public.rides for select to authenticated
  using (passenger_id = (select auth.uid()) or partner_id = (select auth.uid()) or app.is_city_staff(city_id));

-- ---------------------------------------------------------------------------
-- Dinheiro (só leitura pelo app; quem grava é o servidor)
-- ---------------------------------------------------------------------------
create policy wallet_entries_select on public.wallet_entries for select to authenticated
  using (app.is_city_staff(city_id)
    or (owner_type = 'loja' and app.is_store_owner(owner_id))
    or (owner_type in ('parceiro', 'cliente') and owner_id = (select auth.uid())));
create policy payouts_select on public.payouts for select to authenticated
  using (app.is_city_staff(city_id)
    or (owner_type = 'loja' and app.is_store_owner(owner_id))
    or (owner_type = 'parceiro' and owner_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- Marketing, avaliações e suporte
-- ---------------------------------------------------------------------------
create policy coupons_select on public.coupons for select to authenticated
  using (app.is_city_staff(city_id) or (store_id is not null and app.is_store_staff(store_id)));
create policy coupons_write on public.coupons for all to authenticated
  using (app.is_city_staff(city_id) or (store_id is not null and app.is_store_owner(store_id)))
  with check (app.is_city_staff(city_id) or (store_id is not null and app.is_store_owner(store_id) and app.store_city(store_id) = city_id));

create policy campaigns_all on public.campaigns for all to authenticated
  using (app.is_city_staff(city_id)) with check (app.is_city_staff(city_id));

create policy reviews_select on public.reviews for select to authenticated
  using (app.is_city_staff(city_id) or app.is_store_staff(store_id) or customer_id = (select auth.uid())
         or (not hidden and app.can_view_store(store_id)));
create policy reviews_insert on public.reviews for insert to authenticated
  with check (customer_id = (select auth.uid()) and exists (
    select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid())
      and o.status = 'entregue' and o.store_id = reviews.store_id and o.city_id = reviews.city_id));
create policy reviews_update on public.reviews for update to authenticated
  using (app.is_store_staff(store_id) or app.is_city_staff(city_id))
  with check (app.is_store_staff(store_id) or app.is_city_staff(city_id));

create policy support_select on public.support_tickets for select to authenticated
  using (author_id = (select auth.uid()) or app.is_city_staff(city_id));
create policy support_insert on public.support_tickets for insert to authenticated
  with check (author_id = (select auth.uid()) and app.can_view_city(city_id)
    and (order_id is null or app.can_view_order(order_id)));
create policy support_update on public.support_tickets for update to authenticated
  using (app.is_city_staff(city_id)) with check (app.is_city_staff(city_id));

-- ---------------------------------------------------------------------------
-- Rede e auditoria
-- ---------------------------------------------------------------------------
create policy franchise_leads_all on public.franchise_leads for all to authenticated
  using (app.is_network_admin()) with check (app.is_network_admin());
create policy franchise_invoices_select on public.franchise_invoices for select to authenticated
  using (app.is_network_admin() or exists (
    select 1 from public.cities c where c.franchise_id = franchise_invoices.franchise_id and app.is_city_admin(c.id)));
create policy franchise_invoices_write on public.franchise_invoices for all to authenticated
  using (app.is_network_admin()) with check (app.is_network_admin());

create policy audit_select on public.audit_log for select to authenticated
  using (app.is_network_admin() or (city_id is not null and app.is_city_admin(city_id)));

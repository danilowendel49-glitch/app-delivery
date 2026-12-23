-- Código de entrega configurável por cidade (decisões do Danilo por card, 22/12):
--   * "Por valor e por cliente": pedido de até um valor que a cidade define sai sem código; a central
--     marca clientes como "sempre pedir" (vence o valor) ou "dispensar" (nunca pede).
--   * "Código em todos até a cidade mudar": sem valor configurado (ou 0), todo pedido pede código, como hoje.
-- A decisão é tomada uma vez, quando o pedido nasce, e fica gravada no pedido (orders.delivery_code_required).

-- ------------------------------------------------------------------------------------------------ cliente marcado
create table public.customer_code_rules (
  city_id uuid not null references public.cities (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  mode text not null check (mode in ('sempre', 'dispensar')),
  note text check (note is null or length(note) <= 200),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (city_id, profile_id)
);
comment on table public.customer_code_rules is
  'Cliente que a central marcou para sempre pedir o código de entrega ou para dispensar. Escrita só pelas funções.';
create index customer_code_rules_profile_idx on public.customer_code_rules (profile_id);
alter table public.customer_code_rules enable row level security;
-- sem policies: leitura e escrita só pelas funções abaixo (o cliente não sabe que foi marcado)

create function public.city_customer_code_rule(city uuid, customer uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'clientes');
  return (select jsonb_build_object('mode', r.mode, 'note', r.note, 'updated_at', r.updated_at)
          from public.customer_code_rules r where r.city_id = city and r.profile_id = customer);
end $$;

-- mode null volta para a regra do valor
create function public.city_set_customer_code_rule(city uuid, customer uuid, mode text, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_city_screen(city, 'clientes');
  if mode is not null and mode not in ('sempre', 'dispensar') then raise exception 'Escolha sempre pedir, dispensar ou pelo valor'; end if;
  if not exists (select 1 from public.profiles p where p.id = customer) then raise exception 'Cliente não encontrado'; end if;
  if mode is null then
    delete from public.customer_code_rules r where r.city_id = city and r.profile_id = customer;
  else
    insert into public.customer_code_rules (city_id, profile_id, mode, note, updated_by, updated_at)
    values (city, customer, mode, nullif(trim(coalesce(note, '')), ''), (select auth.uid()), now())
    on conflict (city_id, profile_id) do update set mode = excluded.mode, note = excluded.note,
      updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array['city_customer_code_rule(uuid, uuid)', 'city_set_customer_code_rule(uuid, uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ------------------------------------------------------------------------------------------------ no pedido
alter table public.orders add column delivery_code_required boolean not null default true;
comment on column public.orders.delivery_code_required is
  'O entregador (ou a loja) precisa do código do cliente para finalizar. Decidido quando o pedido nasce.';
-- Coluna nova em orders: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.orders', array['delivery_code']);

create function app.order_needs_code(p_city uuid, p_customer uuid, p_total int)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  m text;
  free_up_to int := coalesce(app.city_rule(p_city, 'code_free_up_to_cents', 0), 0)::int;
begin
  select r.mode into m from public.customer_code_rules r where r.city_id = p_city and r.profile_id = p_customer;
  if m = 'sempre' then return true; end if;
  if m = 'dispensar' then return false; end if;
  return not (free_up_to > 0 and coalesce(p_total, 0) <= free_up_to);
end $$;
revoke all on function app.order_needs_code(uuid, uuid, int) from public, anon, authenticated;

-- "zz_" no nome: roda depois dos outros gatilhos de inserção, com o total já calculado
-- Sem "security definer": a trava precisa ver quem está alterando (o app ou uma função do banco)
create function app.orders_code_rule()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.delivery_code_required := app.order_needs_code(new.city_id, new.customer_id, new.total_cents);
  elsif new.delivery_code_required is distinct from old.delivery_code_required and current_user in ('authenticated', 'anon') then
    raise exception 'Valores do pedido só podem ser alterados pelo servidor';
  end if;
  return new;
end $$;
create trigger zz_orders_code_rule before insert or update of delivery_code_required on public.orders
  for each row execute function app.orders_code_rule();

-- Finalizar: sem código exigido, passa direto (igual à função anterior no resto)
CREATE OR REPLACE FUNCTION public.complete_order(order_id uuid, code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.orders;
begin
  select * into o from public.orders where id = order_id for update;
  if o.id is null or not (app.store_can(o.store_id, 'pedidos') or app.is_city_staff(o.city_id) or coalesce(o.partner_id = (select auth.uid()), false)) then
    raise exception 'Pedido não encontrado';
  end if;
  if not ((o.type = 'entrega' and o.status = 'coletado') or (o.type = 'retirada' and o.status = 'pronto')) then
    raise exception 'O pedido ainda não está pronto para ser entregue';
  end if;
  if o.delivery_code_required then
    if o.code_attempts >= 5 and not app.is_city_staff(o.city_id) then
      raise exception 'Muitas tentativas com o código errado. Peça à central para confirmar a entrega.';
    end if;
    perform app.as_server();
    if regexp_replace(coalesce(code, ''), '\D', '', 'g') <> o.delivery_code then
      update public.orders set code_attempts = code_attempts + 1 where id = o.id;
      return false;
    end if;
  end if;
  perform app.as_server();
  update public.orders set status = 'entregue', updated_at = now() where id = o.id;
  return true;
end $function$;

-- O cliente só vê o código quando ele vai ser pedido
create or replace function public.my_order_code(order_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select o.delivery_code::text from public.orders o
  where o.id = my_order_code.order_id and o.customer_id = (select auth.uid()) and o.delivery_code_required;
$$;

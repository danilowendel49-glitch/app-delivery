-- Cada loja escolhe se aceita pedido agendado (pedido do Danilo, 22/12, revisão da demonstração).
-- Ligado por padrão, como era antes. Desligado: o app do cliente não mostra "Agendar" e o servidor
-- recusa pedido com dia e hora marcados. Os agendados que já existiam continuam valendo.

alter table public.stores
  add column accepts_scheduled boolean not null default true;
comment on column public.stores.accepts_scheduled is 'A loja aceita pedido agendado (cliente marca dia e hora). A própria loja liga e desliga.';
-- Coluna nova em stores: refaz a lista de colunas reservadas (regra do projeto)
select app.hide_columns('public.stores', array['commission_bp', 'launched_commission_bp', 'unattended_fee_cents',
  'pix_key', 'document', 'gateway_account_id', 'review_note', 'billing_block_prev']);

-- Por que um horário não pode ser agendado (null = pode). Igual à anterior, mais a escolha da loja.
create or replace function app.schedule_error(p_store uuid, p_type public.order_type, p_at timestamptz)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  lead int;
  accepts boolean;
begin
  select greatest(30, s.prep_minutes + case when p_type = 'entrega' then 15 else 0 end + 10), s.accepts_scheduled
    into lead, accepts
  from public.stores s where s.id = p_store;
  if not coalesce(accepts, false) then
    return 'Esta loja não aceita pedido agendado';
  end if;
  if p_at < now() + make_interval(mins => lead) then
    return format('Para agendar, escolha um horário daqui a pelo menos %s minutos', lead);
  end if;
  if p_at > now() + interval '7 days' then
    return 'Dá para agendar com até 7 dias de antecedência';
  end if;
  if not app.store_scheduled_open(p_store, p_at) then
    return 'A loja não atende nesse dia e horário';
  end if;
  return null;
end $$;
revoke all on function app.schedule_error(uuid, public.order_type, timestamptz) from public, anon, authenticated;

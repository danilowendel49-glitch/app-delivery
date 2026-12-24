-- Pedido ao vivo (ilha dinâmica e aviso do Android): a previsão anda junto com a tela do pedido.
-- Antes ficava presa na conta do aceite; a tela do pedido já recalculava depois do pronto e da coleta,
-- e o cliente via dois horários diferentes na mesma tela. Igual a packages/shared/src/live-order.ts.
create or replace function app.order_live_props(o public.orders)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  store_name text;
  prep int;
  accepted timestamptz;
  base timestamptz;
  ready timestamptz;
  picked timestamptz;
  stage text;
  keys text[];
  pos int;
  eta text := '';
  label text;
  now_text text;
  icon text;
  done boolean := o.status = 'entregue';
  f text := 'HH24:MI';
begin
  select s.name, s.prep_minutes into store_name, prep from public.stores s where s.id = o.store_id;
  if o.status in ('cancelado_cliente', 'cancelado_loja', 'cancelado_sistema', 'recusado') then
    return jsonb_build_object('orderId', o.id, 'number', o.number, 'store', coalesce(store_name, ''),
      'title', case when o.status = 'recusado' then 'Pedido recusado' else 'Pedido cancelado' end,
      'detail', 'Abra o app para ver o motivo.', 'eta', '', 'etaLabel', '', 'step', 0, 'steps', 0,
      'icon', 'xmark.circle.fill', 'done', true, 'cancelled', true);
  end if;

  stage := case
    when o.status = 'enviado_loja' then 'recebido'
    when o.status in ('aceito', 'em_preparo') then 'preparando'
    when o.status = 'pronto' then 'pronto'
    when o.status = 'coletado' then case when o.partner_at_customer_at is not null then 'na_porta' else 'saiu' end
    when o.status = 'entregue' then 'entregue'
  end;
  if stage is null then return null; end if;
  keys := case when o.type = 'entrega' then array['recebido', 'preparando', 'pronto', 'saiu', 'na_porta', 'entregue']
               else array['recebido', 'preparando', 'pronto', 'entregue'] end;
  pos := array_position(keys, stage);

  label := case stage
    when 'recebido' then 'Recebido' when 'preparando' then 'Preparando' when 'pronto' then 'Pronto'
    when 'saiu' then 'Saiu para entrega' when 'na_porta' then 'Entregador na porta'
    when 'entregue' then case when o.type = 'retirada' then 'Retirado' else 'Entregue' end end;
  now_text := case stage
    when 'recebido' then 'O pedido chegou à loja e espera o aceite.'
    when 'preparando' then 'A loja aceitou e está preparando o seu pedido.'
    when 'pronto' then case when o.type = 'entrega' then 'O pedido está pronto e aguarda o entregador.' else 'O pedido está pronto. Pode retirar na loja.' end
    when 'saiu' then 'O entregador pegou o pedido e está a caminho.'
    when 'na_porta' then 'O entregador chegou. Tenha o código de entrega em mãos.'
    when 'entregue' then case when o.type = 'entrega' then 'Pedido entregue. Bom apetite!' else 'Pedido retirado. Bom apetite!' end end;
  icon := case stage
    when 'recebido' then 'bag.fill' when 'preparando' then 'flame.fill' when 'pronto' then 'checkmark.circle.fill'
    when 'saiu' then 'scooter' when 'na_porta' then 'house.fill' else 'checkmark.seal.fill' end;

  if not done then
    if o.scheduled_for is not null then
      eta := to_char(o.scheduled_for at time zone 'America/Sao_Paulo', f);
    else
      select min(e.at) filter (where e.status = 'aceito'), min(e.at) filter (where e.status = 'pronto'), min(e.at) filter (where e.status = 'coletado')
        into accepted, ready, picked from public.order_events e where e.order_id = o.id;
      base := coalesce(accepted, o.created_at);
      prep := coalesce(prep, 30);
      if o.type = 'entrega' and picked is not null then
        -- saiu para entrega: 5 a 15 min da coleta (igual à tela do pedido)
        eta := to_char((picked + interval '5 minutes') at time zone 'America/Sao_Paulo', f) || ' – ' || to_char((picked + interval '15 minutes') at time zone 'America/Sao_Paulo', f);
      elsif ready is not null then
        -- pronto: entrega 10 a 20 min do pronto; retirada até 5 min
        eta := to_char((ready + make_interval(mins => case when o.type = 'entrega' then 10 else 0 end)) at time zone 'America/Sao_Paulo', f)
            || ' – ' || to_char((ready + make_interval(mins => case when o.type = 'entrega' then 20 else 5 end)) at time zone 'America/Sao_Paulo', f);
      else
        eta := to_char((base + make_interval(mins => prep + case when o.type = 'entrega' then 10 else 0 end)) at time zone 'America/Sao_Paulo', f)
            || ' – '
            || to_char((base + make_interval(mins => prep + case when o.type = 'entrega' then 20 else 5 end)) at time zone 'America/Sao_Paulo', f);
      end if;
    end if;
  end if;

  return jsonb_build_object('orderId', o.id, 'number', o.number, 'store', coalesce(store_name, ''),
    'title', label, 'detail', now_text, 'eta', eta,
    'etaLabel', case when done then '' when o.scheduled_for is not null then 'Agendado'
                     when o.type = 'entrega' then 'Chega entre' else 'Retire entre' end,
    'step', pos, 'steps', array_length(keys, 1), 'icon', icon, 'done', done, 'cancelled', false);
end $$;
revoke all on function app.order_live_props(public.orders) from public, anon, authenticated;

-- Aviso ao entregador perto do limite de dinheiro na mão (decisão do Danilo por card, 25/12: só o aviso).
-- O app do entregador já mostrava uma faixa a partir de 80% (partner_cash_status.near), mas só ao abrir a
-- tela inicial. Agora, quando um pedido em dinheiro faz o valor na mão passar de 80% do limite da cidade,
-- o entregador recebe um aviso no celular na hora; e outro quando bate o limite. O limite não muda.
-- Depois que ele acerta com a central (dinheiro_entregue), pode ser avisado de novo na mesma semana.
-- Encomendas e corridas não contam (decisão de 24/12), igual a app.partner_cash_in_hand.

create function app.partner_cash_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  lim int := app.cash_limit_cents(new.city_id);
  after_cents int;
  before_cents int;
  round_no int;
  title text;
  body text;
  tag text;
begin
  if lim <= 0 or new.week <> app.week_of(now()) then return null; end if;
  after_cents := app.partner_cash_in_hand(new.owner_id);
  before_cents := after_cents + new.amount_cents; -- dinheiro_recebido entra negativo
  if after_cents >= lim and before_cents < lim then
    tag := 'limite';
    title := 'Limite de dinheiro na mão atingido';
    body := format('Você está com %s em dinheiro. Pedidos pagos em dinheiro param até você acertar com a central. Pix e cartão continuam.',
                   app.brl(after_cents));
  elsif after_cents >= ceil(lim * 0.8) and before_cents < ceil(lim * 0.8) then
    tag := '80';
    title := 'Perto do limite de dinheiro na mão';
    body := format('Você está com %s em dinheiro. O limite é %s: faltam %s. Acerte com a central para não parar de receber pedidos em dinheiro.',
                   app.brl(after_cents), app.brl(lim), app.brl(lim - after_cents));
  else
    return null;
  end if;
  -- Cada acerto com a central abre uma nova rodada de avisos na semana
  round_no := (select count(*) from public.wallet_entries w where w.owner_type = 'parceiro' and w.owner_id = new.owner_id
               and w.week = new.week and w.kind = 'dinheiro_entregue');
  if app.push_enqueue(new.city_id, new.owner_id, 'parceiro', 'aviso', title, body, jsonb_build_object('url', '/'),
                      format('caixa%s:%s:%s', tag, new.week, round_no), now() + interval '6 hours') then
    perform app.push_kick();
  end if;
  return null;
end $$;
revoke all on function app.partner_cash_notice() from public, anon, authenticated;

create trigger wallet_entries_cash_notice after insert on public.wallet_entries
  for each row when (new.owner_type = 'parceiro' and new.kind = 'dinheiro_recebido' and new.ride_id is null)
  execute function app.partner_cash_notice();

-- A faixa do app passa a dizer quanto falta até o limite
create or replace function public.partner_cash_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.partners := app.me_partner();
  lim int;
  cash int;
begin
  if p.id is null then raise exception 'Só para entregadores'; end if;
  lim := app.cash_limit_cents(p.city_id);
  cash := app.partner_cash_in_hand(p.id);
  return jsonb_build_object('cash_cents', cash, 'limit_cents', lim, 'blocked', lim > 0 and cash >= lim,
                            'near', lim > 0 and cash >= ceil(lim * 0.8) and cash < lim,
                            'left_cents', case when lim > 0 then greatest(0, lim - cash) end);
end $$;

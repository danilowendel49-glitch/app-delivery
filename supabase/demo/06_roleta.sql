-- Demonstração: roleta de Orizona ligada com a roleta pronta (5 prêmios, chances que somam 100%), 2 giros por pedido
-- a partir de R$ 30,00, e 2 giros esperando o cliente de demonstração, para a janela da roleta aparecer ao abrir o app.
-- Só para o banco de demonstração: na operação de verdade a roleta nasce desligada.
do $$
declare
  orizona uuid := 'c0000000-0000-0000-0000-00000000000a';
  cli uuid := 'a0000000-0000-0000-0000-000000000006';
  o uuid;
begin
  insert into public.wheel_prizes (city_id, label, kind, value, weight, min_order_cents, max_discount_cents, daily_limit, position) values
    (orizona, 'Entrega grátis', 'frete_gratis', 0, 3000, 0, null, 20, 1),
    (orizona, 'R$ 3 de desconto', 'valor', 300, 3000, 2000, null, null, 2),
    (orizona, 'R$ 5 de desconto', 'valor', 500, 1500, 3000, null, 10, 3),
    (orizona, '10% de desconto', 'percentual', 1000, 500, 3000, 1000, null, 4),
    (orizona, 'Não foi dessa vez', 'nada', 0, 2000, 0, null, null, 5);
  insert into public.city_wheels (city_id, active, min_order_cents, prize_valid_days, spins_per_order)
  values (orizona, true, 3000, 7, 2)
  on conflict (city_id) do update set active = true, min_order_cents = 3000, prize_valid_days = 7, spins_per_order = 2;

  select x.id into o from public.orders x
  where x.customer_id = cli and x.city_id = orizona and x.status = 'entregue' and x.source = 'app'
  order by x.created_at desc limit 1;
  if o is not null then
    insert into public.wheel_spins (city_id, customer_id, order_id, seq)
    values (orizona, cli, o, 1), (orizona, cli, o, 2)
    on conflict on constraint wheel_spins_order_seq_key do nothing;
  end if;
end $$;

-- Demonstração: missões, selos e níveis ligados em Orizona, com o cliente de demonstração já com alguns selos.
-- Giros extras (boas-vindas, volta depois de 30 dias e indicação) também ligados. Só para o banco de demonstração.
do $$
declare
  orizona uuid := 'c0000000-0000-0000-0000-00000000000a';
  cli uuid := 'a0000000-0000-0000-0000-000000000006';
begin
  insert into public.city_gamification (city_id, welcome_spin, comeback_days, referral_spin, stamps_active, stamps_needed,
    stamps_min_order_cents, stamps_reward_kind, stamps_reward_value, levels_active, reward_valid_days)
  values (orizona, true, 30, true, true, 8, 2000, 'valor', 1000, true, 15)
  on conflict (city_id) do nothing;
  insert into public.city_missions (city_id, title, target_orders, min_order_cents, reward_kind, reward_value, position) values
    (orizona, 'Peça 3 vezes esta semana', 3, 2000, 'frete_gratis', 0, 1);
  insert into public.city_levels (city_id, name, min_spend_cents, reward_kind, reward_value, position) values
    (orizona, 'Bronze', 10000, 'frete_gratis', 0, 1),
    (orizona, 'Prata', 25000, 'valor', 1000, 2),
    (orizona, 'Ouro', 50000, 'valor', 2000, 3);
  insert into public.customer_stamps (city_id, customer_id, order_id)
  select orizona, cli, o.id from public.orders o
  where o.customer_id = cli and o.city_id = orizona and o.status = 'entregue' and o.source = 'app'
  order by o.created_at desc limit 3
  on conflict (order_id) do nothing;
end $$;

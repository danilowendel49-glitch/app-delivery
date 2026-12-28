-- O fechamento da semana passada era feito no meio da carga (02_movimento), antes de entrarem os pedidos
-- do histórico. O resumo do fechamento da loja mostrava 8 pedidos e a lista do mesmo período mostrava 31.
-- Fechar de novo no fim deixa o resumo igual à lista, como acontece na operação de verdade.
do $$
declare
  c record;
begin
  perform app.as_server();
  for c in select id from public.cities loop
    perform app.close_week(c.id, (app.week_of(now()) - 7)::date);
  end loop;
end $$;

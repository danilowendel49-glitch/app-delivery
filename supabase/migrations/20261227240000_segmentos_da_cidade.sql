-- Segmentos da cidade (27/12, pedido do Danilo): a cidade passa a criar, renomear, pôr foto, ordenar e esconder
-- os segmentos da tela inicial do app pelo painel. A tabela e a permissão de escrita (app.is_city_admin) já existiam;
-- faltava poder esconder um segmento sem apagar e impedir que se apague um segmento em uso.

alter table public.segments add column active boolean not null default true;
comment on column public.segments.active is 'false = escondido da tela inicial do app; as lojas continuam com o segmento';

alter table public.segments add constraint segments_name_size check (char_length(btrim(name)) between 2 and 24);

-- Apagar só segmento sem loja (o segundo, terceiro e quarto segmento da loja ficam em stores.extra_segment_ids, sem chave estrangeira)
create function app.segments_delete_check() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.stores s where s.segment_id = old.id or old.id = any (s.extra_segment_ids)) then
    raise exception 'Este segmento tem lojas. Esconda o segmento ou troque o segmento das lojas antes de apagar.' using errcode = 'P0001';
  end if;
  return old;
end $$;
revoke all on function app.segments_delete_check() from public;
create trigger segments_delete_check before delete on public.segments
  for each row execute function app.segments_delete_check();

-- Cadastro de produtos com inteligência artificial (função importar-cardapio).
-- A chave da IA é da operação, então cada leitura fica registrada: serve para limitar o uso por loja
-- por dia e para a cidade e a rede enxergarem o consumo. Só a função do servidor grava aqui.
create table public.menu_imports (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  store_id uuid not null references public.stores (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  sources integer not null default 0 check (sources >= 0),
  products_read integer not null default 0 check (products_read >= 0),
  model text,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  simulated boolean not null default false
);
create index menu_imports_store_day on public.menu_imports (store_id, created_at desc);

alter table public.menu_imports enable row level security;

-- Quem cuida da loja (equipe dela, equipe da cidade ou a rede) vê o histórico. Ninguém grava pelo app:
-- sem política de escrita, só a chave de serviço da função consegue inserir.
create policy menu_imports_select on public.menu_imports for select to authenticated
  using (app.can_manage_store(store_id));

revoke insert, update, delete on public.menu_imports from authenticated, anon;
revoke all on public.menu_imports from anon;

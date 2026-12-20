-- Cadastro de produto pelo modelo do segmento (briefing, seção 16), primeira parte:
-- unidade de venda do produto. Os modelos prontos ficam em packages/shared/src/product-templates.ts
-- e só preenchem o formulário; a loja ajusta tudo antes de publicar.
alter table public.products
  add column unit text not null default 'unidade'
    check (unit in ('unidade', 'kg', 'litro', 'metro', 'porcao', 'caixa'));
comment on column public.products.unit is
  'Unidade de venda mostrada ao cliente junto do preço (ex.: R$ 39,90 / kg). A quantidade do pedido continua inteira.';

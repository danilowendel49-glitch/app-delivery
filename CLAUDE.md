# Projeto: plataforma de delivery multi-cidade (Orizona-GO e Leopoldo de Bulhões-GO)

## Quem é o dono
Reinaldo, franqueado de delivery no interior de Goiás. Não é programador. Explique decisões em português simples, sem jargão, e mostre o resultado funcionando.

## O que estamos construindo
Uma plataforma própria que substitui o Mais Delivery: app do cliente, app do parceiro (entregador e, na fase 3, motorista), painel da loja, painel da cidade (franqueado) e painel da rede (dono da marca). Multi-cidade e pronta para franquias. Multi-serviço: comida e lojas (MVP), pacotes (fase 2), corridas de passageiro (fase 3).

Leia antes de qualquer tarefa:
- `docs/00-revisao-o-que-faltava.md`
- `docs/01-planejamento.md` (o porquê e o escopo)
- `docs/02-especificacao.md` (regras e integrações)
- `docs/03-modelo-de-dados.md`
- `docs/04-roteiro-de-construcao.md` (ordem das etapas)
- `prototipos/` (telas aprovadas; cada pasta tem um `canvas.json` e arquivos `.dc.html`, que são HTML com a marcação da tela e a lógica de demonstração no fim)

## Stack escolhida
- Monorepo TypeScript com pnpm workspaces.
- `apps/cliente` e `apps/parceiro`: React Native com Expo (versão estável mais recente), Expo Router, publicação com EAS. O app do cliente também roda na web.
- `apps/paineis`: Next.js (App Router) com as áreas `/loja`, `/cidade` e `/rede`, responsivo.
- `apps/impressora`: app desktop pequeno (Tauri) para imprimir pedidos em impressora térmica ESC/POS no Windows.
- `packages/shared`: tipos, regras de preço, taxas, estados do pedido e validações usados por todos.
- Backend: Supabase (Postgres + PostGIS, Auth por telefone, Realtime, Storage, Edge Functions). Row Level Security obrigatório em todas as tabelas, filtrando por `city_id` e papel.
- Pagamentos: Asaas com split e subcontas (sandbox até o piloto).
- Mapas: Google Maps Platform (deixar a camada de mapas trocável).
- Push: Expo Notifications. WhatsApp: WhatsApp Business Platform (Cloud API).
- Monitoramento: Sentry.

## Regras do projeto
- Tudo que o usuário vê em português do Brasil, moeda R$, fuso America/Sao_Paulo. Código, nomes de tabelas e variáveis em inglês.
- Nada de uma cidade aparece em outra. Todo dado de operação tem `city_id`.
- Dinheiro sempre em centavos (inteiro), nunca float.
- Preço e itens do pedido são copiados no pedido no momento da compra (snapshot).
- Toda mudança de status do pedido grava um evento em `order_events`.
- Segredos só em `.env` (nunca no código nem no chat). Crie `.env.example` sem valores.
- Visual: seguir os protótipos. Fonte Plus Jakarta Sans; cor de destaque #E8461A; texto #1B1B1F; fundo #F6F6F8; app do parceiro em tema escuro (#16171B). Nome e logo da marca ainda não definidos: use "[MARCA]" como marcador.
- App leve: precisa funcionar em Android simples com 4G fraco.
- Escreva testes para regras de dinheiro, despacho e permissões. Rode os testes antes de dizer que terminou.
- Colunas reservadas: `orders.delivery_code` e os dados de comissão, Pix e documento de `stores` não são lidos direto pelo app. Ao criar coluna nova em `orders` ou `stores`, chame `app.hide_columns` de novo na mesma migração (o teste 28 avisa se faltar). Valores de dinheiro do pedido só mudam por função do banco, nunca por alteração direta do app.
- Dados pessoais: telefone, CPF e e-mail de outra pessoa saem das funções do banco mascarados (`app.mask_phone`, `app.mask_cpf`, `app.mask_email`). O dado inteiro só sai por `reveal_contact`, que registra quem viu. A equipe não lê `profiles` de outra pessoa direto da tabela.
- Acesso da cidade e da rede sempre por `app.is_city_staff`, `app.is_city_admin` e `app.is_network_admin` (elas cobram o segundo fator). Não confira o papel direto em `user_roles`.
- Trabalhe por etapas do roteiro. Ao fim de cada etapa, resuma o que foi feito e o que o Reinaldo precisa testar.

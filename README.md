# [MARCA] · App de delivery

Plataforma de delivery multi-cidade (Orizona-GO e Leopoldo de Bulhões-GO): app do cliente, app do parceiro, painéis da loja, da cidade e da rede.
Leia o `CLAUDE.md` e a pasta `docs/` para entender o projeto. As telas aprovadas estão em `prototipos/`.

## Estrutura

| Pasta | O que é |
| --- | --- |
| `apps/cliente` | App do cliente (Expo: Android, iOS e web) |
| `apps/parceiro` | App do entregador e motorista (Expo, tema escuro) |
| `apps/paineis` | Site Next.js com `/loja`, `/cidade` e `/rede` |
| `apps/impressora` | Programa que imprime os pedidos na impressora térmica da loja (Windows) |
| `packages/shared` | Regras usadas por todos: dinheiro em centavos, estados do pedido, papéis |
| `packages/ui` | Cores, fonte e medidas da marca |
| `supabase/` | Banco de dados: `migrations/` (tabelas e regras de acesso), `seed/` (dados de teste), `tests/` (testes do banco), `functions/` |

## Do zero no seu computador

1. Instale o [Node.js 22 ou mais novo](https://nodejs.org) e o pnpm: `npm install -g pnpm`.
2. Na pasta do projeto: `pnpm install`.
3. Copie `.env.example` para `.env` e preencha quando chegar a etapa que pede cada chave.

## Banco de dados no seu computador

Precisa do [Docker Desktop](https://www.docker.com/products/docker-desktop/) aberto.

```
pnpm db:start     # liga o banco com os dados de teste (a 1ª vez demora para baixar)
pnpm db:test      # roda os testes de permissão do banco
pnpm db:reset     # apaga tudo e recria com os dados de teste
pnpm db:stop      # desliga
```

O `pnpm db:start` mostra a `API_URL` e a `PUBLISHABLE_KEY`. Crie estes arquivos com elas:

| Arquivo | Conteúdo |
| --- | --- |
| `apps/paineis/.env.local` | `NEXT_PUBLIC_SUPABASE_URL=...` e `NEXT_PUBLIC_SUPABASE_ANON_KEY=...` |
| `apps/cliente/.env.local` | `EXPO_PUBLIC_SUPABASE_URL=...` e `EXPO_PUBLIC_SUPABASE_ANON_KEY=...` |
| `apps/parceiro/.env.local` | igual ao do cliente |

### Pessoas de teste

Todas entram com o código **123456** (nenhum SMS é enviado no computador). Os dados são fictícios.

| Celular | Quem é |
| --- | --- |
| (62) 90000-0001 | Dono da rede (vê as duas cidades) |
| (62) 90000-0002 | Franqueado de Orizona |
| (62) 90000-0003 | Franqueado de Leopoldo de Bulhões |
| (62) 90000-0010 | Operador de Orizona |
| (62) 90000-0004 | Dono da loja Burger da Praça (Orizona) |
| (62) 90000-0005 | Dono da Lanchonete Leopoldo |
| (62) 90000-0006 | Cliente de Orizona |
| (62) 90000-0007 | Cliente de Leopoldo |
| (62) 90000-0008 | Entregador de Orizona |
| (62) 90000-0009 | Entregador de Leopoldo |

## Rodar cada parte

| Comando | Abre |
| --- | --- |
| `pnpm dev:paineis` | Painéis em http://localhost:3000 |
| `pnpm dev:cliente` | App do cliente. Aperte `w` para abrir no navegador ou leia o QR Code com o app Expo Go no celular |
| `pnpm dev:parceiro` | App do parceiro, do mesmo jeito |

## Painel da loja e impressora

- Em `/loja` a loja vê os pedidos ao vivo (lista ou kanban), com som de alerta para pedido novo. Clique em "🔔 Ativar som" uma vez ao abrir.
- O caminho é **Aceitar e imprimir → Pedido pronto → Entreguei ao entregador**. Na retirada, a loja confirma com o código de 4 dígitos que o cliente mostra.
- Recusar e cancelar pedem um motivo. Se o pedido foi pago online, o reembolso segue a regra de pagamento abaixo.
- Ao aceitar, o pedido entra na fila de impressão. O programa `apps/impressora` (veja o README dele) fica aberto no computador do balcão e imprime sozinho. Se a impressora falhar, o pedido continua na fila e sai quando ela voltar.

## Pagamento (Asaas)

Como o dinheiro anda:
- O app nunca manda preço: o banco recalcula itens, taxa do bairro e cupom (`place_order`).
- Pix e cartão: o pedido fica "aguardando pagamento" e só vai para a loja quando o Asaas avisa que caiu (função `asaas-webhook`). Pix não pago em 10 minutos é cancelado.
- A loja tem o tempo da cidade para aceitar (padrão 3 min). Passou do dobro, o pedido é cancelado e o reembolso sai sozinho (função `pagamentos-pendentes`, chamada a cada minuto).
- Cancelou antes da loja aceitar: reembolso automático. Depois do aceite: o reembolso espera a aprovação da cidade.
- Split: a loja recebe subtotal − comissão direto na subconta dela no Asaas (`stores.gateway_account_id`). O resto (comissão + entrega) fica na conta principal, que também paga a tarifa do Asaas.

**No computador, sem chave do Asaas** (modo simulado):
```
printf 'PAGAMENTO_SIMULADO=1\nASAAS_WEBHOOK_TOKEN=teste-local\nCRON_SECRET=teste-local\n' > supabase/functions/.env
npx supabase functions serve --env-file supabase/functions/.env
```
Na tela do pedido aparece o botão "Simular pagamento (só no teste)".

**Na nuvem (sandbox do Asaas):**
1. No Asaas sandbox, crie a chave de API e um webhook apontando para `https://<projeto>.supabase.co/functions/v1/asaas-webhook`, com um token que você inventa, e marque os eventos de cobrança.
2. `npx supabase secrets set ASAAS_API_KEY=... ASAAS_WEBHOOK_TOKEN=<o mesmo token> CRON_SECRET=<outra senha>`
3. `npx supabase functions deploy`
4. No SQL do Supabase: `select vault.create_secret('https://<projeto>.supabase.co', 'project_url'); select vault.create_secret('<mesmo CRON_SECRET>', 'cron_secret');`

## Conferir que está tudo certo

```
pnpm check
```
Roda a checagem de tipos, o lint e os testes de todas as partes. Com o banco ligado, rode também `pnpm db:test`.

Mudou alguma tabela? Crie uma migration nova em `supabase/migrations/` e depois rode `pnpm db:reset && pnpm db:types`.

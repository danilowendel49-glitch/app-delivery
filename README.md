# [MARCA] · App de delivery

Plataforma de delivery multi-cidade (Orizona-GO e Leopoldo de Bulhões-GO): app do cliente, app do parceiro, painéis da loja, da cidade e da rede.
Leia o `CLAUDE.md` e a pasta `docs/` para entender o projeto. As telas aprovadas estão em `prototipos/`.

## Estrutura

| Pasta | O que é |
| --- | --- |
| `apps/cliente` | App do cliente (Expo: Android, iOS e web) |
| `apps/parceiro` | App do entregador e motorista (Expo, tema escuro) |
| `apps/paineis` | Site Next.js com `/loja`, `/cidade` e `/rede` |
| `apps/impressora` | Programa de impressão no Windows (etapa 6) |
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

## Conferir que está tudo certo

```
pnpm check
```
Roda a checagem de tipos, o lint e os testes de todas as partes. Com o banco ligado, rode também `pnpm db:test`.

Mudou alguma tabela? Crie uma migration nova em `supabase/migrations/` e depois rode `pnpm db:reset && pnpm db:types`.

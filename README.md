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
| `supabase/` | Banco de dados: `migrations/`, `functions/`, `seed/` (etapa 2) |

## Do zero no seu computador

1. Instale o [Node.js 22 ou mais novo](https://nodejs.org) e o pnpm: `npm install -g pnpm`.
2. Na pasta do projeto: `pnpm install`.
3. Copie `.env.example` para `.env` e preencha quando chegar a etapa que pede cada chave.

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
Roda a checagem de tipos, o lint e os testes de todas as partes.

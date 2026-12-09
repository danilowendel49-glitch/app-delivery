# Roteiro de construção com o Claude

Cada etapa termina com algo que funciona e pode ser testado. Só passe para a próxima quando a anterior estiver aprovada. Os textos em bloco são para copiar e colar no Claude Code.

## Etapa 0. Preparar (1 dia)

Contas: GitHub, Supabase, Vercel, Expo, Asaas (modo sandbox), Google Cloud (Maps), Sentry. Crie um repositório privado vazio chamado, por exemplo, `app-delivery` e abra no Claude Code. Copie para dentro dele todo o conteúdo deste kit (o `CLAUDE.md` vai na raiz).

```
Leia o CLAUDE.md e todos os arquivos da pasta docs. Depois me explique, em português simples, o que você entendeu do projeto e proponha a estrutura de pastas do monorepo. Não escreva código ainda.
```

## Etapa 1. Base do projeto

```
Crie o monorepo conforme o CLAUDE.md: apps/cliente (Expo), apps/parceiro (Expo), apps/paineis (Next.js com as áreas loja, cidade e rede), packages/shared (tipos e regras), supabase/ (migrations). Configure TypeScript, lint e um README explicando como rodar cada parte. Rode tudo e me mostre que funciona.
```

## Etapa 2. Banco, login e cidades

```
Crie as migrations do Supabase a partir de docs/03-modelo-de-dados.md, com Row Level Security por cidade e papel, e dados de teste de Orizona e Leopoldo de Bulhões (5 lojas fictícias cada). Implemente login por telefone com código. Escreva testes que provem que um usuário de Orizona não enxerga nada de Leopoldo.
```

## Etapa 3. Painel da loja: cardápio

```
Implemente no painel da loja o cadastro de categorias, produtos, grupos de complementos e opções, com fotos, seguindo prototipos/3-painel-loja/Cardapio.dc.html e a seção 6 da especificação.
```

## Etapa 4. App do cliente: vitrine até o carrinho

```
Implemente no app do cliente: cidade pelo GPS, início, loja, produto com complementos e preço ao vivo, carrinho. Siga as telas de prototipos/1-app-cliente. Funcionando também na web.
```

## Etapa 5. Pedido e pagamento

```
Implemente o checkout com endereço no mapa, taxa por bairro, cupom, e pagamento: Pix e cartão pelo Asaas em sandbox com split (seção 5 da especificação), dinheiro e maquininha na entrega. Implemente o ciclo do pedido da seção 3 com webhooks e testes.
```

## Etapa 6. Painel da loja: pedidos e impressão

```
Implemente a tela de pedidos do painel da loja (lista + detalhe, kanban, alerta sonoro, aceitar, avançar status) seguindo prototipos/3-painel-loja/Main.dc.html. Depois crie o app de impressão para Windows que imprime em impressora térmica ESC/POS quando a loja aceita.
```

## Etapa 7. App do parceiro e despacho

```
Implemente o app do entregador (online/offline, oferta com contagem, rota, código de entrega, carteira, metas) seguindo prototipos/2-app-entregador, e o despacho automático da seção 4 da especificação, com testes simulando vários entregadores.
```

## Etapa 8. Painel da cidade

```
Implemente o painel da cidade seguindo prototipos/4-painel-cidade: central de pedidos com alertas, dashboard, repasses de segunda com fechamento automático, lojas e entregadores com aprovação.
```

## Etapa 9. Marketing e automações

```
Implemente cupons, banners, campanhas por gatilho (push e WhatsApp), carrinho abandonado, cashback e indique e ganhe, conforme a seção 7.
```

## Etapa 10. Piloto

Publicar em teste fechado (TestFlight e teste interno do Google Play), 5 a 10 lojas reais de Orizona, 3 entregadores, 2 semanas. Corrigir, depois migrar as demais lojas com a importação por planilha.

## Depois do lançamento

Leopoldo de Bulhões (só criar a cidade), fase 2 (WhatsApp com IA, resumo diário, pacotes, site da loja), fase 3 (corridas, seguindo prototipos/6-corridas-passageiro, e painel da rede, seguindo prototipos/5-painel-rede-franquias).

## Dicas para trabalhar com o Claude

- Uma etapa por conversa. Comece cada conversa pedindo para ele ler o CLAUDE.md.
- Peça sempre: "rode os testes e me mostre funcionando antes de terminar".
- Quando algo ficar diferente do protótipo, mande print e diga o que mudar.
- Nunca cole senhas ou chaves no chat; use os arquivos `.env` que ele vai criar e preencha você mesmo.
- Ao fim de cada etapa, peça um commit com descrição em português.

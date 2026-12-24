# Impressora de pedidos (Windows)

Este é um programa pequeno que fica aberto no computador do balcão. Quando a loja aceita um pedido no painel, ele imprime a comanda sozinho na impressora térmica.

## Como funciona

- Ele entra com o telefone de quem cuida da loja (o mesmo do painel, com código por SMS).
- Se a loja tiver várias impressoras cadastradas no painel (Impressoras: Caixa, Cozinha, Bar...), marque quais ficam neste computador e escolha a impressora do Windows ou o IP de cada uma. Um computador pode atender várias. A cozinha recebe só os itens dela, sem preço; o caixa recebe a comanda completa.
- Na primeira vez, você escolhe:
  - a loja;
  - a impressora: uma instalada no Windows (USB) ou uma de rede, pelo IP, na porta 9100;
  - o papel: 80 mm ou 58 mm;
  - o jeito de imprimir acentos.
- "Imprimir teste" manda uma comanda de exemplo com ç, ã e é. Se os acentos saírem errados, troque para "Português (CP860)" ou "Sem acentos".
- O programa olha a fila (`print_jobs`) a cada 5 segundos e também recebe aviso na hora do banco.
- Se a impressora estiver desligada ou sem papel, aparece um aviso vermelho. O pedido continua na fila e sai sozinho quando a impressora voltar.
- O botão "Reimprimir" do painel manda uma 2ª via, que sai marcada como "2ª via".
- Ele só pega pedidos das últimas 12 horas, para não imprimir pedidos antigos ao ser instalado.

A impressora precisa entender ESC/POS. Quase todas as térmicas de balcão entendem, como Epson TM-T20, Elgin i9, Bematech MP-4200 e as genéricas de 58 mm e 80 mm. Uma impressora USB precisa estar instalada no Windows: o programa manda os comandos direto para ela, em modo RAW.

## Gerar o instalador (no Windows)

1. Instale o [Rust](https://rustup.rs), o Node 22 e o pnpm. O WebView2 já vem no Windows 10 e 11.
2. Na raiz do projeto, rode `pnpm install`.
3. Crie `apps/impressora/.env.local` com:
   ```
   VITE_SUPABASE_URL=https://<projeto>.supabase.co
   VITE_SUPABASE_ANON_KEY=<chave pública (anon) do projeto>
   ```
4. Ainda em `apps/impressora`, rode `pnpm app:build`.
5. O instalador sai em `src-tauri/target/release/bundle/nsis/`. Leve esse arquivo para o computador da loja.

Para testar sem gerar o instalador, use `pnpm app:dev`.

## Arquivos

- `src/main.ts` tem as telas (entrar, configurar, funcionando) e a fila de impressão.
- `src-tauri/src/printer.rs` lista as impressoras do Windows e envia os bytes: RAW pelo spooler, ou TCP porta 9100 para impressora de rede.
- A comanda é montada em `packages/shared/src/escpos.ts` (`buildReceipt`), com testes em `escpos.test.ts`.

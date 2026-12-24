import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";

/**
 * Página HTML da versão web (o site onde o cliente pede pelo navegador).
 * Em português, com descrição para o Google e para a prévia do link no WhatsApp.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="pt-BR">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="description" content="Peça comida, mercado e farmácia das lojas da sua cidade, pelo celular ou pelo computador, e acompanhe a entrega ao vivo." />
        <meta property="og:type" content="website" />
        <meta property="og:locale" content="pt_BR" />
        <meta property="og:description" content="Peça das lojas da sua cidade e acompanhe a entrega ao vivo." />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}

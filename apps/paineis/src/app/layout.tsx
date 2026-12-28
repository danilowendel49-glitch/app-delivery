import { BRAND_NAME } from "@app/shared";
import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import "./torre.css";
import "./acabamento.css";
import "./central.css";
import "./monitor.css";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });

export const metadata: Metadata = {
  title: `${BRAND_NAME} · Painéis`,
  description: "Painel da loja, da cidade e da rede",
};

const THEME_BOOT = `try{if(/^\\/(loja|cidade|rede)(\\/|$)/.test(location.pathname)){var t=localStorage.getItem("painel-tema")||localStorage.getItem("loja-tema");if(t==="escuro"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.dataset.theme="dark"}}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={jakarta.variable} suppressHydrationWarning>
      <head>
        {/* Põe o tema escuro antes de desenhar a tela, só nos painéis (a tela de espera não pisca branco à noite). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>
        {children}
        {/* Cada painel pode virar um app instalado (ícone próprio, janela sem a barra do navegador). */}
        <Script src="/instalar.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}

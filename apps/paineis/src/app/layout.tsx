import { BRAND_NAME } from "@app/shared";
import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import "./torre.css";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });

export const metadata: Metadata = {
  title: `${BRAND_NAME} · Painéis`,
  description: "Painel da loja, da cidade e da rede",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={jakarta.variable}>
      <body>
        {children}
        {/* Cada painel pode virar um app instalado (ícone próprio, janela sem a barra do navegador). */}
        <Script src="/instalar.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}

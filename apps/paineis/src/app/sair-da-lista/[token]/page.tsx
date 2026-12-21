import type { Metadata } from "next";
import { Suspense } from "react";
import { UnsubscribePage } from "./unsubscribe";

export const metadata: Metadata = { title: "Sair da lista de e-mails", robots: { index: false, follow: false } };

/** Página pública do link "não quero mais receber" dos e-mails de promoção: abre sem login. */
export default function Page() {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: 20 }}>Carregando…</p>}>
      <UnsubscribePage />
    </Suspense>
  );
}

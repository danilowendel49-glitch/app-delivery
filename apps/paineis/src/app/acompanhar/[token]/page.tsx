import type { Metadata } from "next";
import { Suspense } from "react";
import { TrackPage } from "./track";

export const metadata: Metadata = { title: "Acompanhar pedido", robots: { index: false, follow: false } };

/** Página pública do link de acompanhamento: abre sem login e sem instalar o app. */
export default function Page() {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: 20 }}>Carregando o pedido…</p>}>
      <TrackPage />
    </Suspense>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { RideTrackPage } from "./track";

export const metadata: Metadata = { title: "Acompanhar encomenda", robots: { index: false, follow: false } };

/** Página pública para quem vai receber a encomenda: abre sem login e sem instalar o app. */
export default function Page() {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: 20 }}>Carregando a encomenda…</p>}>
      <RideTrackPage />
    </Suspense>
  );
}

import type { Metadata } from "next";
import { TrackPage } from "./track";

export const metadata: Metadata = { title: "Acompanhar pedido", robots: { index: false, follow: false } };

/** Página pública do link de acompanhamento: abre sem login e sem instalar o app. */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TrackPage token={token} />;
}

"use client";

// Erro que derrubou a tela inteira: registra no Sentry (se ligado) e mostra uma saída em português.
import { useEffect } from "react";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) void import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error)).catch(() => {});
  }, [error]);
  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#F6F6F8", color: "#1B1B1F", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22 }}>Algo deu errado nesta tela</h1>
          <p style={{ color: "#6b6b76" }}>Já registramos o problema. Tente de novo; se continuar, recarregue a página.</p>
          <button onClick={() => retry()} style={{ background: "#E8461A", color: "#fff", border: 0, borderRadius: 999, padding: "12px 22px", fontWeight: 700, cursor: "pointer" }}>Tentar de novo</button>
        </main>
      </body>
    </html>
  );
}

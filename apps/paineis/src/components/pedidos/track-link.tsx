"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase";

/** Copia o link de acompanhamento do pedido, para colar no WhatsApp do cliente. */
export function TrackLinkButton({ orderId, number, small }: { orderId: string; number: number; small?: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [link, setLink] = useState<string | null>(null);

  const copy = async () => {
    setState("busy");
    const { data, error } = await getSupabase().rpc("order_track_link", { order_id: orderId });
    if (error || !data) return setState("error");
    const url = `${window.location.origin}/acompanhar/${data}`;
    setLink(url);
    try {
      await navigator.clipboard.writeText(`Acompanhe o seu pedido #${number} por aqui: ${url}`);
      setState("done");
    } catch {
      // Navegador sem permissão de copiar: mostra o link para copiar na mão
      setState("error");
    }
  };

  return (
    <span style={{ display: "inline-grid", gap: 4 }}>
      <button className={small ? "btn sm" : "btn"} onClick={() => void copy()} disabled={state === "busy"}>
        {state === "done" ? "Link copiado" : "Copiar link de acompanhamento"}
      </button>
      {state === "done" ? <span className="muted small-up">Cole no WhatsApp do cliente. Abre sem instalar o app.</span> : null}
      {state === "error" ? <span className="muted small-up">{link ? `Copie o link: ${link}` : "Não deu para gerar o link agora."}</span> : null}
    </span>
  );
}

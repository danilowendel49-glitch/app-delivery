"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { getSupabase } from "@/lib/supabase";

// A saída só acontece quando a pessoa aperta o botão: programas de e-mail abrem os links sozinhos
// para conferir, e isso não pode tirar ninguém da lista sem querer.
export function UnsubscribePage() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<"ask" | "busy" | "done" | "unknown" | "error">("ask");

  const leave = async () => {
    setState("busy");
    const { data, error } = await getSupabase(null).rpc("email_unsubscribe", { token });
    setState(error ? "error" : data ? "done" : "unknown");
  };

  return (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: 20, display: "grid", gap: 14 }}>
      <p className="muted" style={{ margin: 0, fontWeight: 700 }}>[MARCA]</p>
      <div className="card stack" role="status">
        {state === "done" ? (
          <>
            <h1 className="h1">Pronto, você saiu da lista</h1>
            <p className="muted">Não vamos mais mandar promoções para o seu e-mail. Se mudar de ideia, é só ligar de novo no app, em Carteira.</p>
          </>
        ) : state === "unknown" ? (
          <>
            <h1 className="h1">Link não encontrado</h1>
            <p className="muted">Confira se o link veio inteiro no e-mail. Você também pode desligar as promoções no app, em Carteira.</p>
          </>
        ) : (
          <>
            <h1 className="h1">Sair da lista de e-mails</h1>
            <p className="muted">Você deixa de receber promoções por e-mail. Avisos sobre os seus pedidos continuam normalmente.</p>
            {state === "error" ? <p className="error">Não deu para concluir agora. Tente de novo em instantes.</p> : null}
            <button className="btn primary" disabled={state === "busy"} onClick={leave}>{state === "busy" ? "Saindo…" : "Não quero mais receber"}</button>
          </>
        )}
      </div>
    </main>
  );
}

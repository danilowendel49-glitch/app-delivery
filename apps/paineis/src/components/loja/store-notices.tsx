"use client";

// Janela com os avisos da central que a loja ainda não leu. Com "precisa aceitar", só fecha com
// "Li e concordo"; sem, com "Entendi". Fica registrado quem leu e quando.
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Notice = { id: string; title: string; body: string; must_accept: boolean; created_at: string };

export function StoreNotices({ storeId }: { storeId: string }) {
  const [list, setList] = useState<Notice[]>([]);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("store_pending_notices", { store: storeId }).then(({ data }) => {
      if (active) setList((data ?? []) as unknown as Notice[]);
    });
    void load();
    // Confere de novo a cada 5 minutos: aviso novo aparece sem recarregar o painel
    const t = setInterval(load, 5 * 60_000);
    return () => { active = false; clearInterval(t); };
  }, [storeId, version]);

  const n = list[0];
  if (!n) return null;
  const accept = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await getSupabase().rpc("store_accept_notice", { notice_id: n.id, store: storeId });
    setBusy(false);
    if (e) return setError(e.message);
    setVersion((v) => v + 1);
  };
  const date = new Date(n.created_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

  return (
    <div className="drawer-bg" style={{ justifyContent: "center", alignItems: "center" }}>
      <div className="card stack" role="alertdialog" aria-modal="true" aria-labelledby="aviso-titulo" style={{ width: "min(520px, 92vw)", maxHeight: "86vh", overflowY: "auto" }}>
        <p className="muted small-up">Aviso da central · {date}{list.length > 1 ? ` · 1 de ${list.length}` : ""}</p>
        <h2 id="aviso-titulo" className="h1">{n.title}</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>{n.body}</p>
        {error ? <p className="error">{error}</p> : null}
        <button className="btn primary" disabled={busy} onClick={() => void accept()}>{n.must_accept ? "Li e concordo" : "Entendi"}</button>
      </div>
    </div>
  );
}

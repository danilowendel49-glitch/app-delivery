"use client";

// Janela de confirmação e aviso "feito" do painel. Fica uma vez só na moldura (PanelShell).
import { useEffect, useRef } from "react";
import { answerAsk, dismissToast, useAsk } from "@/lib/ask";
import { Ico } from "@/components/viz";

export function AskHost() {
  const { ask, toast } = useAsk();
  const okRef = useRef<HTMLButtonElement>(null);
  const backTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!ask) return;
    backTo.current = document.activeElement as HTMLElement | null;
    // Em ação de apagar, o foco fica no "voltar" para um Enter sem querer não apagar nada.
    const t = setTimeout(() => (ask.danger ? document.querySelector<HTMLButtonElement>(".ask-box .ask-cancel") : okRef.current)?.focus(), 0);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); answerAsk(null); } };
    document.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); document.removeEventListener("keydown", onKey); backTo.current?.focus?.(); };
  }, [ask]);

  return (
    <>
      {ask ? (
        <div className="ask-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) answerAsk(null); }}>
          <div className="ask-box" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-text">
            <h2 id="ask-title">{ask.title ?? (ask.danger ? "Tem certeza?" : "Confirmar")}</h2>
            <p id="ask-text">{ask.text}</p>
            <div className="ask-actions">
              <button className="btn ask-cancel" onClick={() => answerAsk("cancel")}>{ask.cancel ?? "Voltar"}</button>
              <button ref={okRef} className={`btn ${ask.danger ? "danger-fill" : "primary"}`} onClick={() => answerAsk("ok")}>{ask.ok ?? "Confirmar"}</button>
            </div>
          </div>
        </div>
      ) : null}
      {toast ? (
        <div key={toast.id} className={`app-toast${toast.error ? " error" : ""}`} role="status" aria-live="polite">
          <Ico name={toast.error ? "alerta" : "pronto"} size={16} />
          <span>{toast.text}</span>
          <button className="app-toast-x" aria-label="Fechar aviso" onClick={dismissToast}><Ico name="fechar" size={14} /></button>
        </div>
      ) : null}
    </>
  );
}

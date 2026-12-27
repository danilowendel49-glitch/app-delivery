"use client";

// Resumo do dia por WhatsApp (Taxas e regras > Regras): chave de ligar e prévia do que sai às 8h.
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Preview = {
  day: string; enabled: boolean; city_message: string | null;
  stores: { store: string; message: string; has_owner: boolean }[];
  recent: { at: string; to: string | null; status: string; kind: "loja" | "cidade" }[];
};

const STATUS: Record<string, string> = {
  pendente: "na fila", enviado: "enviado", simulado: "simulado (sem chave do WhatsApp)", sem_contato: "sem telefone", falhou: "falhou",
};
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

export function DailySummaryCard({ cityId, enabled, canEdit, onToggle }: {
  cityId: string; enabled: boolean; canEdit: boolean; onToggle: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ key: string; data: Preview | null; error: string | null } | null>(null);
  const key = `${cityId}:${enabled}`;

  useEffect(() => {
    if (!open) return;
    let active = true;
    getSupabase().rpc("city_summary_preview", { city: cityId }).then(({ data, error }) => {
      if (active) setState({ key, data: (data as unknown as Preview) ?? null, error: error ? "Não deu para carregar a prévia." : null });
    });
    return () => {
      active = false;
    };
  }, [open, cityId, key]);

  const preview = state?.key === key ? state : null;
  return (
    <>
      <div className="row">
        <div>
          <strong>Resumo do dia por WhatsApp</strong>
          <div className="muted small-up">
            Todo dia às 8h, o dono de cada loja recebe o resumo de ontem da loja dele e o franqueado recebe o da cidade.
            Sem a chave do WhatsApp, a mensagem fica só simulada. Não leva dado de cliente.
          </div>
        </div>
        <div className="row-left">
          <label className="check">
            <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => onToggle(e.target.checked)} aria-label="Resumo do dia por WhatsApp" />
            {enabled ? "Ligado" : "Desligado"}
          </label>
          <button className="btn sm" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Fechar prévia" : "Ver prévia"}</button>
        </div>
      </div>
      {open ? (
        <div className="stack" aria-label="Prévia do resumo do dia">
          {!preview ? <Loading /> : preview.error || !preview.data ? <p className="error-text">{preview.error}</p> : (
            <>
              <div className="tip">
                <strong>Para o franqueado</strong>
                <span>{preview.data.city_message ?? "Ontem não teve movimento na cidade, então nada seria enviado."}</span>
              </div>
              {preview.data.stores.map((s) => (
                <div key={s.store} className="tip">
                  <strong>Para o dono da {s.store}{s.has_owner ? "" : " (loja sem dono cadastrado, não recebe)"}</strong>
                  <span>{s.message}</span>
                </div>
              ))}
              {preview.data.recent.length > 0 ? (
                <table className="table">
                  <thead><tr><th>Últimos envios</th><th>Para</th><th>Tipo</th><th>Situação</th></tr></thead>
                  <tbody>
                    {preview.data.recent.map((r, i) => (
                      <tr key={i}><td>{when(r.at)}</td><td>{r.to ?? "—"}</td><td>{r.kind === "loja" ? "Loja" : "Cidade"}</td><td>{STATUS[r.status] ?? r.status}</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="muted small-up">Nenhum resumo enviado ainda.</p>}
            </>
          )}
        </div>
      ) : null}
    </>
  );
}

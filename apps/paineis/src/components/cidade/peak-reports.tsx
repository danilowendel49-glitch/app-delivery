"use client";

// Resumo do pico: aparece sozinho quando o movimento baixa (o gestor também recebe no WhatsApp).
// Mostra o pico de agora, se houver, e os últimos 10, com o que travou e dicas para o próximo.
import { useEffect, useState } from "react";
import { formatBRL, peakActionsText, peakLatePercent, peakTips, plural, type PeakSummary } from "@app/shared";
import { getSupabase } from "@/lib/supabase";

type Summary = PeakSummary & { had_window?: boolean };
type Report = { id: string; started_at: string; ended_at: string; summary: Summary };
export type PeakReports = { current: { started_at: string; summary: Summary } | null; reports: Report[] };

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit" });
const length = (a: string, b: string) => {
  const m = Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m} min`;
};

export function usePeakReports(cityId: string, version = 0) {
  const [data, setData] = useState<PeakReports | null>(null);
  useEffect(() => {
    let active = true;
    void getSupabase().rpc("city_peak_reports", { city: cityId }).then(({ data: d }) => { if (active && d) setData(d as unknown as PeakReports); });
    return () => { active = false; };
  }, [cityId, version]);
  return data;
}

function Numbers({ s }: { s: Summary }) {
  const late = peakLatePercent(s);
  return (
    <div className="peak-nums">
      <div><strong>{s.orders}</strong><span>pedidos</span></div>
      <div><strong>{s.delivered}</strong><span>entregues</span></div>
      <div className={late >= 20 ? "bad" : late >= 10 ? "warn" : ""}><strong>{s.late}</strong><span>atrasados{s.delivered ? ` (${late}%)` : ""}</span></div>
      <div className={s.cancelled ? "warn" : ""}><strong>{s.cancelled}</strong><span>{s.cancelled === 1 ? "cancelado" : "cancelados"}</span></div>
      <div><strong>{s.avg_minutes != null ? `${s.avg_minutes} min` : "–"}</strong><span>do pedido à entrega</span></div>
      <div><strong>{formatBRL(s.sales_cents)}</strong><span>em vendas</span></div>
      <div><strong>{s.partners}</strong><span>{s.partners === 1 ? "entregador" : "entregadores"}</span></div>
      {s.parcels || s.rides ? <div><strong>{s.parcels} · {s.rides}</strong><span>encomendas · corridas</span></div> : null}
    </div>
  );
}

function Details({ s }: { s: Summary }) {
  const acts = peakActionsText(s.actions ?? {});
  const tips = peakTips(s, { hadWindow: Boolean(s.had_window) });
  return (
    <div className="peak-details">
      {s.late_stores.length ? <p><strong>Mais atrasos:</strong> {s.late_stores.map((x) => `${x.name} (${x.late})`).join(", ")}</p> : null}
      {s.cancel_reasons.length ? <p><strong>Motivos de cancelamento:</strong> {s.cancel_reasons.map((x) => `${x.reason} (${x.n})`).join(", ")}</p> : null}
      {acts.length ? <p><strong>O que a central fez:</strong> {acts.join(". ")}.</p> : null}
      {tips.length ? (
        <div className="peak-tips"><strong>Para o próximo pico</strong><ul>{tips.map((t) => <li key={t}>{t}</li>)}</ul></div>
      ) : <p className="muted">Nada travou de forma fora do normal neste pico.</p>}
    </div>
  );
}

export function PeakReportsCard({ cityId, version }: { cityId: string; version: number }) {
  const data = usePeakReports(cityId, version);
  if (!data) return null;
  return (
    <section className="card stack" id="resumos" style={{ marginTop: 16 }}>
      <strong>Resumos do pico</strong>
      <span className="muted small-up">Quando o pico acaba (horário cadastrado, movimento alto ou bônus ligado na hora), o resumo aparece aqui e vai para o seu WhatsApp. Pico de menos de 15 minutos não conta.</span>
      {data.current ? (
        <div className="peak-report live">
          <p className="peak-when"><span className="sla warn">em andamento</span> desde {hm.format(new Date(data.current.started_at))}</p>
          <Numbers s={data.current.summary} />
        </div>
      ) : null}
      {data.reports.length === 0 && !data.current ? <p className="muted">Nenhum pico ainda. O primeiro resumo aparece quando o próximo pico acabar.</p> : null}
      {data.reports.map((r, i) => (
        <details key={r.id} className="peak-report" open={i === 0}>
          <summary className="peak-when">
            <strong>{day.format(new Date(r.started_at))}</strong>, {hm.format(new Date(r.started_at))} às {hm.format(new Date(r.ended_at))}
            <span className="muted"> · {length(r.started_at, r.ended_at)} · {plural(r.summary.orders, "pedido", "pedidos")}</span>
          </summary>
          <Numbers s={r.summary} />
          <Details s={r.summary} />
        </details>
      ))}
    </section>
  );
}

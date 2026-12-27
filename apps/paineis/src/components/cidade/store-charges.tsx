"use client";

// Cobranças das lojas: fechamentos com saldo negativo, com vencimento. Sem multa nem juros;
// a loja é avisada no vencimento e bloqueada sozinha no dia seguinte, e volta quando a central recebe.
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";

type Charge = {
  id: string; store: string; week: string; period_end: string; frequency: string; amount_cents: number; status: string;
  due_date: string; paid_at: string | null; state: "em_aberto" | "vencida" | "recebida"; store_blocked: boolean;
};
const FILTERS = [["em_aberto", "Em aberto"], ["vencida", "Vencidas"], ["recebida", "Recebidas"]] as const;
const FREQUENCY: Record<string, string> = { semanal: "Semanal", quinzenal: "Quinzenal", mensal: "Mensal" };
const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export function StoreCharges() {
  const { city } = useCity();
  const [rows, setRows] = useState<Charge[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("em_aberto");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_store_charges", { city: city.id }).then(({ data, error: err }) => {
      if (!active) return;
      if (err) setError(err.message); else setRows((data ?? []) as unknown as Charge[]);
    });
    return () => { active = false; };
  }, [city.id, version]);

  const mark = async (id: string, status: string) => {
    setBusy(true);
    const { error: err } = await getSupabase().rpc("city_mark_payouts", { ids: [id], status });
    setBusy(false);
    setError(err ? err.message : null);
    setVersion((v) => v + 1);
  };

  const count = (s: string) => (rows ?? []).filter((r) => r.state === s).length;
  const shown = (rows ?? []).filter((r) => r.state === filter);
  return (
    <section className="mt-32">
      <div className="row">
        <div><h2 className="h2">Cobranças das lojas</h2>
          <p className="muted">Loja que ficou com mais dinheiro do que era dela. Vence no prazo de repasse da loja, sem multa nem juros. No vencimento a loja é avisada e no dia seguinte é bloqueada sozinha; ao marcar como recebida, ela volta.</p></div>
        <div className="seg">
          {FILTERS.map(([k, label]) => <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{label} ({count(k)})</button>)}
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <Loading kind="table" /> : (
        <table className="table" aria-label="Cobranças das lojas">
          <thead><tr><th>Loja</th><th>Período</th><th>Prazo</th><th>Valor</th><th>Vencimento</th><th>Situação</th><th /></tr></thead>
          <tbody>
            {shown.length === 0 ? <tr><td colSpan={7} className="muted td-empty">Nenhuma cobrança aqui.</td></tr> : null}
            {shown.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.store}</strong>{r.store_blocked ? <span className="sla late ml-8">loja bloqueada</span> : null}</td>
                <td>{day(r.week)} a {day(r.period_end)}</td>
                <td>{FREQUENCY[r.frequency] ?? r.frequency}</td>
                <td><strong>{brl(r.amount_cents)}</strong></td>
                <td>{day(r.due_date)}</td>
                <td>{r.state === "recebida" ? `Recebida${r.paid_at ? ` em ${day(r.paid_at)}` : ""}` : r.state === "vencida" ? "Vencida" : r.status === "cobranca_enviada" ? "Cobrança enviada" : "Em aberto"}</td>
                <td>{r.state === "recebida" ? null : (
                  <span className="row-left">
                    {r.status !== "cobranca_enviada" ? <button className="btn sm" disabled={busy} onClick={() => void mark(r.id, "cobranca_enviada")}>Cobrar por Pix</button> : null}
                    <button className="btn sm primary" disabled={busy} onClick={() => void mark(r.id, "recebido")}>Recebi</button>
                  </span>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

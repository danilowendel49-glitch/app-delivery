"use client";

// Extrato geral da fidelidade (lote 7): todos os lançamentos de cashback e indicação dos clientes
// da cidade num período, com total por tipo e planilha.
import { centsToCsv, formatBRL, toCSV, type CsvColumn } from "@app/shared";
import { useEffect, useState } from "react";
import { todaySP } from "@/components/pedidos/status";
import { getSupabase } from "@/lib/supabase";
import { shortName, useCity } from "./city-context";

type Entry = { id: string; at: string; kind: string; cents: number; customer: string; order_number: number | null; store: string | null };
type Ledger = { totals: Record<string, { count: number; cents: number }>; entries: Entry[]; limited: boolean };

export const LOYALTY_KIND: Record<string, string> = {
  cashback: "Cashback ganho", cashback_usado: "Cashback usado", cashback_devolvido: "Cashback devolvido (pedido cancelado)",
  indicacao: "Quem indicou ganhou", indicacao_boas_vindas: "Boas-vindas do indicado",
};
const kindLabel = (k: string) => LOYALTY_KIND[k] ?? k.replace(/_/g, " ");
const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

const COLS: CsvColumn<Entry>[] = [
  { header: "Data", value: (e) => when(e.at) }, { header: "Tipo", value: (e) => kindLabel(e.kind) },
  { header: "Cliente", value: (e) => shortName(e.customer) }, { header: "Pedido", value: (e) => (e.order_number ? `#${e.order_number}` : "") },
  { header: "Loja", value: (e) => e.store?.replace(/\s*\(teste\)/i, "") ?? "" }, { header: "Valor (R$)", value: (e) => centsToCsv(e.cents) },
];

export function LoyaltyPage() {
  const { city } = useCity();
  const today = todaySP();
  const [range, setRange] = useState({ from: shift(today, -29), to: today });
  const [kind, setKind] = useState("todos");
  const [data, setData] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_loyalty_ledger", { city: city.id, from_day: range.from, to_day: range.to }).then(({ data: d, error: e }) => {
      if (!active) return;
      setError(e?.message ?? null);
      setData((d ?? null) as unknown as Ledger | null);
    });
    return () => { active = false; };
  }, [city.id, range.from, range.to]);

  const rows = (data?.entries ?? []).filter((e) => kind === "todos" || e.kind === kind);
  const totals = Object.entries(data?.totals ?? {});
  const credit = totals.filter(([, t]) => t.cents > 0).reduce((s, [, t]) => s + t.cents, 0);
  const debit = totals.filter(([, t]) => t.cents < 0).reduce((s, [, t]) => s + t.cents, 0);
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCSV(rows, COLS)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `fidelidade-${range.from}-a-${range.to}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · cashback e indicação de todos os clientes</p><h1 className="h1">Extrato da fidelidade</h1></div>
        <div className="row-left">
          <button className="btn" onClick={() => setRange({ from: shift(today, -6), to: today })}>7 dias</button>
          <button className="btn" onClick={() => setRange({ from: shift(today, -29), to: today })}>30 dias</button>
          <label className="field">De<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
          <label className="field">Até<input type="date" value={range.to} min={range.from} max={today} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="kpis">
        <div className="card kpi"><p>Créditos aos clientes</p><strong>{formatBRL(credit)}</strong><p>cashback e indicação</p></div>
        <div className="card kpi"><p>Usado nos pedidos</p><strong>{formatBRL(-debit)}</strong><p>descontado da carteira</p></div>
        {totals.map(([k, t]) => <div key={k} className="card kpi"><p>{kindLabel(k)}</p><strong>{formatBRL(t.cents)}</strong><p>{t.count} {t.count === 1 ? "lançamento" : "lançamentos"}</p></div>)}
      </div>
      <div className="row mt-20">
        <label className="field">Tipo
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="todos">Todos</option>
            {totals.map(([k]) => <option key={k} value={k}>{kindLabel(k)}</option>)}
          </select>
        </label>
        <button className="btn" onClick={download} disabled={rows.length === 0}>Baixar planilha</button>
      </div>
      <div className="ox-auto">
        <table className="table" aria-label="Extrato da fidelidade">
          <thead><tr>{COLS.map((c, n) => <th key={c.header} className={n === COLS.length - 1 ? "num" : undefined}>{c.header.replace(" (R$)", "")}</th>)}</tr></thead>
          <tbody>
            {!data ? <tr><td colSpan={COLS.length} className="muted td-loading">Carregando…</td></tr> : rows.length === 0 ? <tr><td colSpan={COLS.length} className="muted">Nada neste período.</td></tr> : null}
            {rows.map((e) => (
              <tr key={e.id}>
                <td>{when(e.at)}</td><td>{kindLabel(e.kind)}</td><td>{shortName(e.customer)}</td><td>{e.order_number ? `#${e.order_number}` : ""}</td>
                <td>{e.store?.replace(/\s*\(teste\)/i, "") ?? ""}</td><td className={`num ${e.cents < 0 ? "error-text" : "ok-text"}`}>{formatBRL(e.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data?.limited ? <p className="muted">Mostrando os 2.000 lançamentos mais recentes. Escolha um período menor para ver todos.</p> : null}
    </>
  );
}

"use client";

// Notas do mês (etapa 1 do Emissor de NFS-e): a comissão do mês de cada loja e o arquivo que o
// emissor atual lê no lugar do relatório de repasse. A emissão continua no computador da operação.
import { useEffect, useState } from "react";
import { buildInvoiceReport, invoiceStores } from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";
import { Ico } from "@/components/viz";

type Store = { id: string; name: string; orders: number; sales_cents: number; commission_cents: number; issued_at: string | null };
type Month = { month: string; month_end: string; this_month: string; can_mark: boolean; city_name: string; stores: Store[] };

const addMonths = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n, 1);
  return d.toISOString().slice(0, 10);
};
const monthName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function InvoicesPage() {
  const { city } = useCity();
  const [month, setMonth] = useState<string | null>(null);
  const [data, setData] = useState<Month | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_invoices_month", month ? { city: city.id, month } : { city: city.id }).then(({ data: d, error: err }) => {
      if (!active) return;
      if (err) setError(err.message);
      else setData(d as unknown as Month);
    });
    return () => { active = false; };
  }, [city.id, month, version]);

  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">Somando a comissão do mês…</p>;

  const billable = invoiceStores(data.stores);
  const pending = billable.filter((s) => !s.issued_at);
  const total = billable.reduce((a, s) => a + s.commission_cents, 0);
  const partial = data.month === data.this_month;

  const mark = async (s: Store, issued: boolean) => {
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().rpc("city_mark_invoice", { store: s.id, month: data.month, issued });
    setBusy(false);
    if (err) setError(err.message);
    setVersion((v) => v + 1);
  };

  const download = () => {
    const text = buildInvoiceReport({ monthStart: data.month, monthEnd: data.month_end, stores: pending });
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `relatorio-notas-${data.city_name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${data.month.slice(0, 7)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="row">
        <div>
          <p className="muted">
            <button className="linkbtn" onClick={() => setMonth(addMonths(data.month, -1))} aria-label="Mês anterior"><Ico name="voltar" size={16} /></button>{" "}
            <strong>{monthName(data.month)}</strong>{partial ? " · mês em andamento" : ""}{" "}
            <button className="linkbtn" disabled={data.month >= data.this_month} onClick={() => setMonth(addMonths(data.month, 1))} aria-label="Próximo mês"><Ico name="avancar" size={16} /></button>
          </p>
          <h1 className="h1">Notas do mês</h1>
        </div>
        <button className="btn primary" disabled={pending.length === 0} onClick={download}>
          {pending.length === 0 ? "Nenhuma nota a emitir" : `Baixar arquivo para o emissor (${pending.length})`}
        </button>
      </div>

      <div className="kpis">
        <div className="card kpi"><p>Comissão do mês</p><strong>{brl(total)}</strong><p>valor total das notas</p></div>
        <div className="card kpi"><p>Lojas com nota</p><strong>{billable.length}</strong><p>uma nota por loja</p></div>
        <div className="card kpi"><p>Já emitidas</p><strong>{billable.length - pending.length}</strong><p>{pending.length} a emitir</p></div>
      </div>

      <div className="tip">
        <strong>Como usar</strong>
        <span>
          Baixe o arquivo e arraste para o Emissor de NFS-e, no lugar do relatório de repasse. A nota de cada loja sai pelo valor da comissão.
          Os dados fiscais das lojas e o certificado continuam no emissor. Depois de emitir, marque aqui para a loja não entrar de novo no arquivo.
          {partial ? ` Este mês ainda não fechou: os valores vão até hoje. Emita depois do dia ${ddmm(data.month_end)}.` : ""}
        </span>
      </div>
      {error ? <p className="error">{error}</p> : null}

      <table className="table">
        <thead><tr><th>Loja</th><th>Pedidos entregues</th><th>Vendas (produtos)</th><th>Comissão (valor da nota)</th><th>Situação</th><th /></tr></thead>
        <tbody>
          {data.stores.length === 0 ? <tr><td colSpan={6} className="muted td-empty">Nenhuma loja com pedido entregue neste mês.</td></tr> : null}
          {data.stores.map((s) => (
            <tr key={s.id}>
              <td><strong>{s.name}</strong></td>
              <td>{s.orders}</td>
              <td className="price">{brl(s.sales_cents)}</td>
              <td className="price"><strong>{brl(s.commission_cents)}</strong></td>
              <td>
                {s.issued_at ? <span className="tag pay-paid">Já emitida</span>
                  : s.commission_cents > 0 ? <span className="tag cash-aguardando">A emitir</span>
                  : <span className="muted small-up">sem comissão, sem nota</span>}
              </td>
              <td>
                {!data.can_mark ? <span className="muted small-up">só o franqueado marca</span>
                  : s.issued_at ? <button className="linkbtn" disabled={busy} onClick={() => mark(s, false)}>desmarcar</button>
                  : s.commission_cents > 0 ? <button className="btn sm" disabled={busy} onClick={() => mark(s, true)}>Marcar como emitida</button>
                  : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

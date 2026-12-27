"use client";

// Relatórios da cidade: vendas, lojas, cancelamentos, entregadores, cupons, produtos e pagamentos,
// por período, cada um com a sua planilha.
import { Loading } from "@/components/ui";
import { useEffect, useState } from "react";
import { centsToCsv, formatBRL, reportFileName, toCSV, type CsvColumn } from "@app/shared";
import { PdfButton, PrintHeader, ReportsDetail } from "@/components/reports-detail";
import { SOURCE_LABEL, payLabel, statusInfo, todaySP } from "@/components/pedidos/status";
import { getSupabase } from "@/lib/supabase";
import { useCity } from "./city-context";

type Day = { day: string; orders: number; sold_cents: number; commission_cents: number; delivery_fee_cents: number; discount_cents: number; lost: number; avg_total_min: number | null };
type Store = { id: string; name: string; orders: number; sold_cents: number; subtotal_cents: number; commission_cents: number; discount_store_cents: number; lost_by_store: number; lost_other: number; avg_prep_min: number | null };
type Missed = { id: string; name: string; missed: number; missed_cents: number; received: number };
type Cancel = { status: string; reason: string; orders: number; lost_cents: number; unattended_fee_cents: number };
type Partner = { id: string; name: string; deliveries: number; paid_cents: number; km: number; avg_route_min: number | null };
type Coupon = { code: string; title: string | null; store_coupon: boolean; orders: number; discount_cents: number; discount_store_cents: number; sold_cents: number };
type Product = { name: string; store: string; quantity: number; total_cents: number };
type Payment = { method: string; source: string; orders: number; sold_cents: number };
type Reports = {
  totals: { orders: number; sold_cents: number; commission_cents: number; delivery_fee_cents: number; discount_cents: number; lost: number; lost_cents: number; avg_prep_min: number | null; avg_route_min: number | null; avg_total_min: number | null };
  days: Day[]; stores: Store[]; missed: Missed[]; cancellations: Cancel[]; partners: Partner[]; coupons: Coupon[]; products: Product[]; payments: Payment[];
};

const TABS = [["days", "Vendas por dia"], ["stores", "Lojas"], ["missed", "Pedidos perdidos"], ["cancellations", "Cancelamentos"], ["partners", "Entregadores"], ["coupons", "Cupons"], ["products", "Produtos"], ["payments", "Pagamentos"]] as const;
type Tab = (typeof TABS)[number][0];
type Col<T> = CsvColumn<T> & { show?: (row: T) => string | number };

const FILE: Record<Tab, string> = { days: "vendas-por-dia", stores: "lojas", missed: "pedidos-perdidos-sem-aceite", cancellations: "cancelamentos", partners: "entregadores", coupons: "cupons", products: "produtos", payments: "pagamentos" };
const dayBr = (d: string) => d.split("-").reverse().join("/");
const min = (v: number | null) => (v === null ? "" : `${String(v).replace(".", ",")} min`);
const money = <T,>(header: string, get: (r: T) => number): Col<T> => ({ header: `${header} (R$)`, value: (r) => centsToCsv(get(r)), show: (r) => formatBRL(get(r)) });
const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const COLS: { [K in Tab]: Col<Reports[K][number]>[] } = {
  days: [
    { header: "Dia", value: (r) => dayBr(r.day) }, { header: "Pedidos vendidos", value: (r) => r.orders },
    money("Vendido", (r) => r.sold_cents), money("Comissão", (r) => r.commission_cents), money("Taxa de entrega", (r) => r.delivery_fee_cents),
    money("Descontos", (r) => r.discount_cents), { header: "Cancelados", value: (r) => r.lost },
    { header: "Tempo médio até entregar (min)", value: (r) => r.avg_total_min, show: (r) => min(r.avg_total_min) },
  ],
  stores: [
    { header: "Loja", value: (r) => r.name }, { header: "Pedidos vendidos", value: (r) => r.orders },
    money("Vendido", (r) => r.sold_cents), money("Produtos", (r) => r.subtotal_cents), money("Comissão", (r) => r.commission_cents),
    money("Cupom pago pela loja", (r) => r.discount_store_cents),
    { header: "Cancelados ou recusados pela loja", value: (r) => r.lost_by_store }, { header: "Outros cancelamentos", value: (r) => r.lost_other },
    { header: "Tempo médio de preparo (min)", value: (r) => r.avg_prep_min, show: (r) => min(r.avg_prep_min) },
  ],
  missed: [
    { header: "Loja", value: (r) => r.name }, { header: "Perdidos por falta de aceite", value: (r) => r.missed },
    money("Valor perdido", (r) => r.missed_cents), { header: "Pedidos recebidos", value: (r) => r.received },
    { header: "Perdidos a cada 100 recebidos", value: (r) => (r.received ? Math.round((r.missed * 100) / r.received) : 0) },
  ],
  cancellations: [
    { header: "Quem cancelou", value: (r) => statusInfo(r.status).label }, { header: "Motivo", value: (r) => r.reason },
    { header: "Pedidos", value: (r) => r.orders }, money("Valor perdido", (r) => r.lost_cents), money("Taxa Não atendido", (r) => r.unattended_fee_cents),
  ],
  partners: [
    { header: "Entregador", value: (r) => r.name }, { header: "Entregas", value: (r) => r.deliveries },
    money("Ganhos", (r) => r.paid_cents), { header: "Distância (km)", value: (r) => r.km, show: (r) => `${String(r.km).replace(".", ",")} km` },
    { header: "Tempo médio da loja ao cliente (min)", value: (r) => r.avg_route_min, show: (r) => min(r.avg_route_min) },
  ],
  coupons: [
    { header: "Cupom", value: (r) => r.code }, { header: "Nome", value: (r) => r.title ?? "" },
    { header: "De quem é", value: (r) => (r.store_coupon ? "Loja" : "Operação") }, { header: "Pedidos", value: (r) => r.orders },
    money("Desconto dado", (r) => r.discount_cents), money("Parte paga pela loja", (r) => r.discount_store_cents), money("Vendido com o cupom", (r) => r.sold_cents),
  ],
  products: [
    { header: "Produto", value: (r) => r.name }, { header: "Loja", value: (r) => r.store },
    { header: "Quantidade", value: (r) => r.quantity }, money("Vendido", (r) => r.total_cents),
  ],
  payments: [
    { header: "Forma de pagamento", value: (r) => payLabel(r.method) }, { header: "Origem", value: (r) => SOURCE_LABEL[r.source] ?? r.source },
    { header: "Pedidos", value: (r) => r.orders }, money("Vendido", (r) => r.sold_cents),
  ],
};

export function CityReportsPage() {
  const { city } = useCity();
  const today = todaySP();
  const [range, setRange] = useState({ from: shift(today, -6), to: today });
  const [tab, setTab] = useState<Tab>("days");
  const [data, setData] = useState<Reports | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!range.from || !range.to) return;
    getSupabase().rpc("city_reports", { city: city.id, from_day: range.from, to_day: range.to }).then(({ data: d, error: err }) => {
      if (!active) return;
      setLoading(false);
      if (err) { setError(err.message); setData(null); } else { setData(d as unknown as Reports); setError(null); }
    });
    return () => { active = false; };
  }, [city.id, range.from, range.to]);

  const pick = (next: { from: string; to: string }) => { setLoading(true); setRange(next); };
  const rows = (data ? data[tab] : []) as Reports[Tab][number][];
  const cols = COLS[tab] as Col<Reports[Tab][number]>[];
  const label = TABS.find(([k]) => k === tab)![1];

  const download = () => {
    const url = URL.createObjectURL(new Blob([toCSV(rows, cols)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `relatorio-${FILE[tab]}-${range.from}-a-${range.to}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const t = data?.totals;
  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name}</p><h1 className="h1">Relatórios</h1></div>
        <PrintHeader title={`Relatórios · ${city.name}`} subtitle={`De ${dayBr(range.from)} a ${dayBr(range.to)}`} />
        <div className="row-left">
          <PdfButton fileName={reportFileName(["relatorio", city.name, range.from, "a", range.to])} />
          <button className="btn" onClick={() => pick({ from: today, to: today })}>Hoje</button>
          <button className="btn" onClick={() => pick({ from: shift(today, -6), to: today })}>7 dias</button>
          <button className="btn" onClick={() => pick({ from: shift(today, -29), to: today })}>30 dias</button>
          <label className="field">De<input type="date" value={range.from} max={range.to} onChange={(e) => pick({ ...range, from: e.target.value })} /></label>
          <label className="field">Até<input type="date" value={range.to} min={range.from} max={today} onChange={(e) => pick({ ...range, to: e.target.value })} /></label>
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {t ? (
        <div className="kpis">
          <div className="card kpi"><p>Vendido</p><strong>{formatBRL(t.sold_cents)}</strong><p>{t.orders} {t.orders === 1 ? "pedido" : "pedidos"}</p></div>
          <div className="card kpi"><p>Comissão</p><strong>{formatBRL(t.commission_cents)}</strong><p>taxas de entrega: {formatBRL(t.delivery_fee_cents)}</p></div>
          <div className="card kpi"><p>Cancelados</p><strong>{t.lost}</strong><p>{formatBRL(t.lost_cents)} perdidos</p></div>
          <div className="card kpi"><p>Tempo até entregar</p><strong>{t.avg_total_min === null ? "sem dado" : min(t.avg_total_min)}</strong>
            <p>preparo {min(t.avg_prep_min) || "sem dado"} · caminho {min(t.avg_route_min) || "sem dado"}</p></div>
        </div>
      ) : null}
      <div className="row mt-20">
        <div className="seg" role="tablist" aria-label="Relatórios">
          {TABS.map(([k, text]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{text}</button>)}
        </div>
        <button className="btn" onClick={download} disabled={rows.length === 0}>Baixar planilha</button>
      </div>
      {loading && !data ? <Loading kind="table" label="Carregando os relatórios…" /> : (
        <div className="ox-auto">
          <table className="table" aria-label={label}>
            <thead><tr>{cols.map((c) => <th key={c.header}>{c.header.replace(/ \((R\$|min|km)\)$/, "")}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={cols.length} className="muted">Nada neste período.</td></tr> : null}
              {rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.header} className="nowrap">{c.show ? c.show(r) : c.value(r) ?? ""}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      )}
      {tab === "products" && rows.length === 200 ? <p className="muted">Mostrando os 200 produtos mais vendidos do período.</p> : null}
      <h2 className="h2 mt-24">Relatórios detalhados</h2>
      <ReportsDetail cityId={city.id} from={range.from} to={range.to} fileBase={`relatorio-${city.name}-${range.from}-a-${range.to}`} />
    </>
  );
}

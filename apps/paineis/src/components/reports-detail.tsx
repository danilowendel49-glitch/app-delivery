"use client";

// Relatórios detalhados (lote 8), usados na cidade e na loja: 12 meses contra o ano anterior,
// opções e sabores, horários, clientes fiéis e cupons contra o período anterior. Cada tabela tem
// planilha; o botão "Baixar PDF" imprime a página (no navegador, escolha "Salvar como PDF").
import {
  centsToCsv, changeText, formatBRL, hourMatrix, monthLabel, reportFileName, toCSV, usedHours, WEEKDAYS_SHORT, type CsvColumn,
} from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import dynamic from "next/dynamic";
import { Loading } from "@/components/ui";
// Gráfico carregado só quando aparece, para as telas que só usam o botão de PDF não baixarem a biblioteca de gráficos
const CompareBars = dynamic(() => import("@/components/charts").then((m) => m.CompareBars), { ssr: false, loading: () => <div className="h-220" /> });

type Opt = { group: string; option: string; store: string; quantity: number; extra_cents: number };
type Hour = { weekday: number; hour: number; orders: number; sold_cents: number };
type Cust = { name: string; orders: number; sold_cents: number; last_at: string };
type Coup = { code: string; title: string | null; store_coupon: boolean; orders: number; discount_cents: number; sold_cents: number; prev_orders: number; prev_discount_cents: number; prev_sold_cents: number };
type Month = { month: string; orders: number; sold_cents: number; prev_year_orders: number; prev_year_sold_cents: number };
export type Detail = { options: Opt[]; hours: Hour[]; customers: Cust[]; coupons: Coup[]; months: Month[] };

const TABS = [["options", "Opções e sabores"], ["hours", "Dia e horário"], ["customers", "Clientes fiéis"], ["coupons", "Cupons x período anterior"]] as const;
type Tab = (typeof TABS)[number][0];

const short = (full: string) => {
  const p = full.replace(/\s*\(teste\)\s*/i, " ").trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[1]![0]}.` : p[0] || "Cliente";
};
const clean = (n: string) => n.replace(/\s*\(teste\)/i, "");
const dayBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `${name}.csv`; a.click();
  URL.revokeObjectURL(url);
}

/**
 * Imprime a página com um nome de arquivo bom (o navegador usa o título como nome do PDF).
 * Antes, deixa a página na largura de uma folha A4 por um instante, para os gráficos se
 * redesenharem no tamanho do papel.
 */
export function PdfButton({ fileName, label = "Baixar PDF" }: { fileName: string; label?: string }) {
  return (
    <button className="btn no-print" onClick={() => {
      const root = document.documentElement;
      const old = document.title;
      root.classList.add("pdf-mode");
      document.title = fileName;
      const done = () => { root.classList.remove("pdf-mode"); document.title = old; window.removeEventListener("afterprint", done); };
      window.addEventListener("afterprint", done);
      setTimeout(() => { window.print(); setTimeout(done, 1000); }, 400);
    }}>{label}</button>
  );
}
/** Cabeçalho que só aparece no papel/PDF: do que é o relatório e de quando. */
export function PrintHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="print-only" aria-hidden="true">
      {title} · {subtitle} · gerado em {new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
    </div>
  );
}

export function ReportsDetail({ cityId, storeId, from, to, fileBase }: { cityId?: string; storeId?: string; from: string; to: string; fileBase: string }) {
  const showStore = !storeId;
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("options");
  useEffect(() => {
    let active = true;
    const db = getSupabase();
    const q = storeId
      ? db.rpc("store_reports_detail", { store: storeId, from_day: from, to_day: to })
      : db.rpc("city_reports_detail", { city: cityId ?? "", from_day: from, to_day: to });
    q.then(({ data: d, error: e }) => {
      if (!active) return;
      setError(e?.message ?? null);
      setData((d ?? null) as unknown as Detail | null);
    });
    return () => { active = false; };
  }, [cityId, storeId, from, to]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <Loading kind="table" label="Montando os relatórios detalhados…" />;

  const points = data.months.map((m) => ({ key: m.month, label: monthLabel(m.month), value: m.sold_cents, prev: m.prev_year_sold_cents }));
  const year = data.months.reduce((s, m) => s + m.sold_cents, 0);
  const prevYear = data.months.reduce((s, m) => s + m.prev_year_sold_cents, 0);

  const optCols: CsvColumn<Opt>[] = [
    { header: "Grupo", value: (r) => r.group }, { header: "Opção", value: (r) => r.option },
    ...(showStore ? [{ header: "Loja", value: (r: Opt) => clean(r.store) }] : []),
    { header: "Quantidade", value: (r) => r.quantity }, { header: "Cobrado a mais (R$)", value: (r) => centsToCsv(r.extra_cents) },
  ];
  const custCols: CsvColumn<Cust>[] = [
    { header: "Cliente", value: (r) => short(r.name) }, { header: "Pedidos", value: (r) => r.orders },
    { header: "Comprou (R$)", value: (r) => centsToCsv(r.sold_cents) }, { header: "Último pedido", value: (r) => dayBr(r.last_at) },
  ];
  const coupCols: CsvColumn<Coup>[] = [
    { header: "Cupom", value: (r) => r.code }, { header: "De quem é", value: (r) => (r.store_coupon ? "Loja" : "Operação") },
    { header: "Pedidos", value: (r) => r.orders }, { header: "Pedidos antes", value: (r) => r.prev_orders },
    { header: "Variação", value: (r) => changeText(r.prev_orders, r.orders) },
    { header: "Desconto (R$)", value: (r) => centsToCsv(r.discount_cents) }, { header: "Desconto antes (R$)", value: (r) => centsToCsv(r.prev_discount_cents) },
    { header: "Vendido (R$)", value: (r) => centsToCsv(r.sold_cents) }, { header: "Vendido antes (R$)", value: (r) => centsToCsv(r.prev_sold_cents) },
  ];
  const { grid, max } = hourMatrix(data.hours);
  const hours = usedHours(grid);
  const hourRows = WEEKDAYS_SHORT.map((d, i) => ({ day: d, values: grid[i]! }));
  const hourCols: CsvColumn<{ day: string; values: number[] }>[] = [
    { header: "Dia", value: (r) => r.day }, ...hours.map((h) => ({ header: `${h}h`, value: (r: { values: number[] }) => r.values[h] ?? 0 })),
  ];

  const csv = () => {
    if (tab === "options") return toCSV(data.options, optCols);
    if (tab === "customers") return toCSV(data.customers, custCols);
    if (tab === "coupons") return toCSV(data.coupons, coupCols);
    return toCSV(hourRows, hourCols);
  };
  const tabLabel = TABS.find(([k]) => k === tab)![1];

  return (
    <>
      <section className="card">
        <div className="row">
          <div><h2>Vendas dos últimos 12 meses</h2><p className="muted small-up">Barra laranja: este ano · barra cinza: o mesmo mês no ano anterior</p></div>
          <div className="right"><strong>{formatBRL(year)}</strong><div className="muted small-up">ano anterior: {formatBRL(prevYear)} ({changeText(prevYear, year)})</div></div>
        </div>
        <CompareBars points={points} format={formatBRL} label="Vendas por mês, este ano e o anterior" prevLabel="Ano anterior" />
      </section>

      <div className="row mt-20">
        <div className="seg no-print" role="tablist" aria-label="Relatórios detalhados">
          {TABS.map(([k, text]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{text}</button>)}
        </div>
        <button className="btn no-print" onClick={() => download(reportFileName([fileBase, tabLabel]), csv())}>Baixar planilha</button>
      </div>
      <h3 className="print-only">{tabLabel}</h3>

      <div className="ox-auto">
        {tab === "options" ? (
          <table className="table" aria-label="Opções e sabores mais vendidos">
            <thead><tr><th>Grupo</th><th>Opção</th>{showStore ? <th>Loja</th> : null}<th className="num">Quantidade</th><th className="num">Cobrado a mais</th></tr></thead>
            <tbody>
              {data.options.length === 0 ? <tr><td colSpan={showStore ? 5 : 4} className="muted">Nenhuma opção vendida no período.</td></tr> : null}
              {data.options.map((r, i) => (
                <tr key={i}><td>{r.group}</td><td><strong>{r.option}</strong></td>{showStore ? <td>{clean(r.store)}</td> : null}
                  <td className="num">{r.quantity}</td><td className="num">{formatBRL(r.extra_cents)}</td></tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {tab === "hours" ? (
          hours.length === 0 ? <p className="muted empty-note">Nenhum pedido no período.</p> : (
            <table className="table compact heat" aria-label="Pedidos por dia da semana e hora">
              <thead><tr><th>Dia</th>{hours.map((h) => <th key={h} className="num">{h}h</th>)}</tr></thead>
              <tbody>
                {hourRows.map((r) => (
                  <tr key={r.day}><td><strong>{r.day}</strong></td>
                    {hours.map((h) => {
                      const v = r.values[h] ?? 0;
                      return <td key={h} className="num" style={{ background: v ? `color-mix(in srgb, var(--accent) ${Math.round(12 + (v / Math.max(1, max)) * 60)}%, transparent)` : undefined }}>{v || ""}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : null}
        {tab === "customers" ? (
          <table className="table" aria-label="Clientes mais fiéis">
            <thead><tr><th>Cliente</th><th className="num">Pedidos</th><th className="num">Comprou</th><th>Último pedido</th></tr></thead>
            <tbody>
              {data.customers.length === 0 ? <tr><td colSpan={4} className="muted td-empty">Nenhum pedido no período.</td></tr> : null}
              {data.customers.map((r, i) => <tr key={i}><td>{short(r.name)}</td><td className="num">{r.orders}</td><td className="num">{formatBRL(r.sold_cents)}</td><td>{dayBr(r.last_at)}</td></tr>)}
            </tbody>
          </table>
        ) : null}
        {tab === "coupons" ? (
          <div className="table-wrap">
          <table className="table" aria-label="Cupons comparados com o período anterior">
            <thead><tr><th>Cupom</th><th>De quem</th><th className="num">Pedidos</th><th className="num">Antes</th><th className="num">Variação</th><th className="num">Desconto</th><th className="num">Vendido</th><th className="num">Vendido antes</th></tr></thead>
            <tbody>
              {data.coupons.length === 0 ? <tr><td colSpan={8} className="muted td-empty">Nenhum cupom usado neste período nem no anterior.</td></tr> : null}
              {data.coupons.map((r) => (
                <tr key={r.code}><td><strong>{r.code}</strong>{r.title ? <div className="muted small-up">{r.title}</div> : null}</td>
                  <td>{r.store_coupon ? "Loja" : "Operação"}</td><td className="num">{r.orders}</td><td className="num">{r.prev_orders}</td>
                  <td className={`num ${r.orders >= r.prev_orders ? "ok-text" : "error-text"}`}>{changeText(r.prev_orders, r.orders)}</td>
                  <td className="num">{formatBRL(r.discount_cents)}</td><td className="num">{formatBRL(r.sold_cents)}</td><td className="num">{formatBRL(r.prev_sold_cents)}</td></tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : null}
      </div>
      {tab === "coupons" ? <p className="muted small-up">&quot;Antes&quot; é o período do mesmo tamanho logo antes do escolhido.</p> : null}
    </>
  );
}

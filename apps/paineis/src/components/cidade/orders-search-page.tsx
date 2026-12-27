"use client";

// Todos os pedidos da cidade, inspirado na tela "Pedidos" (lista) do painel antigo:
// período, situação, loja e busca livre; faixa colorida por situação; selos; exportar planilha e imprimir.
import { Loading } from "@/components/ui";
import Link from "next/link";
import { centsToCsv, toCSV } from "@app/shared";
import { useEffect, useState } from "react";
import { OrderBadges } from "@/components/pedidos/badges";
import { OrderFullView, useOrderFull } from "@/components/pedidos/order-full";
import { STATUS_FILTERS, SOURCE_LABEL, dayHm, payLabel, statusInfo, todaySP } from "@/components/pedidos/status";
import { getSupabase } from "@/lib/supabase";
import { OrderChatLog } from "./order-chat-log";
import { brl, useCity } from "./city-context";

type Row = {
  id: string; number: number; status: string; type: string; source: string; store_id: string; store_name: string;
  customer_name: string; customer_phone: string | null; partner_id: string | null; partner_name: string | null;
  neighborhood: string | null; payment_method: string; payment_status: string | null;
  subtotal_cents: number; delivery_fee_cents: number; discount_cents: number; total_cents: number;
  change_for_cents: number | null; notes: string | null; cancel_reason: string | null; created_at: string; updated_at: string;
  has_drink: boolean; first_order: boolean; refunded: boolean;
};
type Result = { total: number; sold_cents: number; page: number; page_size: number; rows: Row[] };
type Query = { from: string; to: string; status: string; store: string; q: string; page: number; size: number };

const QUICK = ["todos", "loja", "preparo", "rota", "entregue", "cancelado"] as const;
const clean = (s: string | null) => (s ?? "").replace(/\s*\(teste\)/i, "");

export function OrdersSearchPage() {
  const { city } = useCity();
  const today = todaySP();
  const [form, setForm] = useState<Query>({ from: today, to: today, status: "todos", store: "", q: "", page: 1, size: 25 });
  const [query, setQuery] = useState<Query>(form);
  const [data, setData] = useState<{ key: string; result: Result | null; error: string | null } | null>(null);
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const call = (q: Query, page: number, size: number) => getSupabase().rpc("city_orders_search", {
    city: city.id, date_from: q.from, date_to: q.to,
    statuses: STATUS_FILTERS.find((f) => f.key === q.status)?.statuses ?? undefined,
    q: q.q || undefined, store: q.store || undefined, page, page_size: size,
  });
  const key = `${city.id}:${JSON.stringify(query)}`;

  useEffect(() => {
    let active = true;
    call(query, query.page, query.size).then(({ data: d, error }) => {
      if (active) setData({ key, result: (d as unknown as Result) ?? null, error: error?.message ?? null });
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    getSupabase().from("stores").select("id, name").eq("city_id", city.id).order("name").then(({ data: d }) => setStores(d ?? []));
  }, [city.id]);

  const res = data?.key === key ? data.result : null;
  const error = data?.key === key ? data.error : null;
  const pages = res ? Math.max(1, Math.ceil(res.total / res.page_size)) : 1;
  const search = () => setQuery({ ...form, page: 1 });
  const go = (page: number) => setQuery((q) => ({ ...q, page }));

  const exportCsv = async () => {
    setExporting(true);
    const { data: d, error: e } = await call(query, 1, 5000);
    setExporting(false);
    if (e || !d) return;
    const rows = (d as unknown as Result).rows;
    const csv = toCSV(rows, [
      { header: "Pedido", value: (r) => r.number },
      { header: "Data", value: (r) => dayHm(r.created_at) },
      { header: "Situação", value: (r) => statusInfo(r.status).label },
      { header: "Loja", value: (r) => clean(r.store_name) },
      { header: "Cliente", value: (r) => clean(r.customer_name) },
      { header: "Telefone", value: (r) => r.customer_phone ?? "" },
      { header: "Entregador", value: (r) => clean(r.partner_name) },
      { header: "Bairro", value: (r) => (r.type === "entrega" ? r.neighborhood ?? "" : "Retirada") },
      { header: "Pagamento", value: (r) => payLabel(r.payment_method) },
      { header: "Origem", value: (r) => SOURCE_LABEL[r.source] ?? r.source },
      { header: "Subtotal (R$)", value: (r) => centsToCsv(r.subtotal_cents) },
      { header: "Entrega (R$)", value: (r) => centsToCsv(r.delivery_fee_cents) },
      { header: "Descontos (R$)", value: (r) => centsToCsv(r.discount_cents) },
      { header: "Total (R$)", value: (r) => centsToCsv(r.total_cents) },
      { header: "Motivo do cancelamento", value: (r) => r.cancel_reason ?? "" },
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pedidos-${city.name.toLowerCase().replace(/\s+/g, "-")}-${query.from}-a-${query.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const emptyToday = !!(res && res.total === 0 && query.from === today && query.to === today && !query.q);
  return (
    <>
      <div className="row">
        <div>
          <h1 className="h1">Todos os pedidos</h1>
          <p className="muted">{city.name} · histórico e busca</p>
        </div>
        <div className="row-left no-print">
          <button className="btn" onClick={exportCsv} disabled={!res || res.total === 0 || exporting}>{exporting ? "Gerando…" : "Baixar planilha (Excel)"}</button>
          <button className="btn" onClick={() => window.print()} disabled={!res}>Imprimir lista</button>
        </div>
      </div>

      {/* Atalhos das situações mais usadas: um toque e a lista já muda (o mesmo filtro "Situação" de baixo) */}
      <div className="quick-chips no-print" role="group" aria-label="Situação do pedido">
        {QUICK.map((k) => {
          const f = STATUS_FILTERS.find((x) => x.key === k);
          if (!f) return null;
          return (
            <button key={k} type="button" className={`quick-chip${query.status === k ? " on" : ""}`} aria-pressed={query.status === k}
              onClick={() => { setForm({ ...form, status: k }); setQuery({ ...form, status: k, page: 1 }); }}>
              {k === "todos" ? "Todos" : f.label}
            </button>
          );
        })}
      </div>

      <form className="card filters no-print" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <label className="field">De<input type="date" value={form.from} max={form.to} onChange={(e) => setForm({ ...form, from: e.target.value })} aria-label="Data inicial" /></label>
        <label className="field">Até<input type="date" value={form.to} min={form.from} onChange={(e) => setForm({ ...form, to: e.target.value })} aria-label="Data final" /></label>
        <label className="field">Situação
          <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} aria-label="Situação">
            {STATUS_FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        </label>
        <label className="field">Loja
          <select className="input" value={form.store} onChange={(e) => setForm({ ...form, store: e.target.value })} aria-label="Loja">
            <option value="">Todas as lojas</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="field grow">Buscar
          <input value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} placeholder="Nº do pedido, cliente, telefone, entregador, bairro" aria-label="Buscar" />
        </label>
        <button className="btn primary" type="submit">Consultar</button>
      </form>

      {error ? <p className="error">{error}</p> : null}
      {!res && !error ? <Loading kind="table" label="Buscando…" /> : null}
      {emptyToday ? (
        <div className="state-empty">
          <strong>Nenhum pedido feito hoje{query.status !== "todos" ? " com essa situação" : ""}.</strong>
          <span className="muted">Pedido de outro dia que ainda está aberto aparece na Central. Para procurar nos últimos dias, mude o período.</span>
          <div className="row-left">
            <button type="button" className="btn sm" onClick={() => { const from = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() - 6 * 86400000)); setForm({ ...form, from }); setQuery({ ...query, from, page: 1 }); }}>Ver os últimos 7 dias</button>
            <Link className="btn sm" href="/cidade">Abrir a Central</Link>
          </div>
        </div>
      ) : null}
      {res && !emptyToday ? (
        <>
          <div className="row">
            <span className="muted">
              {res.total === 0 ? "Nenhum pedido encontrado." : `Mostrando ${(res.page - 1) * res.page_size + 1} a ${Math.min(res.page * res.page_size, res.total)} de ${res.total} pedidos · vendido ${brl(res.sold_cents)}`}
            </span>
            <label className="row-left small-up no-print">Por página
              <select className="input sm" value={query.size} onChange={(e) => setQuery({ ...query, size: Number(e.target.value), page: 1 })} aria-label="Pedidos por página">
                {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <table className="table orders-table">
            <thead><tr><th>Pedido</th><th>Loja</th><th>Cliente</th><th>Entregador</th><th>Pagamento</th><th>Situação</th><th>Total</th></tr></thead>
            <tbody>
              {res.rows.map((r) => {
                const st = statusInfo(r.status);
                return (
                  <tr key={r.id} className="clickable" style={{ boxShadow: `inset 4px 0 0 ${st.fg}` }} onClick={() => setSelected(r.id)}>
                    <td><strong>#{r.number}</strong><div className="muted small-up">{dayHm(r.created_at)}</div>
                      <div className="row-left wrap"><OrderBadges hasDrink={r.has_drink} firstOrder={r.first_order} source={r.source} refunded={r.refunded} /></div></td>
                    <td>{r.store_name}</td>
                    <td>{r.customer_name}<div className="muted small-up">{r.type === "entrega" ? r.neighborhood ?? "—" : "Retirada no balcão"}</div></td>
                    <td className={r.partner_name || r.type !== "entrega" ? "" : "muted"}>{r.type !== "entrega" ? "—" : r.partner_name ?? "Sem entregador"}</td>
                    <td>{payLabel(r.payment_method)}{r.change_for_cents ? <div className="muted small-up">troco p/ {brl(r.change_for_cents)}</div> : null}</td>
                    <td><span className="tag st-tag" style={{ ["--st" as string]: st.fg }}>{st.label}</span></td>
                    <td className="price">{brl(r.total_cents)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {pages > 1 ? (
            <div className="row-left pager no-print">
              <button className="btn sm" disabled={res.page <= 1} onClick={() => go(1)}>Primeira</button>
              <button className="btn sm" disabled={res.page <= 1} onClick={() => go(res.page - 1)}>Anterior</button>
              <span className="muted">Página {res.page} de {pages}</span>
              <button className="btn sm" disabled={res.page >= pages} onClick={() => go(res.page + 1)}>Próxima</button>
              <button className="btn sm" disabled={res.page >= pages} onClick={() => go(pages)}>Última</button>
            </div>
          ) : null}
        </>
      ) : null}

      {selected ? <OrderDrawerReadOnly orderId={selected} onClose={() => setSelected(null)} /> : null}
    </>
  );
}

function OrderDrawerReadOnly({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const full = useOrderFull(orderId);
  return (
    <div className="drawer-bg" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Detalhe do pedido">
        <div className="row"><h2 className="h1">Pedido {full?.order ? `#${full.order.number}` : ""}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
        {!full ? <Loading /> : full.error ? <p className="error">{full.error}</p> : full.order ? <OrderFullView order={full.order} mode="cidade" /> : null}
        <OrderChatLog orderId={orderId} />
      </aside>
    </div>
  );
}

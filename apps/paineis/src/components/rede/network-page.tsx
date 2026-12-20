"use client";

// Painel da rede (briefing, seção 25): a rede inteira numa tela, com atalho para cada cidade.
import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Counts = Record<string, number>;
type Indicators = {
  cities: Counts; stores: Counts; partners: Counts;
  orders_today: number; orders_yesterday_same_time: number; sold_today_cents: number; sold_yesterday_same_time_cents: number;
  sold_month_cents: number; sold_prev_month_cents: number; orders_month: number; orders_prev_month: number;
  cancelled_month: number; cancelled_prev_month: number; avg_delivery_min: number | null; avg_delivery_prev_min: number | null;
  rating: number | null; reviews: number; commission_month_cents: number; commission_prev_month_cents: number;
};
type CityRow = {
  id: string; name: string; state: string; status: string; managers: string[];
  stores_active: number; stores_pending: number; partners_approved: number; partners_pending: number;
  orders_24h: number; orders_month: number; cancelled_month: number; sold_month_cents: number; commission_month_cents: number;
  payment_gateway: string; auto_dispatch: boolean; online_month_cents: number;
  payouts_to_pay: number; payouts_to_pay_cents: number; payouts_to_receive: number; payouts_to_receive_cents: number;
};
type StoreRow = {
  id: string; name: string; city: string; city_id: string; segment: string | null; status: string; is_open: boolean; open_now: boolean;
  commission_bp: number; payout_frequency: string; products: number; has_hours: boolean; has_owner: boolean; orders_month: number; sold_month_cents: number;
};
type Alert = { priority: 1 | 2 | 3; kind: string; city: string; city_id: string; title: string; detail: string };
type Overview = {
  generated_at: string; indicators: Indicators; days: { day: string; cents: number; orders: number }[];
  months: { this: number; last: number }[]; cities: CityRow[]; stores: StoreRow[]; alerts: Alert[];
};

const TABS = [["geral", "Visão geral"], ["cidades", "Cidades"], ["lojas", "Lojas"], ["financeiro", "Financeiro"], ["alertas", "Alertas"]] as const;
type Tab = (typeof TABS)[number][0];
const CITY_STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  ativa: { label: "Ativa", fg: "#166534", bg: "#DCFCE7" },
  implantacao: { label: "Em implantação", fg: "#92400E", bg: "#FEF3C7" },
  pausada: { label: "Pausada", fg: "#991B1B", bg: "#FEE2E2" },
};
const STORE_STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  ativa: { label: "Ativa", fg: "#166534", bg: "#DCFCE7" },
  em_analise: { label: "Em análise", fg: "#92400E", bg: "#FEF3C7" },
  pausada: { label: "Pausada", fg: "#52525B", bg: "#ECECF0" },
  bloqueada: { label: "Bloqueada", fg: "#991B1B", bg: "#FEE2E2" },
};
const PRIORITY: Record<number, { label: string; fg: string; bg: string }> = {
  1: { label: "Agir agora", fg: "#991B1B", bg: "#FEE2E2" },
  2: { label: "Olhar hoje", fg: "#92400E", bg: "#FEF3C7" },
  3: { label: "Acompanhar", fg: "#52525B", bg: "#ECECF0" },
};
const GATEWAY: Record<string, string> = { asaas: "Asaas", mercado_pago: "Mercado Pago" };
const FREQUENCY: Record<string, string> = { semanal: "Semanal", quinzenal: "Quinzenal", mensal: "Mensal" };
const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const brl = (cents: number) => (cents < 0 ? "− " : "") + (Math.abs(cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : "—");
const cancelRate = (cancelled: number, sold: number) => pct(cancelled, cancelled + sold);

/** Variação contra o período anterior. `goodDown` = cair é bom (cancelamento, tempo de entrega). */
function delta(cur: number | null, prev: number | null, goodDown = false) {
  if (cur == null || prev == null || !prev) return { text: cur && !prev ? "novo" : "—", cls: "" };
  const p = Math.round(((cur - prev) / prev) * 100);
  const good = goodDown ? p <= 0 : p >= 0;
  return { text: `${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}%`, cls: p === 0 ? "" : good ? "up" : "down" };
}

function Tag({ s }: { s: { label: string; fg: string; bg: string } }) {
  return <span className="tag" style={{ color: s.fg, background: s.bg }}>{s.label}</span>;
}

function download(name: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const text = [header, ...rows].map((r) => r.map(esc).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

type Royalty = {
  city_id: string; royalty_bp: number; due_day: number;
  prev_month: string; prev_sold_cents: number; prev_royalty_cents: number; prev_due_date: string;
  month: string; sold_cents: number; royalty_cents: number; due_date: string;
};
const royaltyPct = (bp: number) => `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const dayBr = (iso: string) => iso.split("-").reverse().join("/");
const monthBr = (ym: string) => ym.split("-").reverse().join("/");
const csvMoney = (v: number) => (v / 100).toFixed(2).replace(".", ",");

export function NetworkPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [royalties, setRoyalties] = useState<Royalty[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("geral");
  const [cityFilter, setCityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  /**
   * Abre o painel da cidade já na cidade escolhida (a conta da rede tem acesso a todas).
   * Cada painel tem o próprio login, então a troca precisa carregar a página de novo.
   */
  const openCity = (id: string) => {
    localStorage.setItem("cidade-atual", id);
    window.location.assign("/cidade");
  };

  const load = useCallback(() => {
    getSupabase().rpc("network_overview").then(({ data: d, error: e }) => {
      if (e) setError(e.message); else { setData(d as unknown as Overview); setError(null); }
    });
    getSupabase().rpc("network_royalties").then(({ data: d }) => { if (d) setRoyalties(d as unknown as Royalty[]); });
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const stores = useMemo(() => (data?.stores ?? []).filter((s) => (!cityFilter || s.city_id === cityFilter) && (!statusFilter || s.status === statusFilter)), [data, cityFilter, statusFilter]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Carregando a rede…</p>;
  const i = data.indicators;
  const ticket = i.orders_month ? Math.round(i.sold_month_cents / i.orders_month) : 0;
  const ticketPrev = i.orders_prev_month ? Math.round(i.sold_prev_month_cents / i.orders_prev_month) : 0;
  const rate = (c: number, o: number) => (c + o ? (c / (c + o)) * 100 : null);
  const kpis = [
    { label: "Faturamento do mês", value: brl(i.sold_month_cents), d: delta(i.sold_month_cents, i.sold_prev_month_cents), ref: "mês passado até hoje" },
    { label: "Receita da rede no mês (comissões)", value: brl(i.commission_month_cents), d: delta(i.commission_month_cents, i.commission_prev_month_cents), ref: "mês passado até hoje" },
    { label: "Pedidos hoje", value: String(i.orders_today), d: delta(i.orders_today, i.orders_yesterday_same_time), ref: `ontem neste horário (${i.orders_yesterday_same_time})` },
    { label: "Faturamento de hoje", value: brl(i.sold_today_cents), d: delta(i.sold_today_cents, i.sold_yesterday_same_time_cents), ref: "ontem neste horário" },
    { label: "Ticket médio do mês", value: brl(ticket), d: delta(ticket, ticketPrev), ref: "mês passado" },
    { label: "Cancelamento no mês", value: cancelRate(i.cancelled_month, i.orders_month), d: delta(rate(i.cancelled_month, i.orders_month), rate(i.cancelled_prev_month, i.orders_prev_month), true), ref: "mês passado" },
    { label: "Tempo médio de entrega", value: i.avg_delivery_min != null ? `${i.avg_delivery_min} min` : "—", d: delta(i.avg_delivery_min, i.avg_delivery_prev_min, true), ref: "mês passado" },
    { label: "Nota média das lojas", value: i.rating != null ? String(i.rating).replace(".", ",") : "—", d: { text: `${i.reviews} avaliações`, cls: "" }, ref: "" },
  ];
  const urgent = data.alerts.filter((a) => a.priority === 1).length;
  const maxDay = Math.max(1, ...data.days.map((d) => d.cents));

  return (
    <>
      <div className="row">
        <div>
          <p className="muted">Todas as cidades · atualiza a cada minuto</p>
          <h1 className="h1">A rede hoje</h1>
        </div>
        <div className="seg" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
              {label}{k === "alertas" && data.alerts.length ? ` (${data.alerts.length})` : ""}
            </button>
          ))}
        </div>
      </div>

      {tab === "geral" ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Cidades</p><strong>{i.cities.ativa ?? 0} ativas</strong><p>{i.cities.implantacao ?? 0} em implantação · {i.cities.pausada ?? 0} pausadas</p></div>
            <div className="card kpi"><p>Lojas</p><strong>{i.stores.ativa ?? 0} ativas</strong><p>{i.stores.aberta_agora ?? 0} abertas agora · {i.stores.em_analise ?? 0} em análise · {(i.stores.pausada ?? 0) + (i.stores.bloqueada ?? 0)} paradas</p></div>
            <div className="card kpi"><p>Entregadores</p><strong>{i.partners.aprovado ?? 0} ativos</strong><p>{i.partners.online ?? 0} online agora · {i.partners.em_analise ?? 0} esperando aprovação</p></div>
            {kpis.map((k) => (
              <div key={k.label} className="card kpi"><p>{k.label}</p><strong>{k.value}</strong><p><span className={`delta ${k.d.cls}`}>{k.d.text}</span>{k.ref ? ` vs. ${k.ref}` : ""}</p></div>
            ))}
          </div>
          {urgent ? <p className="tip" style={{ marginTop: 16 }}><strong>{urgent} {urgent === 1 ? "alerta pede" : "alertas pedem"} ação agora</strong><span>Veja na aba Alertas.</span></p> : null}

          <h2 style={{ marginTop: 24 }}>Cidades</h2>
          <div className="cards">
            {data.cities.map((c) => (
              <button key={c.id} className="card" style={{ textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit", borderLeft: `6px solid ${CITY_STATUS[c.status]?.fg ?? "#52525B"}` }} onClick={() => openCity(c.id)} aria-label={`Abrir o painel de ${c.name}`}>
                <div className="row"><strong>{c.name} · {c.state}</strong><Tag s={CITY_STATUS[c.status] ?? { label: c.status, fg: "#52525B", bg: "#ECECF0" }} /></div>
                <p className="muted">{c.orders_24h} pedidos em 24 h · {brl(c.sold_month_cents)} no mês</p>
                <p className="muted">{c.stores_active} lojas · {c.partners_approved} entregadores</p>
              </button>
            ))}
          </div>
          <p className="muted small-up" style={{ marginTop: 8 }}>O mapa entra quando houver a chave do Google Maps. Clique numa cidade para abrir o painel dela (na primeira vez ele pede o seu login de novo).</p>

          <div className="dash-grid">
            <section className="card">
              <h2>Vendas por dia · últimos 14 dias</h2>
              <div className="bars" role="img" aria-label="Vendas por dia nos últimos 14 dias">
                {data.days.map((d) => (
                  <div key={d.day} className="bar-group" title={`${d.day.slice(8, 10)}/${d.day.slice(5, 7)}: ${brl(d.cents)} · ${d.orders} pedidos`}>
                    <div className="bar-pair"><span className="bar now" style={{ height: `${(d.cents / maxDay) * 100}%` }} /></div>
                    <span className="bar-label">{d.day.slice(8, 10)}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="card">
              <div className="row"><h2>Faturamento mês a mês</h2><span className="legend"><i className="sw now" />Este ano <i className="sw prev" />Ano passado</span></div>
              <div className="bars" role="img" aria-label="Faturamento mês a mês">
                {data.months.map((m, n) => {
                  const max = Math.max(1, ...data.months.flatMap((x) => [x.this, x.last]));
                  return (
                    <div key={n} className="bar-group" title={`${MONTHS[n]}: ${brl(m.this)} · ano passado ${brl(m.last)}`}>
                      <div className="bar-pair"><span className="bar now" style={{ height: `${(m.this / max) * 100}%` }} /><span className="bar prev" style={{ height: `${(m.last / max) * 100}%` }} /></div>
                      <span className="bar-label">{MONTHS[n]}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </>
      ) : null}

      {tab === "cidades" ? (
        <>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Clique na cidade para abrir o painel dela.</p>
            <button className="btn" onClick={() => download("rede-cidades.csv",
              ["Cidade", "Situação", "Responsável", "Lojas ativas", "Entregadores", "Pedidos 24 h", "Faturamento do mês (R$)", "Cancelamento", "Gateway", "Despacho automático"],
              data.cities.map((c) => [`${c.name} - ${c.state}`, CITY_STATUS[c.status]?.label ?? c.status, c.managers.join(", "), c.stores_active, c.partners_approved, c.orders_24h,
                (c.sold_month_cents / 100).toFixed(2).replace(".", ","), cancelRate(c.cancelled_month, c.orders_month), GATEWAY[c.payment_gateway] ?? c.payment_gateway, c.auto_dispatch ? "Ligado" : "Desligado"]))}>Baixar planilha</button>
          </div>
          <table className="table">
            <thead><tr><th>Cidade</th><th>Situação</th><th>Responsável local</th><th>Lojas</th><th>Entregadores</th><th>Pedidos 24 h</th><th>Faturamento do mês</th><th>Cancelamento</th><th>Pagamento</th><th>Despacho</th></tr></thead>
            <tbody>
              {data.cities.map((c) => (
                <tr key={c.id}>
                  <td><button className="linkbtn" onClick={() => openCity(c.id)}><strong>{c.name} · {c.state}</strong></button></td>
                  <td><Tag s={CITY_STATUS[c.status] ?? { label: c.status, fg: "#52525B", bg: "#ECECF0" }} /></td>
                  <td>{c.managers.length ? c.managers.join(", ") : <span className="muted">Sem responsável</span>}</td>
                  <td>{c.stores_active}{c.stores_pending ? <span className="muted"> · {c.stores_pending} em análise</span> : null}</td>
                  <td>{c.partners_approved}{c.partners_pending ? <span className="muted"> · {c.partners_pending} pendentes</span> : null}</td>
                  <td>{c.orders_24h}</td>
                  <td>{brl(c.sold_month_cents)}</td>
                  <td>{cancelRate(c.cancelled_month, c.orders_month)}</td>
                  <td>{GATEWAY[c.payment_gateway] ?? c.payment_gateway}</td>
                  <td>{c.auto_dispatch ? "Automático" : "Na mão"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {tab === "lojas" ? (
        <>
          <div className="row" style={{ marginTop: 16 }}>
            <div className="row-left">
              <select className="input" value={cityFilter} onChange={(e) => setCityFilter(e.target.value)} aria-label="Filtrar por cidade">
                <option value="">Todas as cidades</option>
                {data.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filtrar por situação">
                <option value="">Todas as situações</option>
                {Object.entries(STORE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <span className="muted">{stores.length} lojas</span>
            </div>
            <button className="btn" onClick={() => download("rede-lojas.csv",
              ["Loja", "Cidade", "Segmento", "Situação", "Aberta agora", "Comissão (%)", "Repasse", "Pedidos no mês", "Vendido no mês (R$)", "Pendências"],
              stores.map((s) => [s.name, s.city, s.segment ?? "", STORE_STATUS[s.status]?.label ?? s.status, s.open_now ? "Sim" : "Não", (s.commission_bp / 100).toFixed(2).replace(".", ","),
                FREQUENCY[s.payout_frequency] ?? s.payout_frequency, s.orders_month, (s.sold_month_cents / 100).toFixed(2).replace(".", ","), pending(s).join(", ")]))}>Baixar planilha</button>
          </div>
          <table className="table">
            <thead><tr><th>Loja</th><th>Cidade</th><th>Segmento</th><th>Situação</th><th>Agora</th><th>Comissão</th><th>Pedidos no mês</th><th>Vendido no mês</th><th>Pendências de cadastro</th></tr></thead>
            <tbody>
              {stores.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong></td>
                  <td><button className="linkbtn" onClick={() => openCity(s.city_id)}>{s.city}</button></td>
                  <td>{s.segment ?? "—"}</td>
                  <td><Tag s={STORE_STATUS[s.status] ?? { label: s.status, fg: "#52525B", bg: "#ECECF0" }} /></td>
                  <td>{s.status !== "ativa" ? "—" : s.open_now ? "Aberta" : "Fechada"}</td>
                  <td>{(s.commission_bp / 100).toLocaleString("pt-BR")}%</td>
                  <td>{s.orders_month}</td>
                  <td>{brl(s.sold_month_cents)}</td>
                  <td>{pending(s).length ? pending(s).join(" · ") : <span className="muted">Nenhuma</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {tab === "financeiro" ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Receita da rede no mês (comissões)</p><strong>{brl(i.commission_month_cents)}</strong><p><span className={`delta ${delta(i.commission_month_cents, i.commission_prev_month_cents).cls}`}>{delta(i.commission_month_cents, i.commission_prev_month_cents).text}</span> vs. mês passado até hoje</p></div>
            <div className="card kpi"><p>Recebido pelo app no mês (Pix e cartão)</p><strong>{brl(data.cities.reduce((t, c) => t + c.online_month_cents, 0))}</strong><p>Entra na conta da operação; a loja recebe no repasse</p></div>
            <div className="card kpi"><p>Repasses a pagar</p><strong>{brl(data.cities.reduce((t, c) => t + c.payouts_to_pay_cents, 0))}</strong><p>{data.cities.reduce((t, c) => t + c.payouts_to_pay, 0)} fechamentos de lojas e entregadores</p></div>
            <div className="card kpi"><p>A receber de lojas e entregadores</p><strong>{brl(data.cities.reduce((t, c) => t + c.payouts_to_receive_cents, 0))}</strong><p>{data.cities.reduce((t, c) => t + c.payouts_to_receive, 0)} cobranças em aberto</p></div>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Mês atual, por cidade. Repasses e cobranças são os fechamentos ainda não pagos.</p>
            <button className="btn" onClick={() => download("rede-financeiro.csv",
              ["Cidade", "Faturamento do mês (R$)", "Comissão do mês (R$)", "Recebido pelo app (R$)", "Repasses a pagar (R$)", "A receber (R$)", "Gateway"],
              data.cities.map((c) => [`${c.name} - ${c.state}`, ...[c.sold_month_cents, c.commission_month_cents, c.online_month_cents, c.payouts_to_pay_cents, c.payouts_to_receive_cents].map((v) => (v / 100).toFixed(2).replace(".", ",")), GATEWAY[c.payment_gateway] ?? c.payment_gateway]))}>Baixar planilha</button>
          </div>
          <table className="table">
            <thead><tr><th>Cidade</th><th>Faturamento do mês</th><th>Comissão do mês</th><th>Recebido pelo app</th><th>Repasses a pagar</th><th>A receber</th><th>Gateway</th></tr></thead>
            <tbody>
              {data.cities.map((c) => (
                <tr key={c.id}>
                  <td><button className="linkbtn" onClick={() => openCity(c.id)}><strong>{c.name} · {c.state}</strong></button></td>
                  <td>{brl(c.sold_month_cents)}</td>
                  <td>{brl(c.commission_month_cents)}</td>
                  <td>{brl(c.online_month_cents)}</td>
                  <td>{brl(c.payouts_to_pay_cents)}{c.payouts_to_pay ? <span className="muted"> · {c.payouts_to_pay}</span> : null}</td>
                  <td>{brl(c.payouts_to_receive_cents)}{c.payouts_to_receive ? <span className="muted"> · {c.payouts_to_receive}</span> : null}</td>
                  <td>{GATEWAY[c.payment_gateway] ?? c.payment_gateway}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 style={{ marginTop: 24 }}>Royalties das cidades</h3>
          <div className="row">
            <p className="muted">Percentual sobre o valor vendido na cidade. O mês fechado vence no dia combinado do mês seguinte. O percentual e o dia são alterados em cada cidade, em Taxas e regras.</p>
            <button className="btn" onClick={() => download("rede-royalties.csv",
              ["Cidade", "Percentual", "Mês fechado", "Vendido no mês fechado (R$)", "Royalties do mês fechado (R$)", "Vencimento", "Vendido no mês atual (R$)", "Royalties do mês atual até agora (R$)", "Próximo vencimento"],
              royalties.map((r) => { const c = data.cities.find((x) => x.id === r.city_id); return [c ? `${c.name} - ${c.state}` : r.city_id, royaltyPct(r.royalty_bp), monthBr(r.prev_month), csvMoney(r.prev_sold_cents), csvMoney(r.prev_royalty_cents), dayBr(r.prev_due_date), csvMoney(r.sold_cents), csvMoney(r.royalty_cents), dayBr(r.due_date)]; }))}>Baixar planilha de royalties</button>
          </div>
          <table className="table" aria-label="Royalties das cidades">
            <thead><tr><th>Cidade</th><th>Percentual</th><th>Vendido no mês passado</th><th>Royalties do mês passado</th><th>Vencimento</th><th>Vendido neste mês</th><th>Royalties até agora</th><th>Vence em</th></tr></thead>
            <tbody>
              {royalties.map((r) => {
                const c = data.cities.find((x) => x.id === r.city_id);
                return (
                  <tr key={r.city_id}>
                    <td><strong>{c ? `${c.name} · ${c.state}` : "Cidade"}</strong></td>
                    <td>{royaltyPct(r.royalty_bp)}</td>
                    <td>{brl(r.prev_sold_cents)}</td>
                    <td><strong>{brl(r.prev_royalty_cents)}</strong></td>
                    <td>{dayBr(r.prev_due_date)}</td>
                    <td>{brl(r.sold_cents)}</td>
                    <td>{brl(r.royalty_cents)}</td>
                    <td>{dayBr(r.due_date)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="tip" style={{ marginTop: 16 }}><strong>Ainda não entra aqui</strong><span>Cobrança e baixa dos royalties (por enquanto é só a conta), mensalidade de franqueado, cobrança do suporte mensal e taxas do gateway: faltam as regras e as chaves.</span></p>
        </>
      ) : null}

      {tab === "alertas" ? (
        data.alerts.length === 0 ? <p className="ok-msg" style={{ marginTop: 16 }}>Nenhum alerta agora.</p> : (
          <table className="table" style={{ marginTop: 16 }}>
            <thead><tr><th>Prioridade</th><th>Cidade</th><th>O que está acontecendo</th><th>Detalhe</th></tr></thead>
            <tbody>
              {data.alerts.map((a, n) => (
                <tr key={n}>
                  <td><Tag s={PRIORITY[a.priority]!} /></td>
                  <td><button className="linkbtn" onClick={() => openCity(a.city_id)}>{a.city}</button></td>
                  <td><strong>{a.title}</strong></td>
                  <td>{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      ) : null}
    </>
  );
}

function pending(s: StoreRow): string[] {
  const list: string[] = [];
  if (!s.has_owner) list.push("sem dono cadastrado");
  if (!s.has_hours) list.push("sem horário");
  if (s.products === 0) list.push("sem produtos");
  return list;
}

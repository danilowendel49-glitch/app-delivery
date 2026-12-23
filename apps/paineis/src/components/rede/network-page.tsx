"use client";

import { plural, reportFileName } from "@app/shared";
import { PdfButton, PrintHeader } from "@/components/reports-detail";

// Painel da rede (briefing, seção 25): a rede inteira numa tela, com atalho para cada cidade.
import { Readiness } from "./readiness";
import { NetworkSecurity } from "./security";
import { NetworkSettings } from "./settings";
import { useCallback, useEffect, useMemo, useState } from "react";
import { InvitesList } from "../cidade/new-store";
import { CityActions, NewCityForm } from "./new-city";
import { CityProfile } from "./city-profile";
import { NetworkRanking } from "./ranking";
import { MapLegend, PointsMap } from "@/components/points-map";
import { getSupabase } from "@/lib/supabase";
import { AreaChart, CompareBars, CountUp, Live, Stat } from "@/components/viz";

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

export const TABS = [["geral", "Visão geral"], ["ranking", "Ranking das cidades"], ["cidades", "Cidades"], ["lojas", "Lojas"], ["entregadores", "Entregadores"], ["clientes", "Clientes"], ["financeiro", "Financeiro"], ["marketing", "Marketing"], ["qualidade", "Qualidade"], ["suporte", "Suporte"], ["alertas", "Alertas"], ["pronto", "Pronto para ligar"], ["config", "Configurações"]] as const;
export type Tab = (typeof TABS)[number][0];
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

type Details = {
  days: number;
  partners: { city_id: string; name: string; approved: number; online: number; pending: number; suspended: number; refused: number; rating: number | null; deliveries: number; avg_route_min: number | null; paid_cents: number }[];
  customers: { city_id: string; name: string; total: number; new_30d: number; active_30d: number; repeat_30d: number; referred: number; with_email: number; marketing_consent: number; orders_app: number; orders_launched: number }[];
  customers_without_city: number;
  quality: {
    cancel_reasons: { city_id: string; city: string; status: string; reason: string; n: number }[];
    cities: { city_id: string; name: string; orders: number; cancelled: number; reviews: number; low_reviews: number; hidden_reviews: number; refunds: number; unattended: number; late_dispatch: number }[];
    late_by_hour: number[];
  };
  marketing: {
    cities: { city_id: string; name: string; campaigns_active: number; sends_push: number; sends_whatsapp: number; sends_failed: number; coupons_active: number; coupon_orders: number; discount_cents: number; discount_store_cents: number; cashback_cents: number; banners_active: number }[];
    campaigns: { id: string; city_id: string; city: string; title: string; channel: string; active: boolean; last_run_at: string | null; sends: number }[];
  };
};
const CANCELLED_BY: Record<string, string> = { cancelado_cliente: "Cliente", cancelado_loja: "Loja ou central", cancelado_sistema: "Sistema", recusado: "Loja recusou" };
const CHANNEL: Record<string, string> = { push: "Notificação", whatsapp: "WhatsApp" };
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((t, r) => t + f(r), 0);

type Support = { city_id: string; name: string; open: number; answered: number; closed_30d: number; created_30d: number; duvida: number; sugestao: number; problema: number; avg_reply_min: number | null; oldest_open_at: string | null };
const minutes = (m: number | null) => (m == null ? "—" : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} dias`);

type Charges = { city_id: string; name: string; open: number; open_cents: number; overdue: number; overdue_cents: number; blocked_stores: number };

type CityPoint = { city_id: string; name: string; state: string; status: string; lat: number | null; lng: number | null; orders_24h: number; partners_online: number };
const CITY_COLOR: Record<string, string> = { ativa: "#1FA971", implantacao: "#FFB020", pausada: "#A1A1AA" };

type Royalty = {
  city_id: string; royalty_bp: number; due_day: number;
  prev_month: string; prev_sold_cents: number; prev_royalty_cents: number; prev_due_date: string;
  month: string; sold_cents: number; royalty_cents: number; due_date: string;
};
const royaltyPct = (bp: number) => `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const dayBr = (iso: string) => iso.split("-").reverse().join("/");
const monthBr = (ym: string) => ym.split("-").reverse().join("/");
const csvMoney = (v: number) => (v / 100).toFixed(2).replace(".", ",");

export function NetworkPage({ tab, onAlerts }: { tab: Tab; onAlerts?: (n: number) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [royalties, setRoyalties] = useState<Royalty[]>([]);
  const [details, setDetails] = useState<Details | null>(null);
  const [support, setSupport] = useState<Support[]>([]);
  const [charges, setCharges] = useState<Charges[]>([]);
  const [cityPoints, setCityPoints] = useState<CityPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cityFilter, setCityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("");
  const [addingCity, setAddingCity] = useState(false);
  const [cityMsg, setCityMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [inviteVersion, setInviteVersion] = useState(0);
  const [profileCity, setProfileCity] = useState<string | null>(null);
  const [rankVersion, setRankVersion] = useState(0);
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
    getSupabase().rpc("network_details").then(({ data: d }) => { if (d) setDetails(d as unknown as Details); });
    getSupabase().rpc("network_support").then(({ data: d }) => { if (d) setSupport(d as unknown as Support[]); });
    getSupabase().rpc("network_charges").then(({ data: d }) => { if (d) setCharges(d as unknown as Charges[]); });
    getSupabase().rpc("network_map").then(({ data: d }) => { if (d) setCityPoints(d as unknown as CityPoint[]); });
    getSupabase().rpc("network_royalties").then(({ data: d }) => { if (d) setRoyalties(d as unknown as Royalty[]); });
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  // Avisa o menu quantos alertas há (número ao lado de "Alertas")
  const alertCount = (data?.alerts.length ?? 0) + charges.filter((c) => c.overdue > 0).length;
  useEffect(() => { onAlerts?.(alertCount); }, [onAlerts, alertCount]);

  const stores = useMemo(() => (data?.stores ?? []).filter((s) => (!cityFilter || s.city_id === cityFilter) && (!statusFilter || s.status === statusFilter)
    && (!segmentFilter || (s.segment ?? "") === segmentFilter)), [data, cityFilter, statusFilter, segmentFilter]);
  const segmentNames = useMemo(() => [...new Set((data?.stores ?? []).map((s) => s.segment).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, "pt-BR")), [data]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Carregando a rede…</p>;
  const i = data.indicators;
  const ticket = i.orders_month ? Math.round(i.sold_month_cents / i.orders_month) : 0;
  const ticketPrev = i.orders_prev_month ? Math.round(i.sold_prev_month_cents / i.orders_prev_month) : 0;
  const rate = (c: number, o: number) => (c + o ? (c / (c + o)) * 100 : null);
  const kpis = [
    { icon: "dinheiro", label: "Faturamento do mês", value: brl(i.sold_month_cents), d: delta(i.sold_month_cents, i.sold_prev_month_cents), ref: "mês passado até hoje" },
    { icon: "carteira", label: "Receita da rede no mês (comissões)", value: brl(i.commission_month_cents), d: delta(i.commission_month_cents, i.commission_prev_month_cents), ref: "mês passado até hoje" },
    { icon: "pedidos", label: "Pedidos hoje", value: String(i.orders_today), d: delta(i.orders_today, i.orders_yesterday_same_time), ref: `ontem neste horário (${i.orders_yesterday_same_time})` },
    { icon: "dinheiro", label: "Faturamento de hoje", value: brl(i.sold_today_cents), d: delta(i.sold_today_cents, i.sold_yesterday_same_time_cents), ref: "ontem neste horário" },
    { icon: "cupom", label: "Ticket médio do mês", value: brl(ticket), d: delta(ticket, ticketPrev), ref: "mês passado" },
    { icon: "alerta", label: "Cancelamento no mês", value: cancelRate(i.cancelled_month, i.orders_month), d: delta(rate(i.cancelled_month, i.orders_month), rate(i.cancelled_prev_month, i.orders_prev_month), true), ref: "mês passado" },
    { icon: "central", label: "Tempo médio de entrega", value: i.avg_delivery_min != null ? `${i.avg_delivery_min} min` : "—", d: delta(i.avg_delivery_min, i.avg_delivery_prev_min, true), ref: "mês passado" },
    { icon: "estrela", label: "Nota média das lojas", value: i.rating != null ? String(i.rating).replace(".", ",") : "—", d: { text: `${i.reviews} avaliações`, cls: "" }, ref: "" },
  ];
  const kpiToday = delta(i.sold_today_cents, i.sold_yesterday_same_time_cents);
  const alerts: Alert[] = [...data.alerts, ...charges.filter((c) => c.overdue > 0).map((c): Alert => ({
    priority: 2, kind: "cobranca_vencida", city: c.name, city_id: c.city_id, title: "Cobrança de loja vencida",
    detail: `${c.overdue} ${c.overdue === 1 ? "cobrança" : "cobranças"}, ${brl(c.overdue_cents)}${c.blocked_stores ? ` · ${plural(c.blocked_stores, "loja bloqueada", "lojas bloqueadas")}` : ""}`,
  }))].sort((a, b) => a.priority - b.priority);
  const urgent = alerts.filter((a) => a.priority === 1).length;

  return (
    <>
      <div className="row">
        <div>
          <p className="muted">Todas as cidades · atualiza a cada minuto</p>
          <h1 className="h1">{tab === "geral" ? "A rede hoje" : TABS.find(([k]) => k === tab)?.[1]}</h1>
        </div>
        <PdfButton fileName={reportFileName(["rede", tab, new Date().toISOString().slice(0, 10)])} />
      </div>
      <PrintHeader title={`Rede · ${tab === "geral" ? "A rede hoje" : TABS.find(([k]) => k === tab)?.[1] ?? ""}`} subtitle="Todas as cidades" />

      {tab === "geral" ? (
        <>
          <div className="hero-split">
            <section className="card big">
              <div className="row"><span className="stat-label">Faturamento de hoje na rede</span><Live label="atualiza a cada minuto" /></div>
              <div className="row-left" style={{ alignItems: "baseline", gap: 12 }}>
                <span className="big-value"><CountUp value={i.sold_today_cents} format={brl} /></span>
                {kpiToday.text !== "—" ? <span className={`pill-delta ${kpiToday.cls}`}>{kpiToday.text} vs. ontem neste horário</span> : null}
              </div>
              <p className="stat-sub">{plural(i.orders_today, "pedido", "pedidos")} hoje · mês: {brl(i.sold_month_cents)}</p>
              <AreaChart label="Vendas por dia nos últimos 14 dias" format={brl}
                points={data.days.map((d) => ({ key: d.day, label: d.day.slice(8, 10), value: d.cents, tip: `${d.day.slice(8, 10)}/${d.day.slice(5, 7)} · ${plural(d.orders, "pedido", "pedidos")}` }))} />
            </section>
            <div className="hero-side">
              <Stat icon="carteira" tone="accent" label="Receita da rede no mês (comissões)" value={i.commission_month_cents} format={brl}
                delta={delta(i.commission_month_cents, i.commission_prev_month_cents)} sub="vs. mês passado até hoje" />
              <Stat icon="pedidos" label="Pedidos hoje" value={i.orders_today} delta={delta(i.orders_today, i.orders_yesterday_same_time)}
                sub={`ontem neste horário: ${i.orders_yesterday_same_time}`} spark={data.days.map((d) => d.orders)} />
            </div>
          </div>
          <div className="stats">
            <Stat icon="cidades" label="Cidades" text={plural(i.cities.ativa ?? 0, "ativa", "ativas")} sub={`${i.cities.implantacao ?? 0} em implantação · ${i.cities.pausada ?? 0} pausadas`} />
            <Stat icon="loja" label="Lojas" text={plural(i.stores.ativa ?? 0, "ativa", "ativas")} sub={`${i.stores.aberta_agora ?? 0} abertas agora · ${i.stores.em_analise ?? 0} em análise`} />
            <Stat icon="equipe" tone="green" label="Entregadores online" value={i.partners.online ?? 0} sub={`de ${i.partners.aprovado ?? 0} ativos · ${i.partners.em_analise ?? 0} esperando aprovação`} />
            {kpis.filter((k) => !/hoje|Receita/.test(k.label)).map((k) => (
              <Stat key={k.label} icon={k.icon} label={k.label} text={k.value} delta={k.d.cls || k.d.text.startsWith("▲") || k.d.text.startsWith("▼") ? k.d : undefined}
                sub={k.ref ? `vs. ${k.ref}` : k.d.text} />
            ))}
          </div>
          {urgent ? <p className="tip" style={{ marginTop: 16 }}><strong>{urgent} {urgent === 1 ? "alerta pede" : "alertas pedem"} ação agora</strong><span>Veja na aba Alertas.</span></p> : null}

          <h2 style={{ marginTop: 24 }}>Cidades</h2>
          <div className="cards">
            {data.cities.map((c) => {
              const share = i.sold_month_cents ? c.sold_month_cents / i.sold_month_cents : 0;
              return (
                <button key={c.id} className="card city-card" style={{ borderLeft: `6px solid ${CITY_STATUS[c.status]?.fg ?? "#52525B"}` }} onClick={() => openCity(c.id)} aria-label={`Abrir o painel de ${c.name}`}>
                  <div className="row"><strong style={{ fontSize: 17 }}>{c.name} · {c.state}</strong><Tag s={CITY_STATUS[c.status] ?? { label: c.status, fg: "#52525B", bg: "#ECECF0" }} /></div>
                  <div className="mini-row">
                    <span><b>{brl(c.sold_month_cents)}</b>no mês</span>
                    <span><b>{c.orders_24h}</b>pedidos em 24 h</span>
                    <span><b>{c.stores_active}</b>lojas</span>
                    <span><b>{c.partners_approved}</b>entregadores</span>
                  </div>
                  <div className="share" title={`${Math.round(share * 100)}% do faturamento da rede no mês`}><i style={{ width: `${Math.max(2, share * 100)}%` }} /></div>
                  <span className="stat-sub">{Math.round(share * 100)}% do faturamento da rede no mês</span>
                </button>
              );
            })}
          </div>
          <p className="muted small-up" style={{ marginTop: 8 }}>Clique numa cidade para abrir o painel dela (na primeira vez ele pede o seu login de novo).</p>
          <h3 style={{ marginTop: 24 }}>Mapa das cidades</h3>
          <MapLegend items={[[CITY_COLOR.ativa!, "Ativa"], [CITY_COLOR.implantacao!, "Em implantação"], [CITY_COLOR.pausada!, "Pausada"]]} />
          <PointsMap label="Mapa das cidades da rede" height={380} points={cityPoints.filter((c) => c.lat != null && c.lng != null).map((c) => ({
            id: c.city_id, lat: c.lat!, lng: c.lng!, big: true, color: CITY_COLOR[c.status] ?? "#A1A1AA", label: `${c.name} · ${c.state}`,
            detail: `${c.orders_24h} pedidos em 24 horas · ${c.partners_online} entregadores online`,
          }))} />

          <div className="dash-grid">
            <section className="card">
              <div className="row"><h2>Faturamento mês a mês</h2><span className="legend"><i className="sw now" />Este ano <i className="sw prev" />Ano passado</span></div>
              <CompareBars label="Faturamento mês a mês" format={brl} prevLabel="Ano passado"
                points={data.months.map((m, n) => ({ key: String(n), label: MONTHS[n]!, value: m.this, prev: m.last, tip: MONTHS[n] }))} />
            </section>
          </div>
        </>
      ) : null}

      {tab === "ranking" ? <NetworkRanking onOpen={setProfileCity} version={rankVersion} /> : null}
      {profileCity ? <CityProfile cityId={profileCity} onClose={() => setProfileCity(null)} onChanged={() => { setRankVersion((v) => v + 1); load(); }} /> : null}

      {tab === "cidades" ? (
        <>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Clique na cidade para abrir o painel dela.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!addingCity ? <button className="btn primary" onClick={() => { setAddingCity(true); setCityMsg(null); }}>Cadastrar cidade</button> : null}
            <button className="btn" onClick={() => download("rede-cidades.csv",
              ["Cidade", "Situação", "Responsável", "Lojas ativas", "Entregadores", "Pedidos 24 h", "Faturamento do mês (R$)", "Cancelamento", "Gateway", "Despacho automático"],
              data.cities.map((c) => [`${c.name} - ${c.state}`, CITY_STATUS[c.status]?.label ?? c.status, c.managers.join(", "), c.stores_active, c.partners_approved, c.orders_24h,
                (c.sold_month_cents / 100).toFixed(2).replace(".", ","), cancelRate(c.cancelled_month, c.orders_month), GATEWAY[c.payment_gateway] ?? c.payment_gateway, c.auto_dispatch ? "Ligado" : "Desligado"]))}>Baixar planilha</button>
            </div>
          </div>
          {addingCity ? <NewCityForm onClose={() => setAddingCity(false)} onDone={(t) => { setAddingCity(false); setCityMsg({ ok: true, text: t }); setInviteVersion((v) => v + 1); load(); }} /> : null}
          {cityMsg ? <p className={cityMsg.ok ? "ok-msg" : "error"}>{cityMsg.text}</p> : null}
          <table className="table">
            <thead><tr><th>Cidade</th><th>Situação</th><th>Responsável local</th><th>Lojas</th><th>Entregadores</th><th>Pedidos 24 h</th><th>Faturamento do mês</th><th>Cancelamento</th><th>Pagamento</th><th>Despacho</th></tr></thead>
            <tbody>
              {data.cities.map((c) => (
                <tr key={c.id}>
                  <td><button className="linkbtn" onClick={() => openCity(c.id)}><strong>{c.name} · {c.state}</strong></button>
                    <div style={{ marginTop: 4 }}><button className="btn sm" onClick={() => setProfileCity(c.id)}>Ficha e limites</button></div>
                    <div className="small-up" style={{ marginTop: 6 }}><CityActions city={c} onDone={(text, ok = true) => { setCityMsg({ ok, text }); setInviteVersion((v) => v + 1); load(); }} /></div></td>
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
          <InvitesList cityId={null} version={inviteVersion} onChange={() => setInviteVersion((v) => v + 1)} />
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
              <select className="input" value={segmentFilter} onChange={(e) => setSegmentFilter(e.target.value)} aria-label="Filtrar por segmento">
                <option value="">Todos os segmentos</option>
                {segmentNames.map((g) => <option key={g} value={g}>{g}</option>)}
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
          <h3 style={{ marginTop: 24 }}>Cobranças das lojas</h3>
          <p className="muted">Lojas que devem à operação. Sem multa nem juros: a loja é avisada no vencimento e bloqueada sozinha no dia seguinte, até a central da cidade receber.</p>
          <table className="table" aria-label="Cobranças das lojas por cidade">
            <thead><tr><th>Cidade</th><th>Em aberto</th><th>Valor em aberto</th><th>Vencidas</th><th>Valor vencido</th><th>Lojas bloqueadas por cobrança</th></tr></thead>
            <tbody>
              {charges.map((c) => (
                <tr key={c.city_id}>
                  <td><button className="linkbtn" onClick={() => openCity(c.city_id)}><strong>{c.name}</strong></button></td>
                  <td>{c.open}</td><td>{brl(c.open_cents)}</td><td>{c.overdue}</td><td>{c.overdue ? <strong>{brl(c.overdue_cents)}</strong> : brl(0)}</td><td>{c.blocked_stores}</td>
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

      {tab === "entregadores" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Entregadores aprovados</p><strong>{sum(details.partners, (p) => p.approved)}</strong><p>{sum(details.partners, (p) => p.online)} online agora</p></div>
            <div className="card kpi"><p>Aguardando aprovação</p><strong>{sum(details.partners, (p) => p.pending)}</strong><p>Cadastros em análise nas cidades</p></div>
            <div className="card kpi"><p>Bloqueados</p><strong>{sum(details.partners, (p) => p.suspended)}</strong><p>{sum(details.partners, (p) => p.refused)} cadastros recusados</p></div>
            <div className="card kpi"><p>Entregas em {details.days} dias</p><strong>{sum(details.partners, (p) => p.deliveries)}</strong><p>{brl(sum(details.partners, (p) => p.paid_cents))} em corridas</p></div>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Por cidade. Nota é a média das avaliações dos clientes. Tempo médio é da coleta na loja até a entrega, nos últimos {details.days} dias.</p>
            <button className="btn" onClick={() => download("rede-entregadores.csv",
              ["Cidade", "Aprovados", "Online agora", "Em análise", "Bloqueados", "Recusados", "Nota média", "Entregas", "Tempo médio (min)", "Pago em corridas (R$)"],
              details.partners.map((p) => [p.name, p.approved, p.online, p.pending, p.suspended, p.refused, p.rating ?? "", p.deliveries, p.avg_route_min ?? "", csvMoney(p.paid_cents)]))}>Baixar planilha</button>
          </div>
          <table className="table" aria-label="Entregadores por cidade">
            <thead><tr><th>Cidade</th><th>Aprovados</th><th>Online agora</th><th>Em análise</th><th>Bloqueados</th><th>Nota média</th><th>Entregas</th><th>Tempo médio</th><th>Pago em corridas</th></tr></thead>
            <tbody>
              {details.partners.map((p) => (
                <tr key={p.city_id}>
                  <td><button className="linkbtn" onClick={() => openCity(p.city_id)}><strong>{p.name}</strong></button></td>
                  <td>{p.approved}</td><td>{p.online}</td><td>{p.pending}</td><td>{p.suspended}</td>
                  <td>{p.rating == null ? "—" : String(p.rating).replace(".", ",")}</td>
                  <td>{p.deliveries}</td><td>{p.avg_route_min == null ? "—" : `${p.avg_route_min} min`}</td><td>{brl(p.paid_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {tab === "clientes" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Clientes cadastrados</p><strong>{sum(details.customers, (c) => c.total) + details.customers_without_city}</strong><p>{sum(details.customers, (c) => c.new_30d)} novos em {details.days} dias</p></div>
            <div className="card kpi"><p>Compraram em {details.days} dias</p><strong>{sum(details.customers, (c) => c.active_30d)}</strong><p>{pct(sum(details.customers, (c) => c.active_30d), sum(details.customers, (c) => c.total))} da base</p></div>
            <div className="card kpi"><p>Compraram de novo</p><strong>{sum(details.customers, (c) => c.repeat_30d)}</strong><p>{pct(sum(details.customers, (c) => c.repeat_30d), sum(details.customers, (c) => c.active_30d))} de quem comprou</p></div>
            <div className="card kpi"><p>Vieram por indicação</p><strong>{sum(details.customers, (c) => c.referred)}</strong><p>Os demais se cadastraram direto no app</p></div>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Só contagens por cidade, sem nome nem telefone de cliente. Pedidos lançados são os feitos por telefone pela central ou pela loja.</p>
            <button className="btn" onClick={() => download("rede-clientes.csv",
              ["Cidade", "Cadastrados", "Novos", "Compraram", "Compraram de novo", "Por indicação", "Com e-mail", "Aceitam propaganda", "Pedidos pelo app", "Pedidos lançados"],
              details.customers.map((c) => [c.name, c.total, c.new_30d, c.active_30d, c.repeat_30d, c.referred, c.with_email, c.marketing_consent, c.orders_app, c.orders_launched]))}>Baixar planilha</button>
          </div>
          <table className="table" aria-label="Clientes por cidade">
            <thead><tr><th>Cidade</th><th>Cadastrados</th><th>Novos</th><th>Compraram</th><th>Compraram de novo</th><th>Por indicação</th><th>Com e-mail</th><th>Aceitam propaganda</th><th>Pedidos pelo app</th><th>Pedidos lançados</th></tr></thead>
            <tbody>
              {details.customers.map((c) => (
                <tr key={c.city_id}>
                  <td><strong>{c.name}</strong></td>
                  <td>{c.total}</td><td>{c.new_30d}</td><td>{c.active_30d}</td><td>{c.repeat_30d} <span className="muted">· {pct(c.repeat_30d, c.active_30d)}</span></td>
                  <td>{c.referred}</td><td>{c.with_email}</td><td>{c.marketing_consent}</td><td>{c.orders_app}</td><td>{c.orders_launched}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {tab === "marketing" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Campanhas ligadas</p><strong>{sum(details.marketing.cities, (m) => m.campaigns_active)}</strong><p>{sum(details.marketing.cities, (m) => m.sends_push + m.sends_whatsapp)} envios em {details.days} dias</p></div>
            <div className="card kpi"><p>Cupons valendo</p><strong>{sum(details.marketing.cities, (m) => m.coupons_active)}</strong><p>{sum(details.marketing.cities, (m) => m.coupon_orders)} pedidos com cupom</p></div>
            <div className="card kpi"><p>Desconto dado em cupons</p><strong>{brl(sum(details.marketing.cities, (m) => m.discount_cents))}</strong><p>{brl(sum(details.marketing.cities, (m) => m.discount_store_cents))} pagos pelas lojas</p></div>
            <div className="card kpi"><p>Cashback gerado</p><strong>{brl(sum(details.marketing.cities, (m) => m.cashback_cents))}</strong><p>{sum(details.marketing.cities, (m) => m.banners_active)} banners no ar</p></div>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Últimos {details.days} dias, por cidade. O custo aqui é o desconto e o cashback; o preço de cada envio ainda não é registrado.</p>
            <button className="btn" onClick={() => download("rede-marketing.csv",
              ["Cidade", "Campanhas ligadas", "Notificações", "WhatsApp", "Envios com falha", "Cupons valendo", "Pedidos com cupom", "Desconto (R$)", "Desconto pago pelas lojas (R$)", "Cashback (R$)", "Banners no ar"],
              details.marketing.cities.map((m) => [m.name, m.campaigns_active, m.sends_push, m.sends_whatsapp, m.sends_failed, m.coupons_active, m.coupon_orders, csvMoney(m.discount_cents), csvMoney(m.discount_store_cents), csvMoney(m.cashback_cents), m.banners_active]))}>Baixar planilha</button>
          </div>
          <table className="table" aria-label="Marketing por cidade">
            <thead><tr><th>Cidade</th><th>Campanhas ligadas</th><th>Notificações</th><th>WhatsApp</th><th>Falhas</th><th>Cupons valendo</th><th>Pedidos com cupom</th><th>Desconto</th><th>Cashback</th><th>Banners</th></tr></thead>
            <tbody>
              {details.marketing.cities.map((m) => (
                <tr key={m.city_id}>
                  <td><button className="linkbtn" onClick={() => openCity(m.city_id)}><strong>{m.name}</strong></button></td>
                  <td>{m.campaigns_active}</td><td>{m.sends_push}</td><td>{m.sends_whatsapp}</td><td>{m.sends_failed}</td><td>{m.coupons_active}</td><td>{m.coupon_orders}</td>
                  <td>{brl(m.discount_cents)}</td><td>{brl(m.cashback_cents)}</td><td>{m.banners_active}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 style={{ marginTop: 24 }}>Campanhas</h3>
          <table className="table" aria-label="Campanhas">
            <thead><tr><th>Cidade</th><th>Campanha</th><th>Canal</th><th>Situação</th><th>Envios em {details.days} dias</th><th>Última vez</th></tr></thead>
            <tbody>
              {details.marketing.campaigns.length === 0 ? <tr><td colSpan={6} className="muted">Nenhuma campanha criada.</td></tr> : null}
              {details.marketing.campaigns.map((g) => (
                <tr key={g.id}>
                  <td>{g.city}</td><td><strong>{g.title}</strong></td><td>{CHANNEL[g.channel] ?? g.channel}</td><td>{g.active ? "Ligada" : "Desligada"}</td><td>{g.sends}</td>
                  <td>{g.last_run_at ? new Date(g.last_run_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="tip" style={{ marginTop: 16 }}><strong>Ainda não entra aqui</strong><span>E-mail de propaganda e sorteios, que ainda vão ser construídos. Propaganda por SMS não existe no app, como combinado.</span></p>
        </>
      ) : null}

      {tab === "qualidade" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Cancelamento em {details.days} dias</p><strong>{cancelRate(sum(details.quality.cities, (q) => q.cancelled), sum(details.quality.cities, (q) => q.orders))}</strong><p>{sum(details.quality.cities, (q) => q.cancelled)} pedidos cancelados</p></div>
            <div className="card kpi"><p>Avaliações com nota baixa</p><strong>{sum(details.quality.cities, (q) => q.low_reviews)}</strong><p>Nota 1 ou 2, de {sum(details.quality.cities, (q) => q.reviews)} avaliações</p></div>
            <div className="card kpi"><p>Demora para achar entregador</p><strong>{sum(details.quality.cities, (q) => q.late_dispatch)}</strong><p>Pedidos que esperaram mais de 2 minutos</p></div>
            <div className="card kpi"><p>Incidentes</p><strong>{sum(details.quality.cities, (q) => q.refunds + q.unattended)}</strong><p>{sum(details.quality.cities, (q) => q.refunds)} estornos e {sum(details.quality.cities, (q) => q.unattended)} taxas de não atendido</p></div>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Últimos {details.days} dias, por cidade.</p>
            <button className="btn" onClick={() => download("rede-qualidade.csv",
              ["Cidade", "Pedidos vendidos", "Cancelados", "Cancelamento", "Avaliações", "Nota baixa", "Comentários ocultos", "Estornos", "Não atendido", "Demora para achar entregador"],
              details.quality.cities.map((q) => [q.name, q.orders, q.cancelled, cancelRate(q.cancelled, q.orders), q.reviews, q.low_reviews, q.hidden_reviews, q.refunds, q.unattended, q.late_dispatch]))}>Baixar planilha</button>
          </div>
          <table className="table" aria-label="Qualidade por cidade">
            <thead><tr><th>Cidade</th><th>Cancelamento</th><th>Avaliações</th><th>Nota baixa</th><th>Comentários ocultos</th><th>Estornos</th><th>Não atendido</th><th>Demora para achar entregador</th></tr></thead>
            <tbody>
              {details.quality.cities.map((q) => (
                <tr key={q.city_id}>
                  <td><button className="linkbtn" onClick={() => openCity(q.city_id)}><strong>{q.name}</strong></button></td>
                  <td>{cancelRate(q.cancelled, q.orders)} <span className="muted">· {q.cancelled}</span></td>
                  <td>{q.reviews}</td><td>{q.low_reviews}</td><td>{q.hidden_reviews}</td><td>{q.refunds}</td><td>{q.unattended}</td><td>{q.late_dispatch}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 style={{ marginTop: 24 }}>Cancelamentos por motivo</h3>
          <table className="table" aria-label="Cancelamentos por motivo">
            <thead><tr><th>Motivo</th><th>Quem cancelou</th><th>Cidade</th><th>Pedidos</th></tr></thead>
            <tbody>
              {details.quality.cancel_reasons.length === 0 ? <tr><td colSpan={4} className="muted">Nenhum cancelamento no período.</td></tr> : null}
              {details.quality.cancel_reasons.map((r, n) => (
                <tr key={n}><td><strong>{r.reason}</strong></td><td>{CANCELLED_BY[r.status] ?? r.status}</td><td>{r.city}</td><td>{r.n}</td></tr>
              ))}
            </tbody>
          </table>
          <h3 style={{ marginTop: 24 }}>Demora para achar entregador, por hora do dia</h3>
          {[0, 12].map((start) => (
            <table key={start} className="table" style={{ marginTop: start ? 8 : undefined }} aria-label={`Demora para achar entregador, das ${start}h às ${start + 11}h`}>
              <thead><tr>{details.quality.late_by_hour.slice(start, start + 12).map((_, h) => <th key={h}>{start + h}h</th>)}</tr></thead>
              <tbody><tr>{details.quality.late_by_hour.slice(start, start + 12).map((n, h) => <td key={h}>{n || <span className="muted">0</span>}</td>)}</tr></tbody>
            </table>
          ))}
        </>
      ) : null}

      {tab === "pronto" ? <Readiness /> : null}
      {tab === "config" ? <><NetworkSecurity /><NetworkSettings cities={data.cities.map((c) => ({ id: c.id, name: c.name }))} /></> : null}

      {tab === "suporte" ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Aguardando resposta</p><strong>{sum(support, (x) => x.open)}</strong><p>Chamados das lojas ainda sem resposta</p></div>
            <div className="card kpi"><p>Abertos em 30 dias</p><strong>{sum(support, (x) => x.created_30d)}</strong><p>{sum(support, (x) => x.problema)} problemas, {sum(support, (x) => x.duvida)} dúvidas, {sum(support, (x) => x.sugestao)} sugestões</p></div>
            <div className="card kpi"><p>Respondidos</p><strong>{sum(support, (x) => x.answered)}</strong><p>Com resposta, esperando a loja ou o encerramento</p></div>
            <div className="card kpi"><p>Encerrados em 30 dias</p><strong>{sum(support, (x) => x.closed_30d)}</strong><p>Fechados pela central da cidade</p></div>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <p className="muted">Por cidade. Tempo de resposta é a média até a primeira resposta, nos chamados dos últimos 30 dias. Quem responde é a central de cada cidade.</p>
            <button className="btn" onClick={() => download("rede-suporte.csv",
              ["Cidade", "Aguardando resposta", "Respondidos", "Encerrados em 30 dias", "Abertos em 30 dias", "Dúvidas", "Sugestões", "Problemas", "Tempo médio de resposta (min)"],
              support.map((x) => [x.name, x.open, x.answered, x.closed_30d, x.created_30d, x.duvida, x.sugestao, x.problema, x.avg_reply_min ?? ""]))}>Baixar planilha</button>
          </div>
          <table className="table" aria-label="Suporte por cidade">
            <thead><tr><th>Cidade</th><th>Aguardando resposta</th><th>Mais antigo sem resposta</th><th>Respondidos</th><th>Abertos em 30 dias</th><th>Dúvidas</th><th>Sugestões</th><th>Problemas</th><th>Tempo médio de resposta</th></tr></thead>
            <tbody>
              {support.map((x) => (
                <tr key={x.city_id}>
                  <td><button className="linkbtn" onClick={() => openCity(x.city_id)}><strong>{x.name}</strong></button></td>
                  <td>{x.open}</td>
                  <td>{x.oldest_open_at ? `há ${minutes(Math.max(1, Math.round((new Date(data.generated_at).getTime() - new Date(x.oldest_open_at).getTime()) / 60000)))}` : "—"}</td>
                  <td>{x.answered}</td><td>{x.created_30d}</td><td>{x.duvida}</td><td>{x.sugestao}</td><td>{x.problema}</td><td>{minutes(x.avg_reply_min)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {tab === "alertas" ? (
        alerts.length === 0 ? <p className="ok-msg" style={{ marginTop: 16 }}>Nenhum alerta agora.</p> : (
          <table className="table" style={{ marginTop: 16 }}>
            <thead><tr><th>Prioridade</th><th>Cidade</th><th>O que está acontecendo</th><th>Detalhe</th></tr></thead>
            <tbody>
              {alerts.map((a, n) => (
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

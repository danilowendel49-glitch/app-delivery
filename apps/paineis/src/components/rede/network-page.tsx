"use client";

import { everyWhileVisible } from "@/lib/poll";
import { Empty, Loading } from "@/components/ui";
import { CITY_PERIODS, CITY_PERIOD_IN, cityPeriodRange, plural, reportFileName, type CityPeriod } from "@app/shared";
import { PdfButton, PrintHeader } from "@/components/reports-detail";

// Painel da rede (briefing, seção 25): a rede inteira numa tela, com atalho para cada cidade.
import { Readiness } from "./readiness";
import { NetworkSecurity } from "./security";
import { NetworkSettings } from "./settings";
import { NetworkTeam } from "./network-team";
import { PlatformCategories } from "./platform-categories";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { InvitesList } from "../cidade/new-store";
import { CityActions, NewAdminForm, NewCityForm } from "./new-city";
import { CityProfile } from "./city-profile";
import { NetworkRanking } from "./ranking";
import { MapLegend, PointsMap } from "@/components/points-map";
import { getSupabase, startCityVisit, startStoreVisit } from "@/lib/supabase";
import { CompareBars } from "@/components/charts";
import { NetworkDashboard } from "./network-dashboard";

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

export const TABS = [["geral", "Visão geral"], ["ranking", "Ranking das cidades"], ["cidades", "Cidades"], ["lojas", "Lojas"], ["entregadores", "Entregadores"], ["clientes", "Clientes"], ["financeiro", "Financeiro"], ["marketing", "Marketing"], ["qualidade", "Qualidade"], ["suporte", "Suporte"], ["alertas", "Alertas"], ["pronto", "Pronto para ligar"], ["config", "Ajustes"]] as const;
export type Tab = (typeof TABS)[number][0];
const CITY_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  ativa: { label: "Ativa", tone: "ok" },
  implantacao: { label: "Em implantação", tone: "warn" },
  pausada: { label: "Pausada", tone: "bad" },
};
const STORE_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  ativa: { label: "Ativa", tone: "ok" },
  em_analise: { label: "Em análise", tone: "warn" },
  pausada: { label: "Pausada", tone: "off" },
  bloqueada: { label: "Bloqueada", tone: "bad" },
};
const PRIORITY: Record<number, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  1: { label: "Agir agora", tone: "bad" },
  2: { label: "Olhar hoje", tone: "warn" },
  3: { label: "Acompanhar", tone: "off" },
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
  if (p >= 400) return { text: `${Math.round(cur / prev)}x`, cls: good ? "up" : "down" };
  return { text: `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`, cls: p === 0 ? "" : good ? "up" : "down" };
}

function Tag({ s }: { s: { label: string; tone: "ok" | "warn" | "bad" | "off" } }) {
  return <span className="tag" data-tone={s.tone}>{s.label}</span>;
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
    cities: { city_id: string; name: string; campaigns_active: number; sends_push: number; sends_whatsapp: number; sends_email: number; sends_failed: number; notices: number; coupons_active: number; coupon_orders: number; discount_cents: number; discount_store_cents: number; cashback_cents: number; banners_active: number }[];
    campaigns: { id: string; city_id: string; city: string; title: string; channel: string; active: boolean; last_run_at: string | null; sends: number }[];
  };
};
const CANCELLED_BY: Record<string, string> = { cancelado_cliente: "Cliente", cancelado_loja: "Loja ou central", cancelado_sistema: "Sistema", recusado: "Loja recusou" };
const CHANNEL: Record<string, string> = { push: "Notificação", whatsapp: "WhatsApp", email: "E-mail" };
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
  charge: { status: "aberta" | "paga" | "perdoada"; amount_cents: number; support_cents: number; due_date: string } | null;
  open_count: number; open_cents: number; overdue_cents: number; next_due_date: string | null;
};
const ROYALTY_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "off" }> = {
  aberta: { label: "Em aberto", tone: "warn" }, paga: { label: "Paga", tone: "ok" }, perdoada: { label: "Perdoada", tone: "off" },
};
const royaltyStatus = (r: Royalty) => (!r.charge ? { label: "Sem cobrança", tone: "off" as const }
  : r.charge.status === "aberta" && r.charge.due_date < todayBr() ? { label: "Vencida", tone: "bad" as const } : ROYALTY_STATUS[r.charge.status]!);
const todayBr = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const royaltyPct = (bp: number) => `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const dayBr = (iso: string) => iso.split("-").reverse().join("/");
const monthBr = (ym: string) => ym.split("-").reverse().join("/");
const csvMoney = (v: number) => (v / 100).toFixed(2).replace(".", ",");

type Sales = {
  from: string; to: string; days: number;
  cities: { id: string; orders: number; cancelled: number; sold_cents: number; commission_cents: number; prev_commission_cents: number; online_cents: number }[];
  stores: { id: string; orders: number; sold_cents: number }[];
};
const NO_SALE = { orders: 0, cancelled: 0, sold_cents: 0, commission_cents: 0, prev_commission_cents: 0, online_cents: 0 };
/** Telas que não olham um período: o que está acontecendo agora e as de ajuste. */
const NO_PERIOD: Tab[] = ["alertas", "pronto", "config"];

export function NetworkPage({ tab, period, onPeriod, onAlerts }: { tab: Tab; period: CityPeriod; onPeriod: (p: CityPeriod) => void; onAlerts?: (n: number) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [royalties, setRoyalties] = useState<Royalty[]>([]);
  const [details, setDetails] = useState<Details | null>(null);
  const [sales, setSales] = useState<Sales | null>(null);
  const [entering, setEntering] = useState<string | null>(null);
  const [storeMsg, setStoreMsg] = useState<string | null>(null);
  const [support, setSupport] = useState<Support[]>([]);
  const [charges, setCharges] = useState<Charges[]>([]);
  const [cityPoints, setCityPoints] = useState<CityPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cityFilter, setCityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("");
  const [addingCity, setAddingCity] = useState(false);
  const [adminCity, setAdminCity] = useState<{ id: string; name: string } | null>(null);
  const [cityMsg, setCityMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [inviteVersion, setInviteVersion] = useState(0);
  const [profileCity, setProfileCity] = useState<string | null>(null);
  const [rankVersion, setRankVersion] = useState(0);
  /**
   * Abre o painel da cidade já na cidade escolhida (a conta da rede tem acesso a todas).
   * Entra com o login da rede, sem pedir de novo; no topo da cidade há "voltar para a rede".
   */
  const openCity = (id: string) => {
    startCityVisit(id);
    window.location.assign("/cidade");
  };

  /** Abre o painel da loja com o login da rede (visita de 2 horas, registrada, igual à da central da cidade). */
  const openStore = async (id: string) => {
    setEntering(id);
    setStoreMsg(null);
    const { error: e } = await getSupabase().rpc("city_enter_store", { store_id: id });
    if (e) { setEntering(null); setStoreMsg(e.message); return; }
    startStoreVisit();
    window.location.assign("/loja");
  };

  // Só vale a resposta do último período pedido (trocar rápido não mistura os números)
  const wanted = useRef(period);
  const load = useCallback(() => {
    wanted.current = period;
    const r = cityPeriodRange(period, new Date());
    const range = { from_day: r.from, to_day: r.to };
    const still = () => wanted.current === period;
    getSupabase().rpc("network_overview").then(({ data: d, error: e }) => {
      if (e) setError(e.message); else { setData(d as unknown as Overview); setError(null); }
    });
    getSupabase().rpc("network_sales", range).then(({ data: d }) => { if (d && still()) setSales(d as unknown as Sales); });
    getSupabase().rpc("network_details", range).then(({ data: d }) => { if (d && still()) setDetails(d as unknown as Details); });
    getSupabase().rpc("network_support", range).then(({ data: d }) => { if (d && still()) setSupport(d as unknown as Support[]); });
    getSupabase().rpc("network_charges").then(({ data: d }) => { if (d) setCharges(d as unknown as Charges[]); });
    getSupabase().rpc("network_map").then(({ data: d }) => { if (d) setCityPoints(d as unknown as CityPoint[]); });
    getSupabase().rpc("network_royalties").then(({ data: d }) => { if (d) setRoyalties(d as unknown as Royalty[]); });
  }, [period]);
  useEffect(() => {
    load();
    const stopPoll = everyWhileVisible(load, 60_000);
    return () => stopPoll();
  }, [load]);

  // Avisa o menu quantos alertas há (número ao lado de "Alertas")
  const extra = extraAlerts(data, charges, royalties, details);
  const alertCount = (data?.alerts.length ?? 0) + extra.length;
  useEffect(() => { onAlerts?.(alertCount); }, [onAlerts, alertCount]);

  const stores = useMemo(() => (data?.stores ?? []).filter((s) => (!cityFilter || s.city_id === cityFilter) && (!statusFilter || s.status === statusFilter)
    && (!segmentFilter || (s.segment ?? "") === segmentFilter)), [data, cityFilter, statusFilter, segmentFilter]);
  const segmentNames = useMemo(() => [...new Set((data?.stores ?? []).map((s) => s.segment).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, "pt-BR")), [data]);

  if (error) return <p className="error">{error}</p>;
  if (!data || !sales) return <Loading kind="page" label="Carregando a rede…" />;
  const citySale = (id: string) => sales.cities.find((x) => x.id === id) ?? NO_SALE;
  const storeSale = (id: string) => sales.stores.find((x) => x.id === id) ?? NO_SALE;
  const span = CITY_PERIOD_IN[period];
  const commission = sum(sales.cities, (c) => c.commission_cents), commissionPrev = sum(sales.cities, (c) => c.prev_commission_cents);
  const range = cityPeriodRange(period, new Date());
  const busy = sales.from !== range.from || sales.to !== range.to; // trocou o período e os números novos ainda não chegaram
  const hasPeriod = !NO_PERIOD.includes(tab);
  const i = data.indicators;
  const alerts: Alert[] = [...data.alerts, ...extra].sort((a, b) => a.priority - b.priority);
  const urgent = alerts.filter((a) => a.priority === 1).length;

  return (
    <>
      <div className="row">
        <div>
          <p className="muted">{tab === "config" ? "Vale para a rede inteira" : tab === "pronto" ? "Conferência de cada cidade" : hasPeriod ? `Todas as cidades · ${sales.from === sales.to ? dayBr(sales.to) : `${dayBr(sales.from)} a ${dayBr(sales.to)}`}` : "Todas as cidades · atualiza a cada minuto"}</p>
          <h1 className="h1">{TABS.find(([k]) => k === tab)?.[1]}</h1>
        </div>
        {tab === "config" ? null : <PdfButton fileName={reportFileName(["rede", tab, new Date().toISOString().slice(0, 10)])} />}
      </div>
      <PrintHeader title={`Rede · ${TABS.find(([k]) => k === tab)?.[1] ?? ""}`} subtitle={hasPeriod ? `Todas as cidades · ${dayBr(sales.from)} a ${dayBr(sales.to)}` : "Todas as cidades"} />
      {hasPeriod ? (
        <div className="seg seg-scroll period-bar" data-fit data-busy={busy || undefined} role="group" aria-label="Período">
          {CITY_PERIODS.map(([k, label]) => <button key={k} className={period === k ? "on" : ""} aria-pressed={period === k} onClick={() => onPeriod(k)}>{label}</button>)}
        </div>
      ) : null}
      {storeMsg ? <p className="error">{storeMsg}</p> : null}

      {tab === "geral" ? (
        <>
          <NetworkDashboard i={i} brl={brl} onOpenCity={openCity} onOpenStore={openStore} urgent={urgent} period={period} />

          <section className="card dz-card net-map">
            <div className="dz-card-head"><h2>Mapa das cidades</h2>
              <MapLegend items={[[CITY_COLOR.ativa!, "Ativa"], [CITY_COLOR.implantacao!, "Em implantação"], [CITY_COLOR.pausada!, "Pausada"]]} /></div>
            <PointsMap label="Mapa das cidades da rede" height={cityPoints.length <= 4 ? 260 : 380} points={cityPoints.filter((c) => c.lat != null && c.lng != null).map((c) => ({
              id: c.city_id, lat: c.lat!, lng: c.lng!, big: true, color: CITY_COLOR[c.status] ?? "#A1A1AA", label: `${c.name} · ${c.state}`,
              detail: `${c.orders_24h} pedidos em 24 horas · ${c.partners_online} entregadores online`,
            }))} />
          </section>

          <div className="dash-grid">
            <section className="card">
              <div className="row"><h2>Faturamento mês a mês</h2><span className="legend"><i className="sw now" />Este ano <i className="sw prev" />Ano passado</span></div>
              <CompareBars label="Faturamento mês a mês" format={brl} prevLabel="Ano passado" axis={(v) => (v >= 100_000 ? `R$\u00a0${(v / 100_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}\u00a0mil` : `R$\u00a0${Math.round(v / 100)}`)}
                points={data.months.map((m, n) => ({ key: String(n), label: MONTHS[n]!, value: m.this, prev: m.last, tip: MONTHS[n] }))} />
            </section>
          </div>
        </>
      ) : null}

      {tab === "ranking" ? <NetworkRanking onOpen={setProfileCity} version={rankVersion} period={period} /> : null}
      {profileCity ? <CityProfile cityId={profileCity} onClose={() => setProfileCity(null)} onChanged={() => { setRankVersion((v) => v + 1); load(); }} /> : null}

      {tab === "cidades" ? (
        <>
          <div className="row">
            <p className="muted">Clique na cidade para abrir o painel dela.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!addingCity ? <button className="btn primary" onClick={() => { setAddingCity(true); setAdminCity(null); setCityMsg(null); }}>Cadastrar cidade</button> : null}
            <button className="btn" onClick={() => download("rede-cidades.csv",
              ["Cidade", "Situação", "Responsável", "Lojas ativas", "Entregadores", "Pedidos 24 h", "Vendido no período (R$)", "Cancelamento", "Gateway", "Despacho automático"],
              data.cities.map((c) => [`${c.name} - ${c.state}`, CITY_STATUS[c.status]?.label ?? c.status, c.managers.join(", "), c.stores_active, c.partners_approved, c.orders_24h,
                csvMoney(citySale(c.id).sold_cents), cancelRate(citySale(c.id).cancelled, citySale(c.id).orders), GATEWAY[c.payment_gateway] ?? c.payment_gateway, c.auto_dispatch ? "Ligado" : "Desligado"]))}>Baixar planilha</button>
            </div>
          </div>
          {addingCity ? <NewCityForm onClose={() => setAddingCity(false)} onDone={(t) => { setAddingCity(false); setCityMsg({ ok: true, text: t }); setInviteVersion((v) => v + 1); load(); }} /> : null}
          {adminCity ? <NewAdminForm key={adminCity.id} city={adminCity} onClose={() => setAdminCity(null)} onDone={(t) => { setAdminCity(null); setCityMsg({ ok: true, text: t }); setInviteVersion((v) => v + 1); load(); }} /> : null}
          {cityMsg ? <p className={cityMsg.ok ? "ok-msg" : "error"}>{cityMsg.text}</p> : null}
          <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Cidade</th><th>Situação</th><th>Franqueado</th><th>Lojas</th><th>Entregadores</th><th>Pedidos 24 h</th><th>Vendido</th><th>Cancel.</th><th>Pagamento</th><th /></tr></thead>
            <tbody>
              {data.cities.map((c) => (
                <tr key={c.id}>
                  <td className="nowrap"><button className="linkbtn" onClick={() => openCity(c.id)}><strong>{c.name}</strong></button><div className="muted small-up">{c.state}</div></td>
                  <td><Tag s={CITY_STATUS[c.status] ?? { label: c.status, tone: "off" }} /></td>
                  <td>{c.managers.length ? c.managers.join(", ") : <span className="muted">Sem responsável</span>}</td>
                  <td>{c.stores_active}{c.stores_pending ? <span className="muted"> · {c.stores_pending} em análise</span> : null}</td>
                  <td>{c.partners_approved}{c.partners_pending ? <span className="muted"> · {plural(c.partners_pending, "pendente", "pendentes")}</span> : null}</td>
                  <td>{c.orders_24h}</td>
                  <td>{brl(citySale(c.id).sold_cents)}</td>
                  <td>{cancelRate(citySale(c.id).cancelled, citySale(c.id).orders)}</td>
                  <td>{GATEWAY[c.payment_gateway] ?? c.payment_gateway}<div className="muted small-up">despacho {c.auto_dispatch ? "automático" : "na mão"}</div></td>
                  <td><CityActions city={c} onAddAdmin={() => { setAddingCity(false); setAdminCity({ id: c.id, name: c.name }); setCityMsg(null); }} onProfile={() => setProfileCity(c.id)} onDone={(text, ok = true) => { setCityMsg({ ok, text }); setInviteVersion((v) => v + 1); load(); }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <InvitesList cityId={null} version={inviteVersion} onChange={() => setInviteVersion((v) => v + 1)} />
        </>
      ) : null}

      {tab === "lojas" ? (
        <>
          <div className="row">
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
              <span className="muted">{plural(stores.length, "loja", "lojas")}</span>
            </div>
            <button className="btn" onClick={() => download("rede-lojas.csv",
              ["Loja", "Cidade", "Segmento", "Situação", "Aberta agora", "Comissão (%)", "Repasse", "Pedidos no período", "Vendido no período (R$)", "Pendências"],
              stores.map((s) => [s.name, s.city, s.segment ?? "", STORE_STATUS[s.status]?.label ?? s.status, s.open_now ? "Sim" : "Não", (s.commission_bp / 100).toFixed(2).replace(".", ","),
                FREQUENCY[s.payout_frequency] ?? s.payout_frequency, storeSale(s.id).orders, csvMoney(storeSale(s.id).sold_cents), pending(s).join(", ")]))}>Baixar planilha</button>
          </div>
          <p className="muted">Clique na loja para abrir o painel dela. A visita dura 2 horas e fica registrada com o seu nome.</p>
          <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Loja</th><th>Cidade</th><th>Segmento</th><th>Situação</th><th>Agora</th><th>Comissão</th><th>Pedidos</th><th>Vendido</th><th>Pendências de cadastro</th></tr></thead>
            <tbody>
              {stores.map((s) => (
                <tr key={s.id}>
                  <td><button className="linkbtn" disabled={entering !== null} title="Abrir o painel da loja" onClick={() => void openStore(s.id)}><strong>{entering === s.id ? "Abrindo…" : s.name}</strong></button></td>
                  <td><button className="linkbtn" onClick={() => openCity(s.city_id)}>{s.city}</button></td>
                  <td>{s.segment ?? "—"}</td>
                  <td><Tag s={STORE_STATUS[s.status] ?? { label: s.status, tone: "off" }} /></td>
                  <td>{s.status !== "ativa" ? "—" : s.open_now ? "Aberta" : "Fechada"}</td>
                  <td>{(s.commission_bp / 100).toLocaleString("pt-BR")}%</td>
                  <td>{storeSale(s.id).orders}</td>
                  <td>{brl(storeSale(s.id).sold_cents)}</td>
                  <td>{pending(s).length ? pending(s).join(" · ") : <span className="muted">Nenhuma</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      ) : null}

      {tab === "financeiro" ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Comissões das lojas</p><strong>{brl(commission)}</strong><p><span className={`delta ${delta(commission, commissionPrev).cls}`}>{delta(commission, commissionPrev).text}</span> contra os {sales.days} dias antes</p></div>
            <div className="card kpi"><p>Recebido pelo app (Pix e cartão)</p><strong>{brl(sum(sales.cities, (c) => c.online_cents))}</strong><p>Entra na conta da operação; a loja recebe no repasse</p></div>
            <div className="card kpi"><p>Repasses a pagar</p><strong>{brl(data.cities.reduce((t, c) => t + c.payouts_to_pay_cents, 0))}</strong><p>{data.cities.reduce((t, c) => t + c.payouts_to_pay, 0)} fechamentos de lojas e entregadores</p></div>
            <div className="card kpi"><p>A receber de lojas e entregadores</p><strong>{brl(data.cities.reduce((t, c) => t + c.payouts_to_receive_cents, 0))}</strong><p>{data.cities.reduce((t, c) => t + c.payouts_to_receive, 0)} cobranças em aberto</p></div>
          </div>
          <section className="card stack">
          <div className="row">
            <div><h2>Dinheiro por cidade</h2><p className="muted">Vendido, comissão e recebido são do período. Repasses e cobranças são o que está em aberto hoje.</p></div>
            <button className="btn" onClick={() => download("rede-financeiro.csv",
              ["Cidade", "Vendido no período (R$)", "Comissão no período (R$)", "Recebido pelo app (R$)", "Repasses a pagar (R$)", "A receber (R$)", "Gateway"],
              data.cities.map((c) => [`${c.name} - ${c.state}`, ...[citySale(c.id).sold_cents, citySale(c.id).commission_cents, citySale(c.id).online_cents, c.payouts_to_pay_cents, c.payouts_to_receive_cents].map((v) => (v / 100).toFixed(2).replace(".", ",")), GATEWAY[c.payment_gateway] ?? c.payment_gateway]))}>Baixar planilha</button>
          </div>
          <table className="table">
            <thead><tr><th>Cidade</th><th>Vendido</th><th>Comissão</th><th>Recebido pelo app</th><th>Repasses a pagar</th><th>A receber</th><th>Gateway</th></tr></thead>
            <tbody>
              {data.cities.map((c) => (
                <tr key={c.id}>
                  <td><button className="linkbtn" onClick={() => openCity(c.id)}><strong>{c.name} · {c.state}</strong></button></td>
                  <td>{brl(citySale(c.id).sold_cents)}</td>
                  <td>{brl(citySale(c.id).commission_cents)}</td>
                  <td>{brl(citySale(c.id).online_cents)}</td>
                  <td>{brl(c.payouts_to_pay_cents)}{c.payouts_to_pay ? <div className="muted small-up nowrap">{plural(c.payouts_to_pay, "fechamento", "fechamentos")}</div> : null}</td>
                  <td>{brl(c.payouts_to_receive_cents)}{c.payouts_to_receive ? <div className="muted small-up nowrap">{plural(c.payouts_to_receive, "cobrança", "cobranças")}</div> : null}</td>
                  <td>{GATEWAY[c.payment_gateway] ?? c.payment_gateway}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </section>
          <section className="card stack">
          <div><h2>Cobranças das lojas</h2>
          <p className="muted">Lojas que devem à operação. Sem multa nem juros: a loja é avisada no vencimento e bloqueada sozinha no dia seguinte, até a central da cidade receber.</p></div>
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
          </section>
          <section className="card stack">
          <div className="row">
            <div><h2>Royalties das cidades</h2><p className="muted">Percentual do vendido mais a mensalidade de suporte. {sum(royalties, (r) => r.open_cents) ? <><strong>{brl(sum(royalties, (r) => r.open_cents))}</strong> em aberto na rede. </> : "Nada em aberto. "}Para dar baixa, mudar a mensalidade ou travar a gestão, clique na cidade para abrir a ficha.</p></div>
            <button className="btn" onClick={() => download("rede-royalties.csv",
              ["Cidade", "Percentual", "Mês fechado", "Vendido no mês fechado (R$)", "Royalties do mês fechado (R$)", "Suporte (R$)", "Cobrança do mês fechado (R$)", "Situação", "Vencimento", "Total em aberto (R$)", "Vendido no mês atual (R$)", "Royalties do mês atual até agora (R$)", "Próximo vencimento"],
              royalties.map((r) => { const c = data.cities.find((x) => x.id === r.city_id); return [c ? `${c.name} - ${c.state}` : r.city_id, royaltyPct(r.royalty_bp), monthBr(r.prev_month), csvMoney(r.prev_sold_cents), csvMoney(r.prev_royalty_cents), csvMoney(r.charge?.support_cents ?? 0), csvMoney(r.charge?.amount_cents ?? 0), royaltyStatus(r).label, r.charge ? dayBr(r.charge.due_date) : "", csvMoney(r.open_cents), csvMoney(r.sold_cents), csvMoney(r.royalty_cents), dayBr(r.due_date)]; }))}>Baixar planilha de royalties</button>
          </div>
          <div className="table-wrap">
          <table className="table" aria-label="Royalties das cidades">
            <thead><tr><th>Cidade</th><th>Mês passado</th><th>Cobrança</th><th>Vencimento</th><th>Situação</th><th>Total em aberto</th><th>Este mês, até agora</th></tr></thead>
            <tbody>
              {royalties.map((r) => {
                const c = data.cities.find((x) => x.id === r.city_id);
                return (
                  <tr key={r.city_id}>
                    <td><button className="linkbtn" onClick={() => setProfileCity(r.city_id)} title="Abrir a ficha da cidade"><strong>{c?.name ?? "Cidade"}</strong></button></td>
                    <td className="nowrap">{brl(r.prev_sold_cents)}<div className="muted small-up">vendido</div></td>
                    <td className="nowrap"><strong>{brl(r.charge?.amount_cents ?? r.prev_royalty_cents)}</strong><div className="muted small-up">{royaltyPct(r.royalty_bp)}{r.charge?.support_cents ? ` + ${brl(r.charge.support_cents)} suporte` : ""}</div></td>
                    <td className="nowrap">{r.charge ? dayBr(r.charge.due_date) : "—"}</td>
                    <td><Tag s={royaltyStatus(r)} /></td>
                    <td className="nowrap">{brl(r.open_cents)}{r.open_count > 1 ? <div className="muted small-up">{r.open_count} meses</div> : null}</td>
                    <td className="nowrap">{brl(r.royalty_cents)}<div className="muted small-up">de {brl(r.sold_cents)}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          </section>
          <p className="tip"><strong>Ainda não entra aqui</strong><span>Boleto ou Pix automático dos royalties (a baixa ainda é na mão, na ficha da cidade) e as taxas do Asaas e do Mercado Pago: dependem das chaves.</span></p>
        </>
      ) : null}

      {tab === "entregadores" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Entregadores aprovados</p><strong>{sum(details.partners, (p) => p.approved)}</strong><p>{sum(details.partners, (p) => p.online)} online agora</p></div>
            <div className="card kpi"><p>Aguardando aprovação</p><strong>{sum(details.partners, (p) => p.pending)}</strong><p>Cadastros em análise nas cidades</p></div>
            <div className="card kpi"><p>Bloqueados</p><strong>{sum(details.partners, (p) => p.suspended)}</strong><p>{sum(details.partners, (p) => p.refused)} cadastros recusados</p></div>
            <div className="card kpi"><p>Entregas {span}</p><strong>{sum(details.partners, (p) => p.deliveries)}</strong><p>{brl(sum(details.partners, (p) => p.paid_cents))} em corridas</p></div>
          </div>
          <div className="row">
            <p className="muted">Por cidade. Nota é a média das avaliações dos clientes. Tempo médio é da coleta na loja até a entrega. Nota, entregas, tempo e corridas são do período.</p>
            <button className="btn" onClick={() => download("rede-entregadores.csv",
              ["Cidade", "Aprovados", "Online agora", "Em análise", "Bloqueados", "Recusados", "Nota média", "Entregas", "Tempo médio (min)", "Pago em corridas (R$)"],
              details.partners.map((p) => [p.name, p.approved, p.online, p.pending, p.suspended, p.refused, p.rating ?? "", p.deliveries, p.avg_route_min ?? "", csvMoney(p.paid_cents)]))}>Baixar planilha</button>
          </div>
          <div className="table-wrap">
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
          </div>
        </>
      ) : null}

      {tab === "clientes" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Clientes cadastrados</p><strong>{sum(details.customers, (c) => c.total) + details.customers_without_city}</strong><p>{sum(details.customers, (c) => c.new_30d)} novos {span}</p></div>
            <div className="card kpi"><p>Compraram {span}</p><strong>{sum(details.customers, (c) => c.active_30d)}</strong><p>{pct(sum(details.customers, (c) => c.active_30d), sum(details.customers, (c) => c.total))} da base</p></div>
            <div className="card kpi"><p>Compraram de novo</p><strong>{sum(details.customers, (c) => c.repeat_30d)}</strong><p>{pct(sum(details.customers, (c) => c.repeat_30d), sum(details.customers, (c) => c.active_30d))} de quem comprou</p></div>
            <div className="card kpi"><p>Vieram por indicação</p><strong>{sum(details.customers, (c) => c.referred)}</strong><p>Os demais se cadastraram direto no app</p></div>
          </div>
          <div className="row">
            <p className="muted">Só contagens por cidade, sem nome nem telefone de cliente. Pedidos lançados são os feitos por telefone pela central ou pela loja.</p>
            <button className="btn" onClick={() => download("rede-clientes.csv",
              ["Cidade", "Cadastrados", "Novos", "Compraram", "Compraram de novo", "Por indicação", "Com e-mail", "Aceitam propaganda", "Pedidos pelo app", "Pedidos lançados"],
              details.customers.map((c) => [c.name, c.total, c.new_30d, c.active_30d, c.repeat_30d, c.referred, c.with_email, c.marketing_consent, c.orders_app, c.orders_launched]))}>Baixar planilha</button>
          </div>
          <div className="table-wrap">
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
          </div>
        </>
      ) : null}

      {tab === "marketing" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Campanhas ligadas</p><strong>{sum(details.marketing.cities, (m) => m.campaigns_active)}</strong><p>{sum(details.marketing.cities, (m) => m.sends_push + m.sends_whatsapp + m.sends_email)} envios de campanha {span}</p></div>
            <div className="card kpi"><p>Cupons valendo</p><strong>{sum(details.marketing.cities, (m) => m.coupons_active)}</strong><p>{sum(details.marketing.cities, (m) => m.coupon_orders)} pedidos com cupom</p></div>
            <div className="card kpi"><p>Desconto dado em cupons</p><strong>{brl(sum(details.marketing.cities, (m) => m.discount_cents))}</strong><p>{brl(sum(details.marketing.cities, (m) => m.discount_store_cents))} pagos pelas lojas</p></div>
            <div className="card kpi"><p>Cashback gerado</p><strong>{brl(sum(details.marketing.cities, (m) => m.cashback_cents))}</strong><p>{sum(details.marketing.cities, (m) => m.banners_active)} banners no ar</p></div>
          </div>
          <div className="row">
            <p className="muted">Por cidade. O custo aqui é o desconto e o cashback; o preço de cada envio ainda não é registrado.</p>
            <button className="btn" onClick={() => download("rede-marketing.csv",
              ["Cidade", "Campanhas ligadas", "Notificações", "WhatsApp", "E-mail", "Envios com falha", "Avisos automáticos", "Cupons valendo", "Pedidos com cupom", "Desconto (R$)", "Desconto pago pelas lojas (R$)", "Cashback (R$)", "Banners no ar"],
              details.marketing.cities.map((m) => [m.name, m.campaigns_active, m.sends_push, m.sends_whatsapp, m.sends_email, m.sends_failed, m.notices, m.coupons_active, m.coupon_orders, csvMoney(m.discount_cents), csvMoney(m.discount_store_cents), csvMoney(m.cashback_cents), m.banners_active]))}>Baixar planilha</button>
          </div>
          <div className="table-wrap">
          <table className="table" aria-label="Marketing por cidade">
            <thead><tr><th>Cidade</th><th>Campanhas ligadas</th><th>Notificações</th><th>WhatsApp</th><th className="nowrap">E-mail</th><th>Falhas</th><th>Cupons valendo</th><th>Pedidos com cupom</th><th>Desconto</th><th>Cashback</th><th>Banners</th></tr></thead>
            <tbody>
              {details.marketing.cities.map((m) => (
                <tr key={m.city_id}>
                  <td><button className="linkbtn" onClick={() => openCity(m.city_id)}><strong>{m.name}</strong></button></td>
                  <td>{m.campaigns_active}</td><td>{m.sends_push}</td><td>{m.sends_whatsapp}</td><td>{m.sends_email}</td><td>{m.sends_failed}</td><td>{m.coupons_active}</td><td>{m.coupon_orders}</td>
                  <td>{brl(m.discount_cents)}</td><td>{brl(m.cashback_cents)}</td><td>{m.banners_active}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <h3 className="mt-24">Campanhas</h3>
          {sum(details.marketing.cities, (m) => m.notices) ? <p className="muted">Os envios contam só campanha. Ficam de fora {plural(sum(details.marketing.cities, (m) => m.notices), "aviso automático", "avisos automáticos")} do período, como pedido a caminho e resumo do dia.</p> : null}
          <table className="table" aria-label="Campanhas">
            <thead><tr><th>Cidade</th><th>Campanha</th><th>Canal</th><th>Situação</th><th>Envios</th><th>Última vez</th></tr></thead>
            <tbody>
              {details.marketing.campaigns.length === 0 ? <tr><td colSpan={6} className="muted td-empty">Nenhuma campanha criada.</td></tr> : null}
              {details.marketing.campaigns.map((g) => (
                <tr key={g.id}>
                  <td>{g.city}</td><td><strong>{g.title}</strong></td><td>{CHANNEL[g.channel] ?? g.channel}</td><td>{g.active ? "Ligada" : "Desligada"}</td><td>{g.sends}</td>
                  <td>{g.last_run_at ? new Date(g.last_run_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="tip"><strong>Sem propaganda por SMS</strong><span>O app não manda propaganda por SMS, como combinado. O SMS fica só para o código de entrada.</span></p>
        </>
      ) : null}

      {tab === "qualidade" && details ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Cancelamento {span}</p><strong>{cancelRate(sum(details.quality.cities, (q) => q.cancelled), sum(details.quality.cities, (q) => q.orders))}</strong><p>{sum(details.quality.cities, (q) => q.cancelled)} pedidos cancelados</p></div>
            <div className="card kpi"><p>Avaliações com nota baixa</p><strong>{sum(details.quality.cities, (q) => q.low_reviews)}</strong><p>Nota 1 ou 2, de {sum(details.quality.cities, (q) => q.reviews)} avaliações</p></div>
            <div className="card kpi"><p>Demora para achar entregador</p><strong>{sum(details.quality.cities, (q) => q.late_dispatch)}</strong><p>Pedidos que esperaram mais de 2 minutos</p></div>
            <div className="card kpi"><p>Incidentes</p><strong>{sum(details.quality.cities, (q) => q.refunds + q.unattended)}</strong><p>{sum(details.quality.cities, (q) => q.refunds)} estornos e {sum(details.quality.cities, (q) => q.unattended)} taxas de não atendido</p></div>
          </div>
          <div className="row">
            <p className="muted">Por cidade, {span}.</p>
            <button className="btn" onClick={() => download("rede-qualidade.csv",
              ["Cidade", "Pedidos vendidos", "Cancelados", "Cancelamento", "Avaliações", "Nota baixa", "Comentários ocultos", "Estornos", "Não atendido", "Demora para achar entregador"],
              details.quality.cities.map((q) => [q.name, q.orders, q.cancelled, cancelRate(q.cancelled, q.orders), q.reviews, q.low_reviews, q.hidden_reviews, q.refunds, q.unattended, q.late_dispatch]))}>Baixar planilha</button>
          </div>
          <div className="table-wrap">
          <table className="table" aria-label="Qualidade por cidade">
            <thead><tr><th>Cidade</th><th>Cancelamento</th><th>Avaliações</th><th>Nota baixa</th><th>Comentários ocultos</th><th>Estornos</th><th>Não atendido</th><th>Demora para achar entregador</th></tr></thead>
            <tbody>
              {details.quality.cities.map((q) => (
                <tr key={q.city_id}>
                  <td><button className="linkbtn" onClick={() => openCity(q.city_id)}><strong>{q.name}</strong></button></td>
                  <td>{cancelRate(q.cancelled, q.orders)}{q.cancelled ? <span className="muted"> · {q.cancelled}</span> : null}</td>
                  <td>{q.reviews}</td><td>{q.low_reviews}</td><td>{q.hidden_reviews}</td><td>{q.refunds}</td><td>{q.unattended}</td><td>{q.late_dispatch}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <h3 className="mt-24">Cancelamentos por motivo</h3>
          <table className="table" aria-label="Cancelamentos por motivo">
            <thead><tr><th>Motivo</th><th>Quem cancelou</th><th>Cidade</th><th>Pedidos</th></tr></thead>
            <tbody>
              {details.quality.cancel_reasons.length === 0 ? <tr><td colSpan={4} className="muted td-empty">Nenhum cancelamento no período.</td></tr> : null}
              {details.quality.cancel_reasons.map((r, n) => (
                <tr key={n}><td><strong>{r.reason}</strong></td><td>{CANCELLED_BY[r.status] ?? r.status}</td><td>{r.city}</td><td>{r.n}</td></tr>
              ))}
            </tbody>
          </table>
          <LateByHour hours={details.quality.late_by_hour} />
        </>
      ) : null}

      {tab === "pronto" ? <Readiness /> : null}
      {tab === "config" ? <ConfigScreen cities={data.cities.map((c) => ({ id: c.id, name: c.name }))} /> : null}

      {tab === "suporte" ? (
        <>
          <div className="kpis">
            <div className="card kpi"><p>Aguardando resposta</p><strong>{sum(support, (x) => x.open)}</strong><p>Chamados das lojas ainda sem resposta</p></div>
            <div className="card kpi"><p>Abertos {span}</p><strong>{sum(support, (x) => x.created_30d)}</strong><p>{sum(support, (x) => x.problema)} problemas, {sum(support, (x) => x.duvida)} dúvidas, {sum(support, (x) => x.sugestao)} sugestões</p></div>
            <div className="card kpi"><p>Respondidos</p><strong>{sum(support, (x) => x.answered)}</strong><p>Com resposta, esperando a loja ou o encerramento</p></div>
            <div className="card kpi"><p>Encerrados {span}</p><strong>{sum(support, (x) => x.closed_30d)}</strong><p>Fechados pela central da cidade</p></div>
          </div>
          <div className="row">
            <p className="muted">Por cidade. Tempo de resposta é a média até a primeira resposta, nos chamados abertos no período. Quem responde é a central de cada cidade.</p>
            <button className="btn" onClick={() => download("rede-suporte.csv",
              ["Cidade", "Aguardando resposta", "Respondidos", "Encerrados no período", "Abertos no período", "Dúvidas", "Sugestões", "Problemas", "Tempo médio de resposta (min)"],
              support.map((x) => [x.name, x.open, x.answered, x.closed_30d, x.created_30d, x.duvida, x.sugestao, x.problema, x.avg_reply_min ?? ""]))}>Baixar planilha</button>
          </div>
          <div className="table-wrap">
          <table className="table" aria-label="Suporte por cidade">
            <thead><tr><th>Cidade</th><th>Aguardando resposta</th><th>Mais antigo sem resposta</th><th>Respondidos</th><th>Abertos no período</th><th>Dúvidas</th><th>Sugestões</th><th>Problemas</th><th>Tempo médio de resposta</th></tr></thead>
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
          </div>
        </>
      ) : null}

      {tab === "alertas" ? (
        alerts.length === 0 ? <Empty>Nenhum alerta agora. Aqui aparecem pedido ou cidade sem entregador, pico de cancelamento, loja fechada no horário, cadastro parado e cobrança vencida.</Empty> : (
          <table className="table">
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

/** Em que hora do dia falta entregador: uma barra por hora, com o pior horário escrito em cima. */
function LateByHour({ hours }: { hours: number[] }) {
  const total = hours.reduce((t, n) => t + n, 0), max = Math.max(0, ...hours), worst = hours.indexOf(max);
  return (
    <section className="card stack mt-24">
      <div>
        <h2>Demora para achar entregador, por hora do dia</h2>
        {total ? <p className="muted">Pior horário: <strong>das {worst}h às {worst + 1}h</strong>, com {plural(max, "pedido", "pedidos")} de {total}. Contam os pedidos que esperaram mais de 2 minutos.</p> : null}
      </div>
      {total ? <CompareBars label="Pedidos que esperaram mais de 2 minutos por entregador, por hora do dia" format={(n) => plural(n, "pedido", "pedidos")} axis={String}
          points={hours.map((n, h) => ({ key: String(h), label: `${h}h`, value: n, tip: `Das ${h}h às ${h + 1}h` }))} />
        : <Empty>Nenhum pedido esperou mais de 2 minutos por entregador neste período.</Empty>}
    </section>
  );
}

/** Alertas que juntam mais de uma conta: cobrança de loja vencida, royalties vencidos e cidade com loja aberta sem entregador. */
function extraAlerts(data: Overview | null, charges: Charges[], royalties: Royalty[], details: Details | null): Alert[] {
  if (!data) return [];
  const name = (id: string) => data.cities.find((c) => c.id === id)?.name ?? "Cidade";
  return [
    ...(details?.partners ?? []).flatMap((p): Alert[] => {
      const open = data.stores.filter((s) => s.city_id === p.city_id && s.open_now).length;
      const active = data.cities.find((c) => c.id === p.city_id)?.status === "ativa";
      return active && open && !p.online ? [{ priority: 1, kind: "cidade_sem_entregador", city: p.name, city_id: p.city_id, title: "Nenhum entregador online",
        detail: `${plural(open, "loja aberta", "lojas abertas")} agora · ${plural(p.approved, "entregador aprovado", "entregadores aprovados")}` }] : [];
    }),
    ...royalties.filter((r) => r.overdue_cents > 0).map((r): Alert => ({
      priority: 2, kind: "royalties_vencidos", city: name(r.city_id), city_id: r.city_id, title: "Royalties vencidos",
      detail: `${brl(r.overdue_cents)}${r.next_due_date ? ` · vencidos desde ${dayBr(r.next_due_date)}` : ""}`,
    })),
    ...charges.filter((c) => c.overdue > 0).map((c): Alert => ({
      priority: 2, kind: "cobranca_vencida", city: c.name, city_id: c.city_id, title: "Cobrança de loja vencida",
      detail: `${plural(c.overdue, "cobrança", "cobranças")}, ${brl(c.overdue_cents)}${c.blocked_stores ? ` · ${plural(c.blocked_stores, "loja bloqueada", "lojas bloqueadas")}` : ""}`,
    })),
  ];
}

function pending(s: StoreRow): string[] {
  const list: string[] = [];
  if (!s.has_owner) list.push("sem dono cadastrado");
  if (!s.has_hours) list.push("sem horário");
  if (s.products === 0) list.push("sem produtos");
  return list;
}

const CONFIG_PARTS = [["acessos", "Acessos e segurança"], ["padroes", "Padrões da rede"], ["listas", "Feriados e categorias"]] as const;

/** Ajustes em três partes: a tela tinha nove blocos seguidos e o aviso de "salvo" ficava lá em cima, fora da vista. */
function ConfigScreen({ cities }: { cities: { id: string; name: string }[] }) {
  const [part, setPart] = useState<(typeof CONFIG_PARTS)[number][0]>("acessos");
  return (
    <>
      <div className="seg seg-scroll mt-16" style={{ marginBottom: 16 }} role="group" data-fit aria-label="Partes dos ajustes">
        {CONFIG_PARTS.map(([k, label]) => <button key={k} className={part === k ? "on" : ""} aria-pressed={part === k} onClick={() => setPart(k)}>{label}</button>)}
      </div>
      {part === "acessos" ? <div className="d-grid gap-12"><NetworkSecurity /><NetworkTeam part="pessoas" /></div>
        : part === "padroes" ? <div className="d-grid gap-12"><NetworkSettings part="padroes" cities={cities} /><NetworkTeam part="cupom" /></div>
        : <div className="d-grid gap-12"><NetworkSettings part="feriados" cities={cities} /><PlatformCategories /></div>}
    </>
  );
}

"use client";

// Telas da loja trazidas do inventário: números, cupons, avaliações, repasses, dados/horários e equipe.
import { Empty, Loading, ShowMore } from "@/components/ui";
import { PAYMENT_METHOD_LABEL, PAYOUT_STATUS_LABEL, RECEIVED_BY_LABEL, REFUND_STATUS_LABEL, STATEMENT_CHARGE_LINES, STATEMENT_PAID_LINES, STORE_SCREENS, formatBRL, runningStatementPeriod, payoutEquation, typePhoneBR, type PaymentMethod, type StorePayout, type StoreStatementData, isLowRating, storeScreensText, suggestedReplies, plural, APP_PAYMENT_METHODS, type AppPaymentMethod, type CouponExtraRules, formatPhoneBR, PROMO_TEMPLATES, blankStoreCoupon, couponDefaultValue, couponDiscountCents, couponDraftFromTemplate, promoValueText, storeCouponError, storeCouponRow, storeCouponRulesText, type StoreCouponDraft, reportFileName, clipToCityHours, outsideCityHours, outsideCityText, weekHoursText, type StoreHour, dashTrend, storeHealthLines, type StoreHealth } from "@app/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { CustomerOrigin, LostCustomers, StoreHealthCard } from "@/components/loja/growth";
import { MoneyInput } from "@/components/loja/money-input";
import { uploadMenuPhoto } from "@/components/loja/photo";
import { Drawer } from "@/components/loja/product-editor";
import { useStore } from "@/components/loja/store-context";
import { CouponExtraFields } from "@/components/pedidos/coupon-extra-fields";
import { getSupabase } from "@/lib/supabase";
import { askConfirm, notify } from "@/lib/ask";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ActionList, DashSkeleton, LiveStrip, Trend, type ActionItem } from "@/components/dash-parts";
import type { TrendPoint } from "@/components/cidade/dash-viz";
import { columnOf, useStoreOrders } from "@/components/loja/orders-data";
import { outsideHoursText } from "@/components/loja/store-context";
import "@/components/cidade/dashboard.css";
// O gráfico só baixa a biblioteca de gráficos quando a tela que tem gráfico abre
const TrendChart = dynamic(() => import("@/components/cidade/dash-viz").then((m) => m.TrendChart), { ssr: false, loading: () => <div className="dz-trend" style={{ height: 260 }} /> });
import { PdfButton, PrintHeader, ReportsDetail } from "@/components/reports-detail";
import { todaySP } from "@/components/pedidos/status";
import { Ico, StarIco } from "@/components/viz";

const shiftDay = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const dateBR = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const cleanName = (n: string | null) => (n ?? "Cliente").replace(/\s*\(teste\)\s*/i, "").trim();
// ---------------------------------------------------------------------------
// Dashboard da loja
// ---------------------------------------------------------------------------
type Dash = {
  sold_cents: number; sold_prev_cents: number; orders: number; orders_prev: number; cancelled: number; commission_cents: number;
  top_products: { name: string; qty: number; cents: number }[];
  top_customers: { name: string | null; orders: number; cents: number }[];
  by_day: { day: string; cents: number; orders: number }[];
  rating: number | null; reviews: number;
};

type Metric = "vendido" | "pedidos" | "ticket";
const hhmmSP = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export function StoreNumbersPage() {
  const { store } = useStore();
  const [days, setDays] = useState(30);
  const [metric, setMetric] = useState<Metric>("vendido");
  const [d, setD] = useState<Dash | null>(null);
  const [rep, setRep] = useState<Report | null>(null);
  const [health, setHealth] = useState<StoreHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState("");
  const { orders } = useStoreOrders(store.id);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    Promise.all([db.rpc("store_dashboard", { store: store.id, days }), db.rpc("store_report", { store: store.id, days })]).then(([a, b]) => {
      if (!active) return;
      if (a.error) setError(a.error.message); else { setD(a.data as unknown as Dash); setUpdated(hhmmSP.format(new Date())); }
      if (!b.error) setRep(b.data as unknown as Report);
    });
    return () => { active = false; };
  }, [store.id, days]);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_health", { store: store.id }).then(({ data }) => { if (active && data) setHealth(data as unknown as StoreHealth); });
    return () => { active = false; };
  }, [store.id]);

  if (error) return <p className="error">{error}</p>;
  if (!d) return <div className="dz"><DashSkeleton /></div>;
  const today = todaySP();
  const detailFrom = shiftDay(today, -(Math.min(days, 90) - 1));
  const ticket = d.orders ? Math.round(d.sold_cents / d.orders) : 0;
  const ticketPrev = d.orders_prev ? Math.round(d.sold_prev_cents / d.orders_prev) : 0;
  const prevLabel = days === 7 ? "7 dias antes" : days === 30 ? "30 dias antes" : "12 meses antes";

  // Agora: o que está na mão da loja neste minuto (mesma lista do quadro de pedidos)
  const live = orders ?? [];
  const byCol = (k: string) => live.filter((o) => columnOf(o.status) === k).length;
  const waiting = byCol("novos");
  const open = waiting + byCol("prep") + byCol("pronto") + byCol("rota");
  const todayDone = live.filter((o) => columnOf(o.status) !== null);
  const todaySold = todayDone.reduce((a, o) => a + o.subtotal_cents, 0);
  const paused = store.paused_until && new Date(store.paused_until).getTime() > now;
  const outside = outsideHoursText(store, new Date(now));

  // Precisa de você: só o que pede uma ação da loja
  const actions: ActionItem[] = [];
  if (waiting) actions.push({ id: "novos", tone: "bad", title: waiting === 1 ? "1 pedido esperando a loja aceitar" : `${waiting} pedidos esperando a loja aceitar`, text: "O cliente já pagou. Aceite ou recuse para o pedido andar.", href: "/loja", cta: "Abrir pedidos" });
  if (!store.is_open) actions.push({ id: "fechada", tone: "warn", title: "A loja está fechada no app", text: "Os clientes não conseguem pedir. Abra a loja quando a cozinha estiver pronta.", href: "/loja", cta: "Abrir a loja" });
  else if (paused) actions.push({ id: "pausa", tone: "warn", title: `Pausada até ${hhmmSP.format(new Date(store.paused_until!))}`, text: "Os pedidos voltam a chegar sozinhos no fim da pausa.", href: "/loja", cta: "Ver pedidos" });
  else if (outside) actions.push({ id: "horario", tone: "warn", title: "Fora do horário cadastrado", text: outside, href: "/loja/dados#horario", cta: "Ver horários" });
  if (rep && rep.ratings.low_unanswered > 0) actions.push({ id: "notas", tone: "warn", title: `${rep.ratings.low_unanswered === 1 ? "1 nota baixa sem resposta" : `${rep.ratings.low_unanswered} notas baixas sem resposta`} no período`, text: "Responder rápido mostra ao cliente que a loja se importa.", href: "/loja/avaliacoes", cta: "Responder" });
  if (health) for (const l of storeHealthLines(health).filter((x) => x.tone !== "ok").slice(0, 2)) actions.push({ id: l.key, tone: l.tone === "bad" ? "bad" : "warn", title: `${l.label}: ${l.value}`, text: l.tip });
  const dir = dashTrend(d.sold_cents, d.sold_prev_cents);
  if (dir.dir === "down" && (dir.pct ?? 0) <= -10) actions.push({ id: "vendas", tone: "info", title: `Vendas ${dir.text} no período`, text: `Foram ${formatBRL(d.sold_cents)}, contra ${formatBRL(d.sold_prev_cents)} antes. Um cupom da loja pode ajudar.`, href: "/loja/cupons", cta: "Criar cupom" });

  const tabs: { k: Metric; label: string; value: number; prev: number; fmt: (n: number) => string }[] = [
    { k: "vendido", label: "Vendido", value: d.sold_cents, prev: d.sold_prev_cents, fmt: formatBRL },
    { k: "pedidos", label: "Pedidos entregues", value: d.orders, prev: d.orders_prev, fmt: (n) => n.toLocaleString("pt-BR") },
    { k: "ticket", label: "Ticket médio", value: ticket, prev: ticketPrev, fmt: formatBRL },
  ];
  const tab = tabs.find((t) => t.k === metric)!;
  const points: TrendPoint[] = d.by_day.map((x) => ({
    key: x.day, axis: `${x.day.slice(8, 10)}/${x.day.slice(5, 7)}`, tip: `${dateBR(`${x.day.slice(0, 10)}T12:00:00Z`)} · ${plural(x.orders, "pedido", "pedidos")}`,
    value: metric === "vendido" ? x.cents : metric === "pedidos" ? x.orders : x.orders ? Math.round(x.cents / x.orders) : 0,
  }));
  const best = points.reduce<TrendPoint | null>((a, p) => (p.value != null && (!a || (p.value ?? 0) > (a.value ?? 0)) ? p : a), null);
  // O banco manda até 31 dias de pontos; em 12 meses o gráfico mostra o último mês e os meses ficam no gráfico de barras de baixo
  const chartTitle = days === 365 ? "últimos 31 dias" : "dia a dia";

  return (
    <div className="dz">
      <header className="dz-head">
        <div>
          <h1>Dashboard da loja</h1>
          <p className="dz-sub">{store.name} · pedidos entregues · atualizado às {updated}</p>
        </div>
        <PrintHeader title={`${store.name.replace(/\s*\(teste\)/i, "")} · Dashboard da loja`} subtitle={days === 365 ? "Últimos 12 meses" : `Últimos ${days} dias`} />
        <div className="row-left">
          <PdfButton fileName={reportFileName(["dashboard", store.name, today])} />
          <div className="seg" role="tablist" aria-label="Período">
            {([[7, "7 dias"], [30, "30 dias"], [365, "12 meses"]] as const).map(([n, label]) => (
              <button key={n} role="tab" aria-selected={days === n} className={days === n ? "on" : ""} onClick={() => setDays(n)}>{label}</button>
            ))}
          </div>
        </div>
      </header>

      <LiveStrip label="Agora na loja" note="atualiza sozinho" action={<Link className="btn sm" href="/loja">Abrir pedidos</Link>} cells={[
        { label: "Em andamento", value: orders ? open : "—", tone: waiting ? "bad" : undefined,
          sub: orders ? (open ? [waiting ? `${waiting} para aceitar` : null, byCol("prep") ? `${byCol("prep")} preparando` : null, byCol("pronto") ? `${byCol("pronto")} prontos` : null, byCol("rota") ? `${byCol("rota")} a caminho` : null].filter(Boolean).join(" · ") : "nenhum pedido aberto") : "carregando" },
        { label: "Loja no app", value: !store.is_open || outside ? "Fechada" : paused ? "Pausada" : "Aberta", tone: !store.is_open || paused || outside ? "warn" : undefined,
          sub: paused ? `até ${hhmmSP.format(new Date(store.paused_until!))}` : !store.is_open ? "desligada no painel" : outside ? "fora do horário cadastrado" : "recebendo pedidos" },
        { label: "Pedidos de hoje", value: orders ? todayDone.length : "—", sub: orders ? `${formatBRL(todaySold)} em produtos` : undefined },
        { label: "Nota da loja", value: d.rating != null ? String(d.rating).replace(".", ",") : "—", sub: `desde o início · ${plural(d.reviews, "avaliação", "avaliações")}` },
      ]} />

      <ActionList items={actions} />

      <section className="card dz-main">
        <div className="dz-tabs" role="tablist" aria-label="Indicador do gráfico">
          {tabs.map((t) => (
            <button key={t.k} role="tab" aria-selected={metric === t.k} className={`dz-tab${metric === t.k ? " on" : ""}`} onClick={() => setMetric(t.k)}>
              <span className="dz-tab-label">{t.label}</span>
              <span className="dz-tab-value">{t.fmt(t.value)}</span>
              <span className="dz-tab-sub">{prevLabel}: {t.fmt(t.prev)} <Trend cur={t.value} prev={t.prev} /></span>
            </button>
          ))}
        </div>
        <div className="dz-main-body">
          <div className="dz-main-head">
            <h2>{tab.label} {chartTitle}{best && best.value ? <span className="dz-best"> · melhor: {best.tip.split(" · ")[0]} ({tab.fmt(best.value)})</span> : null}</h2>
          </div>
          <TrendChart points={points} format={tab.fmt} prevLabel="Antes" label={`${tab.label} ${chartTitle}`} />
        </div>
      </section>

      <div className="dz-grid-2">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Mais vendidos</h2><span className="muted">{plural(d.top_products.length, "produto", "produtos")}</span></div>
          {d.top_products.length === 0 ? <Empty>Sem vendas no período.</Empty> : (
            <table className="dz-rank">
              <thead><tr><th /><th>Produto</th><th className="r">Unidades</th><th className="r">Vendido</th></tr></thead>
              <tbody>{d.top_products.map((p, k) => (
                <tr key={p.name}><td><span className="dz-rank-pos">{k + 1}</span></td><td><span className="dz-rank-name">{p.name}</span></td>
                  <td className="r">{p.qty}</td><td className="r"><strong>{formatBRL(p.cents)}</strong></td></tr>
              ))}</tbody>
            </table>
          )}
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Clientes mais fiéis</h2><Link className="muted" href="/loja/cupons">Criar cupom</Link></div>
          {d.top_customers.length === 0 ? <Empty>Sem vendas no período.</Empty> : <LoyalCustomers list={d.top_customers} fit={Math.max(5, d.top_products.length)} />}
        </section>
      </div>
      <div className="dz-grid-2">
        <StoreHealthCard />
        <CustomerOrigin days={days} />
      </div>
      <StoreReport r={rep} />
      <h2 className="h2">Relatórios detalhados{days > 90 ? " (últimos 90 dias)" : ""}</h2>
      <ReportsDetail storeId={store.id} from={detailFrom} to={today} fileBase={`relatorio-${store.name}`} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Relatórios da loja: cancelamentos, tempos, cupons e notas (briefing, seção 7, item 7)
// ---------------------------------------------------------------------------
type Report = {
  cancellations: { status: string; reason: string; n: number }[];
  times: { accept_min: number | null; prep_min: number | null; delivery_min: number | null; total_min: number | null; late: number; orders: number };
  coupons: { code: string; own: boolean; uses: number; discount_cents: number; store_cents: number }[];
  ratings: { by_star: number[]; low_unanswered: number };
};
const CANCEL_WHO: Record<string, string> = {
  cancelado_cliente: "Cliente", cancelado_loja: "Loja", cancelado_sistema: "Sistema", recusado: "Loja recusou",
};
/** Um motivo aparece uma vez só, com o total, mesmo vindo de mais de uma origem. */
function cancelRows(list: { status: string; reason: string; n: number }[]) {
  const by = new Map<string, { reason: string; who: string[]; n: number }>();
  for (const c of list) {
    const row = by.get(c.reason) ?? { reason: c.reason, who: [], n: 0 };
    const who = CANCEL_WHO[c.status] ?? c.status;
    if (!row.who.includes(who)) row.who.push(who);
    row.n += c.n;
    by.set(c.reason, row);
  }
  return [...by.values()].sort((a, b) => b.n - a.n).map((r) => ({ ...r, who: r.who.join(" e ") }));
}
const minutes = (n: number | null) => (n == null ? "—" : `${n} min`);

function StoreReport({ r }: { r: Report | null }) {
  if (!r) return <Loading kind="table" label="Montando os relatórios…" />;
  const cancelTotal = r.cancellations.reduce((a, c) => a + c.n, 0);
  const starsTotal = r.ratings.by_star.reduce((a, n) => a + n, 0);
  const starMax = Math.max(1, ...r.ratings.by_star);
  return (
    <>
      <h2 className="h2">Relatórios</h2>
      <div className="kpis">
        <div className="card kpi plain"><p>Tempo para aceitar</p><strong>{minutes(r.times.accept_min)}</strong><p><span className="muted">média dos pedidos entregues</span></p></div>
        <div className="card kpi plain"><p>Tempo de preparo</p><strong>{minutes(r.times.prep_min)}</strong><p><span className="muted">do aceite até ficar pronto</span></p></div>
        <div className="card kpi plain"><p>Tempo de entrega</p><strong>{minutes(r.times.delivery_min)}</strong><p><span className="muted">da coleta até o cliente</span></p></div>
        <div className="card kpi plain"><p>Do pedido à entrega</p><strong>{minutes(r.times.total_min)}</strong>
          <p><span className={r.times.late > 0 ? "warn-text" : "muted"}>{r.times.late} de {r.times.orders} passaram de preparo + 30 min</span></p></div>
      </div>
      <div className="two-col">
        <section className="card">
          <h2>Cancelamentos e motivos</h2>
          {cancelTotal === 0 ? <p>Nenhum cancelamento no período.</p> : (
            <table className="table compact">
              <thead><tr><th>Quem</th><th>Motivo</th><th className="num">Pedidos</th></tr></thead>
              <tbody>{cancelRows(r.cancellations).map((c) => (
                <tr key={c.reason}><td>{c.who}</td><td>{c.reason}</td><td className="num"><strong>{c.n}</strong></td></tr>
              ))}</tbody>
            </table>
          )}
        </section>
        <section className="card">
          <h2>Notas dos clientes</h2>
          {starsTotal === 0 ? <p>Sem avaliações no período.</p> : (
            <ol className="stars-list">
              {[5, 4, 3, 2, 1].map((n) => (
                <li key={n}><span className="stars-n">{n} <StarIco size={12} /></span>
                  <span className="meter"><span className={n <= 2 ? "low" : ""} style={{ width: `${(r.ratings.by_star[n - 1] / starMax) * 100}%` }} /></span>
                  <strong>{r.ratings.by_star[n - 1]}</strong></li>
              ))}
            </ol>
          )}
          {r.ratings.low_unanswered > 0 ? <p className="warn-text">{r.ratings.low_unanswered === 1 ? "1 nota baixa sem resposta" : `${r.ratings.low_unanswered} notas baixas sem resposta`}. Responda em Avaliações.</p> : null}
        </section>
      </div>
      <section className="card">
        <h2>Cupons usados</h2>
        {r.coupons.length === 0 ? <p>Nenhum cupom usado em pedidos entregues no período.</p> : (
          <table className="table compact">
            <thead><tr><th>Cupom</th><th>De quem</th><th className="num">Usos</th><th className="num">Desconto dado</th><th className="num">Saiu da loja</th></tr></thead>
            <tbody>{r.coupons.map((c) => (
              <tr key={c.code}><td><strong>{c.code}</strong></td><td>{c.own ? "Da loja" : "Da cidade"}</td><td className="num">{c.uses}</td>
                <td className="num">{formatBRL(c.discount_cents)}</td><td className="num">{formatBRL(c.store_cents)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Cupons da loja (o desconto sai da parte da loja)
// ---------------------------------------------------------------------------
type Coupon = StoreCouponDraft & { id: string };
const TEMPLATE_VALIDITY = { hoje: "Só hoje", fim_de_semana: "Até domingo", "7_dias": "Por 7 dias", "30_dias": "Por 30 dias", sem_prazo: "Sem prazo" } as const;
const EXAMPLE_SUBTOTAL = 6000;
const EXAMPLE_FEE = 600;

export function StoreCouponsPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Coupon[] | null>(null);
  const [editing, setEditing] = useState<StoreCouponDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    getSupabase().from("coupons").select("id, code, title, type, value, rules, valid_to, usage_limit, active")
      .eq("store_id", store.id).is("profile_id", null).order("created_at", { ascending: false })
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as unknown as Coupon[]); } });
    return () => { active = false; };
  }, [store.id, version]);

  const toggle = async (c: Coupon) => {
    const { error: err } = await getSupabase().from("coupons").update({ active: !c.active }).eq("id", c.id);
    if (err) setError(err.message);
    setVersion((v) => v + 1);
  };

  return (
    <>
      <div className="row">
        <div><p className="muted">O desconto destes cupons sai da parte da loja</p><h1 className="h1">Cupons da loja</h1></div>
        <button className="btn primary" onClick={() => setEditing(blankStoreCoupon())}>Novo cupom</button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <Loading kind="table" /> : (
        <table className="table">
          <thead><tr><th>Código</th><th>Desconto</th><th>Regras</th><th>Validade</th><th>Situação</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={6} className="muted td-empty">Nenhum cupom ainda. Use um modelo pronto abaixo ou clique em Novo cupom.</td></tr> : null}
            {rows.map((c) => {
              const expired = c.valid_to != null && new Date(c.valid_to).getTime() <= now;
              return (
                <tr key={c.id}>
                  <td><strong>{c.code}</strong>{c.title ? <div className="muted">{c.title}</div> : null}</td>
                  <td>{promoValueText(c, formatBRL)}</td>
                  <td className="muted">{storeCouponRulesText(c, formatBRL).join(" · ") || "sem regras"}</td>
                  <td>{c.valid_to ? `${expired ? "venceu" : "até"} ${dateBR(c.valid_to)}` : "sem prazo"}</td>
                  <td><span className={`sla ${c.active && !expired ? "ok" : "late"}`}>{expired ? "vencido" : c.active ? "ativo" : "desligado"}</span></td>
                  <td className="num">
                    <button className="btn sm" onClick={() => setEditing({ ...c, rules: { ...c.rules } })}>{expired ? "Editar e renovar" : "Editar"}</button>{" "}
                    {expired ? null : <button className="btn sm" onClick={() => toggle(c)}>{c.active ? "Desligar" : "Ligar"}</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <section className="stack promo-tpl-section" aria-labelledby="promo-tpl-title">
        <div><h2 className="h2" id="promo-tpl-title">Modelos prontos</h2><p className="muted">Os mesmos do app da loja no celular. Clique, confira e mude o que quiser antes de salvar.</p></div>
        <div className="promo-tpls">
          {PROMO_TEMPLATES.map((t) => (
            <button key={t.key} type="button" className="card promo-tpl" onClick={() => setEditing(couponDraftFromTemplate(t, store.name))}>
              <strong>{t.title}</strong>
              <span className="muted">{t.description}</span>
              <span className="promo-tpl-foot"><span className="promo-tpl-value">{promoValueText(t, formatBRL)}</span><span className="muted">{TEMPLATE_VALIDITY[t.validity]}</span></span>
            </button>
          ))}
        </div>
      </section>
      <LostCustomers onCreated={() => setVersion((v) => v + 1)} />
      {editing ? <Drawer onClose={() => setEditing(null)}><CouponForm item={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); setVersion((v) => v + 1); }} /></Drawer> : null}
    </>
  );
}

function CouponForm({ item, onDone, onClose }: { item: StoreCouponDraft; onDone: () => void; onClose: () => void }) {
  const { store } = useStore();
  const [c, setC] = useState(item);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rules = c.rules;
  const setRule = (k: string, v: unknown) => setC((x) => {
    const next = { ...x.rules };
    if (v == null || v === false || v === "") delete next[k]; else next[k] = v;
    return { ...x, rules: next };
  });

  const save = async () => {
    const problem = storeCouponError(c);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const row = storeCouponRow(c);
    const db = getSupabase();
    const { error: err } = c.id ? await db.from("coupons").update(row as never).eq("id", c.id) : await db.from("coupons").insert({ ...row, city_id: store.city_id, store_id: store.id } as never);
    setBusy(false);
    if (err) return setError(err.code === "23505" ? "Já existe um cupom com esse código na cidade. Escolha outro." : err.message);
    onDone();
  };

  const min = Number(rules.min_order_cents ?? 0);
  const perCustomer = Number(rules.per_customer_limit ?? 0);
  const example = couponDiscountCents({ type: c.type, value: c.value, maxDiscountCents: (rules.max_discount_cents as number | undefined) ?? null }, EXAMPLE_SUBTOTAL, EXAMPLE_FEE);

  return (
    <>
      <div className="row"><h2 className="h1">{c.id ? "Editar cupom" : "Novo cupom"}</h2><button className="btn sm" onClick={onClose}>Fechar</button></div>
      <label className="field">Código<input value={c.code} placeholder="Ex.: BEMVINDO10" maxLength={20} onChange={(e) => setC({ ...c, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} /></label>
      <label className="field">Nome para o cliente (opcional)<input value={c.title ?? ""} placeholder="Ex.: 10% no primeiro pedido" onChange={(e) => setC({ ...c, title: e.target.value })} /></label>
      <div className="fields-2">
        <label className="field">Tipo
          <select value={c.type} onChange={(e) => { const type = e.target.value as Coupon["type"]; setC({ ...c, type, value: couponDefaultValue(type) }); }}>
            <option value="percentual">Porcentagem</option><option value="valor">Valor em R$</option><option value="frete_gratis">Frete grátis</option>
          </select>
        </label>
        {c.type === "percentual" ? (
          <label className="field">Desconto (%)<input inputMode="decimal" value={String(c.value / 100)} onChange={(e) => setC({ ...c, value: Math.round(Number(e.target.value.replace(",", ".")) * 100) || 0 })} /></label>
        ) : c.type === "valor" ? (
          <div className="field">Desconto (R$)<MoneyInput value={c.value || null} onChange={(v) => setC({ ...c, value: v ?? 0 })} label="Desconto em reais" /></div>
        ) : <p className="muted">O cliente não paga a entrega. A loja paga o valor da entrega do bairro.</p>}
      </div>
      <div className="fields-2">
        <div className="field">Pedido mínimo (R$)<MoneyInput value={min || null} onChange={(v) => setRule("min_order_cents", v)} label="Pedido mínimo" /></div>
        {c.type === "percentual" ? <div className="field">Desconto máximo (R$)<MoneyInput value={(rules.max_discount_cents as number) ?? null} onChange={(v) => setRule("max_discount_cents", v)} label="Desconto máximo" /></div> : <div />}
      </div>
      <div className="fields-3">
        <label className="field">Usos no total<input inputMode="numeric" value={c.usage_limit ?? ""} placeholder="sem limite" onChange={(e) => setC({ ...c, usage_limit: Number(e.target.value) || null })} /></label>
        <label className="field">Usos por cliente<input inputMode="numeric" value={perCustomer || ""} placeholder="1 vez" onChange={(e) => setRule("per_customer_limit", Number(e.target.value) || null)} /></label>
        <label className="field">Vale até<input type="date" value={c.valid_to ? new Date(new Date(c.valid_to).getTime() - 3 * 3_600_000).toISOString().slice(0, 10) : ""} onChange={(e) => setC({ ...c, valid_to: e.target.value ? `${e.target.value}T23:59:59-03:00` : null })} /></label>
      </div>
      <CouponExtraFields value={rules as CouponExtraRules} onChange={(next) => setC((x) => ({ ...x, rules: { ...x.rules, ...next } }))} />
      <label className="check"><input type="checkbox" checked={Boolean(rules.first_order_only)} onChange={(e) => setRule("first_order_only", e.target.checked)} />Só no primeiro pedido do cliente</label>
      <label className="check"><input type="checkbox" checked={Boolean(rules.show_in_app)} onChange={(e) => setRule("show_in_app", e.target.checked)} />Mostrar em “Meus cupons” no app</label>
      <label className="check"><input type="checkbox" checked={c.active} onChange={(e) => setC({ ...c, active: e.target.checked })} />Cupom ativo</label>
      <div className="tip promo-example">
        <span>Exemplo: pedido de {formatBRL(EXAMPLE_SUBTOTAL)} com entrega de {formatBRL(EXAMPLE_FEE)}</span>
        <strong>{min && EXAMPLE_SUBTOTAL < min ? "Não vale (abaixo do mínimo)" : `Cliente ganha ${formatBRL(example)}, que sai da parte da loja`}</strong>
        <span className="muted">{perCustomer > 1 ? `Cada cliente usa até ${perCustomer} vezes.` : "Cada cliente usa uma vez."}</span>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : c.id ? "Salvar cupom" : "Publicar cupom"}</button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Avaliações com resposta da loja
// ---------------------------------------------------------------------------
type Review = { id: string; store_rating: number | null; comment: string | null; store_reply: string | null; hidden: boolean; created_at: string; orders: { number: number } | null };
/** Estrelas da nota em desenho (não em letra), cheias até a nota e vazias depois. */
export const Stars = ({ n }: { n: number | null }) => (
  <span className="stars" role="img" aria-label={`${n ?? 0} de 5`}>
    {Array.from({ length: 5 }, (_, i) => <StarIco key={i} full={i < (n ?? 0)} />)}
  </span>
);

// Avaliações aparecem 20 por vez, com "Mostrar mais"
const REVIEWS_PAGE = 20;

const REVIEW_PERIODS = [[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [0, "Todas"]] as const;

export function StoreReviewsPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Review[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<"todas" | "baixas" | "sem_resposta">("todas");
  const [period, setPeriod] = useState<number>(30);
  const periodTouched = useRef(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [limit, setLimit] = useState(REVIEWS_PAGE);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [loadedAt, setLoadedAt] = useState(0);
  // Sugestão de resposta com IA: só aparece quando a cidade ligou. Nunca envia sozinha.
  const [aiOn, setAiOn] = useState(false);
  const [ai, setAi] = useState<Record<string, { busy?: boolean; error?: string }>>({});

  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_ai_enabled", { p_store: store.id }).then(({ data }) => { if (active) setAiOn(data === true); });
    return () => { active = false; };
  }, [store.id]);

  const suggest = async (r: Review) => {
    setAi((a) => ({ ...a, [r.id]: { busy: true } }));
    const { data, error: err } = await getSupabase().functions.invoke("resposta-avaliacao", { body: { review_id: r.id } });
    if (err) {
      const body = await (err as { context?: Response }).context?.json?.().catch(() => null);
      return setAi((a) => ({ ...a, [r.id]: { error: body?.error ?? "Não deu para preparar a sugestão agora." } }));
    }
    setAi((a) => ({ ...a, [r.id]: {} }));
    setDraft((d) => ({ ...d, [r.id]: (data as { reply: string }).reply }));
  };

  useEffect(() => {
    let active = true;
    getSupabase().from("reviews").select("id, store_rating, comment, store_reply, hidden, created_at, orders(number)")
      .eq("store_id", store.id).not("store_rating", "is", null).order("created_at", { ascending: false }).limit(100)
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) setError(err.message);
        const list = (data ?? []) as unknown as Review[];
        const at = Date.now();
        setRows(list);
        setLoadedAt(at);
        // O número vermelho do menu conta todas as notas baixas sem resposta. Se alguma for mais
        // antiga que o período escolhido, abre em "Todas" para o dono achar o que o menu está contando.
        if (!periodTouched.current && list.some((r) => isLowRating(r.store_rating) && !r.store_reply && at - Date.parse(r.created_at) > 30 * 86_400_000)) {
          setPeriod(0);
        }
      });
    return () => { active = false; };
  }, [store.id, version]);

  const reply = async (r: Review) => {
    const text = (draft[r.id] ?? "").trim();
    if (!text) return;
    setSending(true);
    const { error: err } = await getSupabase().from("reviews").update({ store_reply: text }).eq("id", r.id);
    setSending(false);
    if (err) return setError(err.message);
    setDraft((d) => ({ ...d, [r.id]: "" }));
    setOpenId(null);
    notify("Resposta enviada. O cliente vê no app.");
    setVersion((v) => v + 1);
  };

  const pick = (k: typeof filter) => { setFilter(k); setLimit(REVIEWS_PAGE); };
  // Período: conta a partir de quando a lista chegou (as 100 mais novas)
  const since = period && loadedAt ? loadedAt - period * 86_400_000 : 0;
  const inPeriod = (rows ?? []).filter((r) => r.store_rating != null && (!since || new Date(r.created_at).getTime() >= since));
  const avg = inPeriod.length ? inPeriod.reduce((a, r) => a + (r.store_rating ?? 0), 0) / inPeriod.length : null;
  const loved = inPeriod.filter((r) => (r.store_rating ?? 0) >= 4).length;
  const low = inPeriod.filter((r) => isLowRating(r.store_rating));
  const lowOpen = low.filter((r) => !r.store_reply);
  const open = inPeriod.filter((r) => !r.store_reply);
  const shown = inPeriod.filter((r) => filter === "todas" || (filter === "baixas" ? isLowRating(r.store_rating) : !r.store_reply));
  return (
    <>
      <div className="row">
        <div><p className="muted">O que os clientes falaram dos pedidos</p><h1 className="h1">Avaliações</h1></div>
        <div className="seg" role="tablist" aria-label="Período">
          {REVIEW_PERIODS.map(([n, label]) => (
            <button key={n} role="tab" aria-selected={period === n} className={period === n ? "on" : ""} onClick={() => { periodTouched.current = true; setPeriod(n); setLimit(REVIEWS_PAGE); }}>{label}</button>
          ))}
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <Loading kind="table" /> : (
        <>
          <section className="card rv-sum" aria-label="Resumo das avaliações">
            <div><span>Nota média</span><strong>{avg != null ? avg.toFixed(1).replace(".", ",") : "—"}</strong><small>{plural(inPeriod.length, "avaliação", "avaliações")}</small></div>
            <div><span>Gostaram (4 e 5)</span><strong>{inPeriod.length ? `${Math.round((loved / inPeriod.length) * 100)}%` : "—"}</strong><small>{inPeriod.length ? `${loved} de ${plural(inPeriod.length, "avaliação", "avaliações")}` : "nenhuma avaliação"}</small></div>
            <div className={lowOpen.length ? "warn" : ""}><span>Notas baixas</span><strong>{low.length}</strong><small>{lowOpen.length ? `${lowOpen.length} sem resposta` : "todas respondidas"}</small></div>
            <div><span>Sem resposta</span><strong>{open.length}</strong><small>{open.length ? "responder ajuda a voltar" : "tudo respondido"}</small></div>
          </section>
          {lowOpen.length > 0 && filter !== "baixas" ? (
            <div className="tip row" role="status">
              <span><strong>{lowOpen.length === 1 ? "1 nota baixa sem resposta." : `${lowOpen.length} notas baixas sem resposta.`}</strong> Responder rápido mostra ao cliente que a loja se importa.</span>
              <button className="btn sm" onClick={() => pick("baixas")}>Ver notas baixas</button>
            </div>
          ) : null}
          <section className="card">
            <div className="tabs" role="group" aria-label="Filtrar avaliações">
              {([["todas", "Todas", inPeriod.length], ["baixas", "Nota baixa (1 e 2)", low.length], ["sem_resposta", "Sem resposta", open.length]] as const).map(([k, label, n]) => (
                <button key={k} className={filter === k ? "on" : ""} aria-pressed={filter === k} onClick={() => pick(k)}>{label} <span className="count">{n}</span></button>
              ))}
            </div>
            {rows.length === 0 ? <Empty>Ainda não há avaliações. Elas aparecem aqui depois que o cliente recebe o pedido.</Empty> : null}
            {rows.length > 0 && shown.length === 0 ? <p className="muted empty-note">{inPeriod.length === 0 ? "Nenhuma avaliação neste período." : "Nenhuma avaliação neste filtro."}</p> : null}
            {shown.slice(0, limit).map((r) => {
              const isOpen = openId === r.id;
              const lowNoReply = isLowRating(r.store_rating) && !r.store_reply;
              return (
                <article key={r.id} className={`review rv${lowNoReply ? " low" : ""}`}>
                  <div className="rv-head">
                    <Stars n={r.store_rating} />
                    <strong>Pedido #{r.orders?.number ?? "—"}</strong>
                    <span className="muted">{dateBR(r.created_at)}</span>
                    {lowNoReply ? <span className="tag" data-tone="bad">nota baixa</span> : null}
                    {r.hidden ? <span className="tag" data-tone="warn">escondida pela cidade</span> : null}
                    {!r.store_reply && !isOpen ? <button className="btn sm rv-open" onClick={() => setOpenId(r.id)}>Responder</button> : null}
                  </div>
                  {r.comment ? <p className="rv-text">{r.comment}</p> : <p className="rv-text muted">Sem comentário.</p>}
                  {r.store_reply ? <div className="reply"><strong>Resposta da loja:</strong> {r.store_reply}</div> : null}
                  {!r.store_reply && isOpen ? (
                    <div className="rv-box">
                      <span className="rv-label">Respostas prontas: toque numa e ajuste se quiser</span>
                      <div className="quick" aria-label="Respostas prontas">
                        {suggestedReplies(r.store_rating).map((t) => (
                          <button key={t} type="button" className={`chip${draft[r.id] === t ? " on" : ""}`} title={t} onClick={() => setDraft((d) => ({ ...d, [r.id]: t }))}>
                            {t.length > 48 ? `${t.slice(0, 46)}…` : t}
                          </button>
                        ))}
                        {aiOn ? (
                          <button type="button" className="chip" disabled={ai[r.id]?.busy} onClick={() => void suggest(r)}>
                            {ai[r.id]?.busy ? "Escrevendo…" : "Sugerir resposta com IA"}
                          </button>
                        ) : null}
                      </div>
                      {ai[r.id]?.error ? <div className="muted small-up" role="alert">{ai[r.id]?.error}</div> : null}
                      <textarea className="input" rows={3} autoFocus aria-label={`Resposta ao pedido ${r.orders?.number ?? ""}`} placeholder="Escreva para o cliente…"
                        value={draft[r.id] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [r.id]: e.target.value }))} />
                      <div className="row-left rv-actions">
                        <button className="btn sm" onClick={() => setOpenId(null)}>Cancelar</button>
                        <button className="btn sm primary" disabled={sending || !(draft[r.id] ?? "").trim()} onClick={() => void reply(r)}>{sending ? "Enviando…" : "Enviar resposta"}</button>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
            <ShowMore shown={Math.min(limit, shown.length)} total={shown.length} onMore={() => setLimit((n) => n + REVIEWS_PAGE)} />
          </section>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Repasses da loja
// ---------------------------------------------------------------------------

export function StorePayoutsPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<StorePayout[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().from("payouts").select("id, week, period_end, amount_cents, status, due_date, details").eq("owner_type", "loja").eq("owner_id", store.id)
      .order("week", { ascending: false }).limit(52)
      .then(({ data, error: err }) => { if (active) { if (err) setError(err.message); setRows((data ?? []) as StorePayout[]); } });
    return () => { active = false; };
  }, [store.id]);

  const [statement, setStatement] = useState<{ from: string; to: string; payout?: StorePayout } | null>(null);
  const open = (rows ?? []).filter((r) => r.status === "aguardando_conferencia").reduce((a, r) => a + r.amount_cents, 0);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const runningFrom = runningStatementPeriod(rows ?? []).from;
  // Prévia do período em andamento: soma da parte da loja nos pedidos entregues até agora
  const [running, setRunning] = useState<{ from: string; orders: number; share: number } | null>(null);
  useEffect(() => {
    if (!rows) return;
    let active = true;
    const to = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    getSupabase().rpc("store_statement", { store: store.id, p_from: runningFrom, p_to: to }).then(({ data }) => {
      const d = data as unknown as StoreStatementData | null;
      if (active && d) setRunning({ from: runningFrom, orders: d.orders.length, share: d.orders.reduce((a, o) => a + o.store_cents, 0) });
    });
    return () => { active = false; };
  }, [rows, runningFrom, store.id]);
  return (
    <>
      <div><p className="muted">O repasse fecha no prazo escolhido em Horários e loja: toda semana, a cada quinze dias ou uma vez por mês</p><h1 className="h1">Repasses</h1></div>
      {error ? <p className="error">{error}</p> : null}
      {!rows ? <Loading kind="table" /> : (
        <>
          <div className="kpis">
            <div className="card kpi"><p>{open >= 0 ? "A receber" : "A pagar"}</p><strong>{formatBRL(Math.abs(open))}</strong><p>fechamentos ainda não conferidos</p></div>
            <div className="card kpi"><p>Fechamentos</p><strong>{rows.length}</strong><p><span className="muted">no último ano</span></p></div>
            <div className="card kpi">
              <p>Período em andamento</p>
              <strong>{running && running.from === runningFrom ? formatBRL(running.share) : "—"}</strong>
              <p className="row-left kpi-foot">
                <span className="muted">{dateBR(`${runningFrom}T12:00:00Z`)} até hoje{running && running.from === runningFrom ? ` · ${plural(running.orders, "pedido", "pedidos")}` : ""}</span>
                <button className="btn sm" onClick={() => setStatement({ from: runningFrom, to: today })}>Ver extrato</button>
              </p>
            </div>
          </div>
          {rows.filter((r) => r.amount_cents < 0 && r.status !== "recebido" && r.due_date).map((r) => {
            const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
            const late = r.due_date! < today;
            return (
              <p key={r.id} className={late ? "error" : "tip"} role="alert">
                <strong>{late ? "Cobrança vencida" : r.due_date === today ? "Cobrança vence hoje" : "Cobrança em aberto"}: {formatBRL(-r.amount_cents)}</strong>{" "}
                <span>{late ? "A loja fica bloqueada até a central confirmar o pagamento." : `Vence em ${r.due_date!.split("-").reverse().join("/")}. Sem pagamento, a loja é bloqueada no dia seguinte ao vencimento.`} Pague por Pix para a central da cidade. Não há multa nem juros.</span>
              </p>
            );
          })}
          <table className="table">
            <thead><tr><th>Período</th><th>Saldo</th><th>Situação</th><th /></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={4} className="muted td-empty">Nenhum fechamento ainda. O primeiro aparece quando o período escolhido terminar.</td></tr> : null}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{dateBR(`${r.week}T12:00:00Z`)} a {dateBR(`${r.period_end}T12:00:00Z`)}</td>
                  <td><strong>{formatBRL(Math.abs(r.amount_cents))}</strong> <span className="muted">{r.amount_cents >= 0 ? "a receber" : "a pagar para a cidade"}</span></td>
                  <td><span className={`sla ${r.status === "aguardando_conferencia" ? "warn" : "ok"}`}>{PAYOUT_STATUS_LABEL[r.status] ?? r.status}</span></td>
                  <td className="num"><button className="btn sm" onClick={() => setStatement({ from: r.week, to: r.period_end, payout: r })}>Ver extrato</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Saldo positivo: a cidade paga à loja. Saldo negativo: a loja recebeu direto (dinheiro, maquininha, Pix dela) e deve a comissão e a entrega.</p>
        </>
      )}
      {statement ? <Drawer wide onClose={() => setStatement(null)}><Statement {...statement} onClose={() => setStatement(null)} /></Drawer> : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Extrato: os pedidos do período com a parte da loja, devoluções e descontos
// ---------------------------------------------------------------------------


function Statement({ from, to, payout, onClose }: { from: string; to: string; payout?: StorePayout; onClose: () => void }) {
  const { store } = useStore();
  const [d, setD] = useState<StoreStatementData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_statement", { store: store.id, p_from: from, p_to: to }).then(({ data, error: err }) => {
      if (!active) return;
      if (err) setError(err.message); else setD(data as unknown as StoreStatementData);
    });
    return () => { active = false; };
  }, [store.id, from, to]);

  const sum = (k: "subtotal_cents" | "commission_cents" | "store_cents" | "total_cents") => (d?.orders ?? []).reduce((a, o) => a + o[k], 0);
  const details = payout?.details ?? null;
  const equation = payout && details && d ? payoutEquation(payout.amount_cents, details, sum("store_cents")) : null;
  return (
    <>
      <div className="row">
        <div><p className="muted">{dateBR(`${from}T12:00:00Z`)} a {dateBR(`${to}T12:00:00Z`)}{payout ? "" : " · ainda não fechado"}</p><h2 className="h1">Extrato</h2></div>
        <div className="row-left no-print"><button className="btn sm" onClick={() => window.print()}>Imprimir</button><button className="btn sm" onClick={onClose}>Fechar</button></div>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {payout && details ? (
        <section className="card stack">
          <h2>Resumo do fechamento</h2>
          <div className="totals">
            <div><span>Pedidos entregues</span><strong>{details.orders ?? 0}</strong></div>
            <div className="totals-head">Onde o cliente pagou</div>
            {STATEMENT_PAID_LINES.filter(([k]) => (details[k] ?? 0) !== 0).map(([k, label]) => (
              <div key={k}><span>{label}</span><span>{formatBRL(details[k] ?? 0)}</span></div>
            ))}
            {equation ? (
              <>
                <div className="totals-head">A conta do repasse</div>
                {equation.map((l) => (
                  <div key={l.label}><span>{l.label}</span><span>{l.cents < 0 ? `− ${formatBRL(-l.cents)}` : formatBRL(l.cents)}</span></div>
                ))}
                <p className="muted small-up">
                  Parte da loja = produtos − comissão do app{(details.commission_cents ?? 0) > 0 ? ` (${formatBRL(details.commission_cents ?? 0)})` : ""}
                  {(details.free_delivery_cents ?? 0) > 0 ? ` − frete grátis pago pela loja (${formatBRL(details.free_delivery_cents ?? 0)})` : ""}. Pedido a pedido na tabela abaixo.
                </p>
              </>
            ) : (
              <>
                <div className="totals-head">Sai da parte da loja</div>
                {STATEMENT_CHARGE_LINES.filter(([k]) => (details[k] ?? 0) !== 0).map(([k, label]) => (
                  <div key={k}><span>{label}</span><span>− {formatBRL(details[k] ?? 0)}</span></div>
                ))}
                <p className="muted small-up">O saldo é a parte da loja nos pedidos menos o que ela já recebeu direto do cliente.</p>
              </>
            )}
            <div className="total"><span>{payout.amount_cents >= 0 ? "A loja recebe" : "A loja paga à cidade"}</span><span>{formatBRL(Math.abs(payout.amount_cents))}</span></div>
          </div>
        </section>
      ) : !payout ? <p className="tip"><strong>Prévia</strong><span>O valor final sai no fechamento. Aqui estão os pedidos entregues até agora neste período.</span></p> : null}
      {!d ? (error ? null : <Loading kind="table" label="Carregando os pedidos…" />) : (
        <>
          <section className="card">
            <h2>Pedidos entregues ({d.orders.length})</h2>
            {d.orders.length === 0 ? <p>Nenhum pedido entregue no período.</p> : (
              <table className="table compact">
                <thead><tr><th>Dia</th><th>Pedido</th><th>Pagamento · quem recebeu</th><th className="num">Produtos</th><th className="num">Comissão</th><th className="num">Parte da loja</th></tr></thead>
                <tbody>
                  {d.orders.map((o) => (
                    <tr key={o.id}>
                      <td>{dateBR(`${o.day}T12:00:00Z`).slice(0, 5)}</td>
                      <td>#{o.number}{o.source !== "app" ? <span className="muted"> · lançado</span> : null}</td>
                      <td>{PAYMENT_METHOD_LABEL[o.payment_method as PaymentMethod] ?? o.payment_method}<div className="muted small-up">{RECEIVED_BY_LABEL[o.received_by]}</div></td>
                      <td className="num">{formatBRL(o.subtotal_cents)}</td>
                      <td className="num">− {formatBRL(o.commission_cents)}</td>
                      <td className="num"><strong>{formatBRL(o.store_cents)}</strong>
                        {o.own_delivery && o.delivery_fee_cents > 0 ? <div className="muted small-up">com a entrega de {formatBRL(o.delivery_fee_cents)} (motoboy da loja)</div> : null}
                        {o.discount_store_cents + o.free_delivery_store_cents > 0 ? <div className="muted small-up">desconto da loja {formatBRL(o.discount_store_cents + o.free_delivery_store_cents)}</div> : null}</td>
                    </tr>
                  ))}
                  <tr className="sum-row"><td colSpan={3}><strong>Total</strong></td><td className="num"><strong>{formatBRL(sum("subtotal_cents"))}</strong></td>
                    <td className="num"><strong>− {formatBRL(sum("commission_cents"))}</strong></td><td className="num"><strong>{formatBRL(sum("store_cents"))}</strong></td></tr>
                </tbody>
              </table>
            )}
            <p className="muted small-up">Parte da loja = produtos − comissão − desconto pago pela loja. A taxa de entrega fica com o app, menos nos pedidos com motoboy da loja, em que ela é da loja.</p>
          </section>
          {d.refunds.length + d.issues.length + d.unattended.length > 0 ? (
            <section className="card">
              <h2>Devoluções e descontos</h2>
              <table className="table compact">
                <thead><tr><th>Pedido</th><th>O quê</th><th>Situação</th><th className="num">Valor</th></tr></thead>
                <tbody>
                  {d.issues.map((i) => (
                    <tr key={i.id}><td>#{i.number}</td><td>Item que faltou · {i.resolution === "estorno" ? "valor devolvido" : "mandado de novo"}</td>
                      <td>{dateBR(i.created_at)}</td><td className="num">− {formatBRL(i.store_charge_cents)}</td></tr>
                  ))}
                  {d.unattended.map((u) => (
                    <tr key={`u${u.number}`}><td>#{u.number}</td><td>Taxa de não atendido</td><td /><td className="num">− {formatBRL(u.fee_cents)}</td></tr>
                  ))}
                  {d.refunds.map((r) => (
                    <tr key={r.id}><td>#{r.number}</td><td>Devolução ao cliente · {r.reason}</td><td>{REFUND_STATUS_LABEL[r.status] ?? r.status}</td>
                      <td className="num muted">{formatBRL(r.amount_cents)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small-up">Os valores com “−” saem do repasse da loja. A devolução ao cliente aparece para conferência: o que a loja paga dela já está no item que faltou.</p>
            </section>
          ) : null}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Dados e horários da loja
// ---------------------------------------------------------------------------
type StoreData = { name: string; logo_url: string | null; cover_url: string | null; address: string | null; min_order_cents: number; prep_minutes: number; pix_key: string | null; segment_id: string | null; extra_segment_ids: string[]; own_delivery: boolean; free_delivery_above_cents: number | null; payout_frequency: string; free_delivery_paid_by?: string; payment_methods: AppPaymentMethod[]; accepts_delivery: boolean; accepts_pickup: boolean; accepts_scheduled: boolean; require_cpf: boolean };
type Period = { opens_at: string; closes_at: string };
const WEEK = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export function StoreDataPage() {
  const { store, refreshStores } = useStore();
  const [data, setData] = useState<StoreData | null>(null);
  const [hours, setHours] = useState<Period[][]>(WEEK.map(() => []));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [canEditPix, setCanEditPix] = useState(false);
  const [segments, setSegments] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    db.from("segments").select("id, name").eq("city_id", store.city_id).order("position").order("name")
      .then(({ data: segs }) => { if (active) setSegments(segs ?? []); });
    Promise.all([
      db.from("stores").select("name, logo_url, cover_url, address, min_order_cents, prep_minutes, free_delivery_above_cents, payout_frequency, free_delivery_paid_by, segment_id, extra_segment_ids, own_delivery, payment_methods, accepts_delivery, accepts_pickup, accepts_scheduled, require_cpf").eq("id", store.id).single(),
      db.from("store_hours").select("weekday, opens_at, closes_at").eq("store_id", store.id).order("opens_at"),
      // A chave Pix é reservada: vem por uma função que confere se quem pede é da loja
      db.rpc("store_private", { store: store.id }),
    ]).then(([s, h, priv]) => {
      if (!active) return;
      const reserved = (priv.data ?? {}) as { pix_key?: string | null; can_edit_pix?: boolean };
      setCanEditPix(reserved.can_edit_pix === true);
      setData(s.data ? ({ ...s.data, pix_key: reserved.pix_key ?? null } as StoreData) : null);
      setHours(WEEK.map((_, d) => (h.data ?? []).filter((x) => x.weekday === d).map((x) => ({ opens_at: x.opens_at.slice(0, 5), closes_at: x.closes_at.slice(0, 5) }))));
    });
    return () => { active = false; };
  }, [store.id, store.city_id]);

  if (!data) return <Loading kind="page" />;
  // Até quatro segmentos: o primeiro escolhido é o principal (aparece no cartão da loja)
  const chosen = [data.segment_id, ...data.extra_segment_ids].filter((x): x is string => Boolean(x));
  const toggleSegment = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : chosen.length >= 4 ? chosen : [...chosen, id];
    setData({ ...data, segment_id: next[0] ?? null, extra_segment_ids: next.slice(1) });
  };
  const setPeriod = (d: number, i: number, patch: Partial<Period>) => setHours((h) => h.map((day, x) => (x === d ? day.map((p, y) => (y === i ? { ...p, ...patch } : p)) : day)));

  const saveData = async () => {
    if (!data.name.trim()) return setMsg({ ok: false, text: "A loja precisa de um nome." });
    if (!(data.prep_minutes > 0)) return setMsg({ ok: false, text: "Informe o tempo de preparo em minutos." });
    setBusy(true);
    // Quem paga o frete grátis é escolha da cidade: a loja só lê
    const { pix_key, free_delivery_paid_by: _paidBy, logo_url: _logo, cover_url: _cover, ...rest } = data;
    void _paidBy; void _logo; void _cover;
    const { error } = await getSupabase().from("stores").update({ ...rest, name: data.name.trim(), ...(canEditPix ? { pix_key } : {}) }).eq("id", store.id);
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Dados salvos." });
    if (!error) refreshStores();
  };

  // Logo e capa: a foto é diminuída no navegador e salva na hora (não espera o botão Salvar)
  const savePhoto = async (field: "logo_url" | "cover_url", file: File | null) => {
    setBusy(true);
    try {
      const url = file ? await uploadMenuPhoto(store.id, file, field === "logo_url" ? 400 : 1200) : null;
      const { error } = await getSupabase().from("stores").update(field === "logo_url" ? { logo_url: url } : { cover_url: url }).eq("id", store.id);
      if (error) throw error;
      setData((d) => (d ? { ...d, [field]: url } : d));
      setMsg({ ok: true, text: file ? (field === "logo_url" ? "Logo salvo. Já aparece no app." : "Foto de capa salva. Já aparece no app.") : "Foto removida." });
      refreshStores();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message || "Não foi possível enviar a foto." });
    }
    setBusy(false);
  };

  const saveHours = async () => {
    const rows = hours.flatMap((day, weekday) => day.map((p) => ({ store_id: store.id, weekday, opens_at: p.opens_at, closes_at: p.closes_at })));
    if (rows.some((r) => !r.opens_at || !r.closes_at)) return setMsg({ ok: false, text: "Preencha a hora de abrir e de fechar em todos os períodos." });
    setBusy(true);
    const db = getSupabase();
    const del = await db.from("store_hours").delete().eq("store_id", store.id);
    const ins = del.error || rows.length === 0 ? { error: del.error } : await db.from("store_hours").insert(rows);
    setBusy(false);
    setMsg(ins.error ? { ok: false, text: ins.error.message } : { ok: true, text: "Horários salvos." });
  };

  return (
    <>
      <div><p className="muted">O que o cliente vê sobre a loja</p><h1 className="h1">Horários e loja</h1></div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <div className="two-col">
        <section className="card stack">
          <h2>Dados da loja</h2>
          <div className="fields-2">
            <div className="field">Logo da loja
              <div className="row-left">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {data.logo_url ? <img src={data.logo_url} alt="Logo atual" style={{ width: 64, height: 64, borderRadius: 12, objectFit: "cover" }} /> : <div className="store-logo" style={{ width: 64, height: 64 }}>Logo</div>}
                <label className="btn sm">{data.logo_url ? "Trocar" : "Enviar logo"}<input type="file" accept="image/*" hidden disabled={busy} aria-label="Enviar logo da loja" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void savePhoto("logo_url", f); }} /></label>
                {data.logo_url ? <button type="button" className="btn sm" disabled={busy} onClick={async () => { if (await askConfirm("Os clientes deixam de ver a logo no app. Para voltar, é preciso enviar a imagem de novo.", { title: "Remover a logo?", ok: "Remover", danger: true })) void savePhoto("logo_url", null); }}>Remover</button> : null}
              </div>
              <span className="muted small-up">Imagem quadrada. Aparece ao lado do nome da loja no app.</span>
            </div>
            <div className="field">Foto de capa
              <div className="row-left">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {data.cover_url ? <img src={data.cover_url} alt="Capa atual" style={{ width: 128, height: 64, borderRadius: 12, objectFit: "cover" }} /> : <div className="store-logo" style={{ width: 128, height: 64 }}>Capa</div>}
                <label className="btn sm">{data.cover_url ? "Trocar" : "Enviar capa"}<input type="file" accept="image/*" hidden disabled={busy} aria-label="Enviar foto de capa da loja" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void savePhoto("cover_url", f); }} /></label>
                {data.cover_url ? <button type="button" className="btn sm" disabled={busy} onClick={async () => { if (await askConfirm("Os clientes deixam de ver a capa no app. Para voltar, é preciso enviar a imagem de novo.", { title: "Remover a capa?", ok: "Remover", danger: true })) void savePhoto("cover_url", null); }}>Remover</button> : null}
              </div>
              <span className="muted small-up">Foto deitada da fachada ou do prato principal. Aparece no topo da loja no app.</span>
            </div>
          </div>
          <label className="field">Nome<input value={data.name} onChange={(e) => setData({ ...data, name: e.target.value })} /></label>
          <label className="field">Endereço<input value={data.address ?? ""} onChange={(e) => setData({ ...data, address: e.target.value || null })} /></label>
          <div className="fields-2">
            <div className="field">Pedido mínimo (R$)<MoneyInput value={data.min_order_cents} onChange={(v) => setData({ ...data, min_order_cents: v ?? 0 })} label="Pedido mínimo" /></div>
            <label className="field">Tempo de preparo (min)<input inputMode="numeric" value={data.prep_minutes || ""} onChange={(e) => setData({ ...data, prep_minutes: Number(e.target.value) || 0 })} /></label>
          </div>
          <div className="fields-2">
            <div className="field">Frete grátis a partir de (R$)<MoneyInput value={data.free_delivery_above_cents} onChange={(v) => setData({ ...data, free_delivery_above_cents: v })} placeholder="não tem" label="Frete grátis a partir de" /><span className="muted small-up">{data.free_delivery_paid_by === "operacao" ? "Quem paga a entrega nesses pedidos é a operação." : "Nesses pedidos, o valor da entrega é descontado do seu repasse."}</span></div>
            <label className="field">Chave Pix da loja{canEditPix ? "" : " (só o dono altera)"}<input disabled={!canEditPix} value={data.pix_key ?? ""} onChange={(e) => setData({ ...data, pix_key: e.target.value || null })} placeholder="CNPJ, e-mail, celular ou chave aleatória" /></label>
          </div>
          <div className="field">Segmentos (até 4)
            <div className="quick" role="group" aria-label="Segmentos da loja">
              {segments.map((g) => {
                const pos = chosen.indexOf(g.id);
                return (
                  <button key={g.id} type="button" className={`chip${pos >= 0 ? " on" : ""}`} aria-pressed={pos >= 0}
                    disabled={pos < 0 && chosen.length >= 4} onClick={() => toggleSegment(g.id)}>
                    {g.name}{pos === 0 ? " · principal" : ""}
                  </button>
                );
              })}
            </div>
            <span className="muted small-up">O primeiro é o principal, que aparece no cartão da loja. Nos filtros do app a loja aparece em todos os escolhidos.</span>
          </div>
          <div className="field">Entrega
            <label className="check"><input type="checkbox" checked={data.own_delivery} onChange={(e) => setData({ ...data, own_delivery: e.target.checked })} />
              A loja entrega com motoboy próprio</label>
            <span className="muted small-up">{data.own_delivery
              ? "Os pedidos de entrega não vão para os entregadores do app. A loja marca “saiu” e confirma com o código do cliente. A taxa de entrega fica com a loja, e o acerto com o motoboy é com vocês."
              : "Desligado: os entregadores do app levam os pedidos de entrega."} Vale para os pedidos novos.</span>
          </div>
          <div className="field">O que a loja aceita nos pedidos do app
            <div className="quick" role="group" aria-label="Tipo de pedido">
              <label className="check"><input type="checkbox" checked={data.accepts_delivery} disabled={data.accepts_delivery && !data.accepts_pickup}
                onChange={(e) => setData({ ...data, accepts_delivery: e.target.checked })} />Entrega</label>
              <label className="check"><input type="checkbox" checked={data.accepts_pickup} disabled={data.accepts_pickup && !data.accepts_delivery}
                onChange={(e) => setData({ ...data, accepts_pickup: e.target.checked })} />Retirada no balcão</label>
            </div>
          </div>
          <div className="field">Pedido agendado
            <label className="check"><input type="checkbox" checked={data.accepts_scheduled} onChange={(e) => setData({ ...data, accepts_scheduled: e.target.checked })} />
              A loja aceita pedido agendado</label>
            <span className="muted small-up">{data.accepts_scheduled
              ? "O cliente pode escolher dia e hora (até 7 dias antes). O pedido chega para vocês aceitarem perto da hora marcada."
              : "Desligado: o cliente só pede para agora. Os agendados que já foram feitos continuam valendo."}</span>
          </div>
          <div className="field">Formas de pagamento
            <div className="stack-sm" role="group" aria-label="Formas de pagamento">
              {APP_PAYMENT_METHODS.map(([k, label]) => {
                const on = data.payment_methods.includes(k);
                return (
                  <label key={k} className="check"><input type="checkbox" checked={on} disabled={on && data.payment_methods.length === 1}
                    onChange={(e) => setData({ ...data, payment_methods: e.target.checked ? [...data.payment_methods, k] : data.payment_methods.filter((x) => x !== k) })} />{label}</label>
                );
              })}
            </div>
            <span className="muted small-up">O cliente só vê as formas marcadas. Pedido lançado por telefone não muda.</span>
          </div>
          <div className="field">CPF do cliente
            <label className="check"><input type="checkbox" checked={data.require_cpf} onChange={(e) => setData({ ...data, require_cpf: e.target.checked })} />
              Pedir o CPF para fechar o pedido</label>
            <span className="muted small-up">Ligue só se a loja precisa do CPF (ex.: nota fiscal). O app pede na hora de pagar, nunca no cadastro, e a loja não vê o número.</span>
          </div>
          <label className="field">Quero receber o repasse
            <select value={data.payout_frequency} onChange={(e) => setData({ ...data, payout_frequency: e.target.value })}>
              <option value="semanal">Toda semana (segunda a domingo)</option>
              <option value="quinzenal">A cada quinze dias (dias 1 a 15 e 16 ao fim do mês)</option>
              <option value="mensal">Uma vez por mês (mês cheio)</option>
            </select>
          </label>
          <p className="muted">O frete grátis é pago pela loja. A chave Pix é usada no repasse e no “Pix direto na loja”.</p>
          <button className="btn primary" disabled={busy} onClick={saveData}>Salvar dados</button>
        </section>
        <section className="card stack" id="horario">
          <h2>Horário de funcionamento</h2>
          <p className="muted">Pode ter mais de um período no dia (almoço e jantar). Se fecha depois da meia-noite, é só colocar a hora de fechar menor que a de abrir.</p>
          <CityHoursBox storeId={store.id} hours={hours} onFit={(rows) => setHours(WEEK.map((_, d) => rows.filter((x) => x.weekday === d).map((x) => ({ opens_at: x.opens_at.slice(0, 5), closes_at: x.closes_at.slice(0, 5) }))))} />
          <div>
            {WEEK.map((name, d) => (
              <div key={name} className="hours-row">
                <strong>{name}</strong>
                <div>
                  {hours[d]!.length === 0 ? <span className="muted">Fechada</span> : null}
                  {hours[d]!.map((p, i) => (
                    <div key={i} className="period">
                      <input className="input" type="time" aria-label={`${name} abre`} value={p.opens_at} onChange={(e) => setPeriod(d, i, { opens_at: e.target.value })} />
                      <span className="muted">até</span>
                      <input className="input" type="time" aria-label={`${name} fecha`} value={p.closes_at} onChange={(e) => setPeriod(d, i, { closes_at: e.target.value })} />
                      <button className="linkbtn small-up" onClick={() => setHours((h) => h.map((day, x) => (x === d ? day.filter((_, y) => y !== i) : day)))}>tirar</button>
                    </div>
                  ))}
                </div>
                {hours[d]!.length < 3 ? <button className="btn sm" onClick={() => setHours((h) => h.map((day, x) => (x === d ? [...day, { opens_at: "18:00", closes_at: "23:00" }] : day)))}>+ período</button> : <span />}
              </div>
            ))}
          </div>
          <button className="btn primary" disabled={busy} onClick={saveHours}>Salvar horários</button>
        </section>
      </div>
    </>
  );
}

/**
 * Horário do app na cidade (quem coordena é a cidade): a loja vê o horário, as datas especiais que vêm aí
 * e o que do horário dela fica fora do app, com um botão para ajustar.
 */
type CityHoursInfo = { city: string; city_hours: StoreHour[]; special: { day: string; closed: boolean; opens_at: string | null; closes_at: string | null; note: string | null; only_store: boolean }[] };
function CityHoursBox({ storeId, hours, onFit }: { storeId: string; hours: Period[][]; onFit: (rows: StoreHour[]) => void }) {
  const [info, setInfo] = useState<CityHoursInfo | null>(null);
  useEffect(() => {
    let active = true;
    getSupabase().rpc("store_hours_info", { store: storeId }).then(({ data }) => { if (active && data) setInfo(data as unknown as CityHoursInfo); });
    return () => { active = false; };
  }, [storeId]);
  if (!info) return null;
  const rows: StoreHour[] = hours.flatMap((day, weekday) => day.filter((p) => p.opens_at && p.closes_at).map((p) => ({ weekday, ...p })));
  const outside = outsideCityText(outsideCityHours(rows, info.city_hours));
  const dayName = (d: string) => new Date(`${d}T12:00:00-03:00`).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit" });
  return (
    <>
      <div className="tip" aria-label="Horário do app na cidade">
        <strong>Horário do app em {info.city}: {weekHoursText(info.city_hours)}</strong>
        <span>Quem define é a central da cidade. Fora desse horário nenhuma loja recebe pedido.</span>
        {info.special.length ? (
          <ul className="tip-list">
            {info.special.map((x) => (
              <li key={`${x.day}-${x.only_store}`}>{dayName(x.day)}: {x.closed ? "fechado o dia todo" : `${x.opens_at} às ${x.closes_at}`}{x.note ? ` (${x.note})` : ""}{x.only_store ? " · só a sua loja" : " · a cidade toda"}</li>
            ))}
          </ul>
        ) : null}
      </div>
      {outside.length ? (
        <div className="tip row">
          <div>
            <strong>O seu horário passa do horário do app</strong>
            <span>{outside.join("; ")}. Nesses trechos o cliente vê a loja fechada. Depois de ajustar, clique em Salvar horários.</span>
          </div>
          <button className="btn sm" type="button" onClick={() => onFit(clipToCityHours(rows, info.city_hours))}>Ajustar ao horário do app</button>
        </div>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Equipe da loja
// ---------------------------------------------------------------------------
type Member = { role_id: string; name: string | null; phone: string | null; role: string; since: string; screens: string[] };

export function StoreTeamPage() {
  const { store } = useStore();
  const [rows, setRows] = useState<Member[] | null>(null);
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    getSupabase().rpc("store_team", { store: store.id }).then(({ data, error }) => {
      if (error) { setMsg({ ok: false, text: error.message }); setRows([]); } else setRows(data as unknown as Member[]);
    });
  }, [store.id]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    setBusy(true);
    const { data, error } = await getSupabase().rpc("store_add_staff", { store: store.id, phone });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: `${cleanName((data as { name: string | null }).name)} entrou na equipe.` });
    setPhone("");
    load();
  };
  const remove = async (m: Member) => {
    const { error } = await getSupabase().rpc("store_remove_staff", { role_id: m.role_id });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: `${cleanName(m.name)} saiu da equipe.` });
    load();
  };

  const toggle = async (m: Member, screen: string) => {
    const next = m.screens.includes(screen) ? m.screens.filter((x) => x !== screen) : [...m.screens, screen];
    setRows((list) => list?.map((x) => (x.role_id === m.role_id ? { ...x, screens: next } : x)) ?? list);
    const { error } = await getSupabase().rpc("store_set_staff_screens", { role_id: m.role_id, screens: next });
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: `Telas de ${cleanName(m.name)}: ${storeScreensText(next)}.` });
    if (error) load();
  };
  const staff = (rows ?? []).filter((m) => m.role === "loja_funcionario");

  return (
    <>
      <div><p className="muted">Quem pode entrar no painel desta loja</p><h1 className="h1">Equipe</h1></div>
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
      <section className="card stack">
        <h2>Adicionar funcionário</h2>
        <p className="muted">A pessoa precisa ter entrado no app pelo menos uma vez com o telefone dela. O funcionário entra com Pedidos e Cardápio, e você escolhe as outras telas logo abaixo.</p>
        <div className="row-left">
          <input className="input" inputMode="tel" placeholder="(DDD) 99999-0000" value={phone} onChange={(e) => setPhone(typePhoneBR(e.target.value))} aria-label="Telefone do funcionário" />
          <button className="btn primary sm" disabled={busy || phone.replace(/\D/g, "").length < 10} onClick={add}>Adicionar</button>
        </div>
      </section>
      {!rows ? <Loading kind="table" /> : (
        <table className="table">
          <thead><tr><th>Nome</th><th>Telefone</th><th>Função</th><th>Desde</th><th /></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.role_id}>
                <td><strong>{cleanName(m.name)}</strong></td>
                <td>{m.phone ?? "—"}</td>
                <td>{m.role === "loja_dono" ? "Dono · todas as telas" : `Funcionário · ${storeScreensText(m.screens)}`}</td>
                <td>{dateBR(m.since)}</td>
                <td className="num">{m.role === "loja_funcionario" ? <button className="btn sm danger" onClick={() => remove(m)}>Remover</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {staff.map((m) => (
        <section className="card stack" key={m.role_id}>
          <h2>Telas de {cleanName(m.name)}</h2>
          <p className="muted">Marque o que esta pessoa pode usar. Equipe e chave Pix ficam sempre só com o dono, e Suporte é de todos.</p>
          <div className="stack" role="group" aria-label={`Telas de ${cleanName(m.name)}`}>
            {STORE_SCREENS.map(([key, label, hint]) => (
              <label key={key} className="check">
                <input type="checkbox" checked={m.screens.includes(key)} onChange={() => void toggle(m, key)} />
                <span><strong>{label}:</strong> <span className="muted">{hint}</span></span>
              </label>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** Clientes mais fiéis: mostra o mesmo tanto de linhas do bloco ao lado (mínimo 5), e o resto num toque, para os dois blocos ficarem do mesmo tamanho. */
function LoyalCustomers({ list, fit }: { list: { name: string | null; orders: number; cents: number }[]; fit: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, fit);
  return (
    <>
      <table className="dz-rank">
        <thead><tr><th /><th>Cliente</th><th className="r">Pedidos</th><th className="r">Gastou</th></tr></thead>
        <tbody>{shown.map((c, k) => (
          <tr key={k}><td><span className="dz-rank-pos">{k + 1}</span></td><td><span className="dz-rank-name">{cleanName(c.name)}</span></td>
            <td className="r">{c.orders}</td><td className="r"><strong>{formatBRL(c.cents)}</strong></td></tr>
        ))}</tbody>
      </table>
      {list.length > fit ? <button type="button" className="linkbtn dz-more-link" onClick={() => setAll((v) => !v)}>{all ? "Mostrar menos" : `Ver os ${list.length}`}</button> : null}
    </>
  );
}

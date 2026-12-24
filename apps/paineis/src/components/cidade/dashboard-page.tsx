"use client";

// Dashboard da cidade, refeito em 22/12 (o Danilo achou o anterior "simples, com cara de IA").
// Referências: Uber Eats Manager (vendas, operação, clientes e recomendações), iFood Portal do Parceiro
// (pedidos por dia e horário, mais vendidos, avaliações e cancelamentos), Stripe e Shopify (indicador
// que vira gráfico, período anterior pontilhado, faixa "agora" ao vivo).
import { WeekAiCard } from "@/components/cidade/week-ai";
import "./dashboard.css";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  DASH_PREV_LABEL, WEEKDAYS_MON, WEEKDAYS_MON_LONG, cityInsights, dashPointLabel, heatPeak, plural,
  type DashInsight, type DashPeriod, type DashPoint,
} from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { CountUp, Ico, Live, Sparkline } from "@/components/viz";
import { DashSkeleton, Heatmap, Meter, StackBar, Trend, TrendChart } from "./dash-viz";
import { brl, useCity } from "./city-context";

type Dash = {
  sold_cents: number; sold_prev_cents: number; commission_cents: number; commission_prev_cents: number;
  orders: number; orders_prev: number; cancelled: number; cancelled_cents: number;
  top_canceller: { name: string; cents: number } | null;
  avg_delivery_min: number | null; avg_accept_min: number | null;
  partners_online: number; partners_free: number; partners_total: number; stores_open: number; stores_total: number;
};
type More = {
  series: DashPoint[]; heat: number[][];
  live: { na_loja: number; preparando: number; prontos: number; a_caminho: number; oldest_min: number | null; today_sold: number; today_orders: number; last_week_same_time: number };
  customers: { total: number; new: number; prev_total: number };
  stores: { name: string; cents: number; orders: number; prev_cents: number; cancelled: number; rating: number | null }[];
  neighborhoods: { name: string | null; orders: number; prev_orders: number }[];
  products: { name: string; store: string; qty: number; cents: number }[];
  rating: { avg: number | null; count: number; partner_avg: number | null; low: number };
  payments: Record<string, { orders: number; cents: number }>;
  sources: Record<string, number>;
  cancel_reasons: { reason: string; orders: number }[];
};
type Metric = "sold" | "commission" | "orders" | "ticket";

const PERIODS: [DashPeriod, string][] = [["hoje", "Hoje"], ["7d", "7 dias"], ["mes", "Mês"], ["ano", "12 meses"]];
const PAY: [string, string, string][] = [
  ["pix_online", "Pix no app", "#E8461A"], ["cartao_online", "Cartão no app", "#FF8A57"],
  ["cartao_entrega", "Cartão na entrega", "#6366F1"], ["dinheiro_entrega", "Dinheiro", "#16A34A"],
];
const STAGES = [["na_loja", "Esperando a loja", "#F59E0B"], ["preparando", "Preparando", "#E8461A"], ["prontos", "Prontos", "#6366F1"], ["a_caminho", "A caminho", "#22C55E"]] as const;
const INS_ICON: Record<DashInsight["tone"], string> = { bad: "alerta", warn: "alerta", info: "loja", good: "estrela" };

const count = (n: number) => n.toLocaleString("pt-BR");
const minutes = (n: number | null) => (n == null ? "—" : `${String(n).replace(".", ",")} min`);

function spNow() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.find((p) => p.type === "weekday")?.value ?? "Mon");
  return { hour, day: Math.max(0, wd) };
}

function greeting(hour: number) {
  return hour < 5 ? "Boa noite" : hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
}

export function DashboardPage() {
  const { city } = useCity();
  const [period, setPeriod] = useState<DashPeriod>("7d");
  const [metric, setMetric] = useState<Metric>("sold");
  const [d, setD] = useState<Dash | null>(null);
  const [m, setM] = useState<More | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(spNow);

  useEffect(() => {
    let active = true;
    const load = () => {
      const sb = getSupabase();
      Promise.all([sb.rpc("city_dashboard", { city: city.id, period }), sb.rpc("city_dashboard_more", { city: city.id, period })]).then(([a, b]) => {
        if (!active) return;
        if (a.error || b.error) { setFailed(true); return; }
        setFailed(false);
        setD(a.data as unknown as Dash);
        setM(b.data as unknown as More);
        setNow(spNow());
      });
    };
    load();
    // Os números de "agora" se atualizam sozinhos a cada minuto
    const t = window.setInterval(load, 60_000);
    return () => { active = false; window.clearInterval(t); };
  }, [city.id, period]);

  const insights = useMemo(() => (d && m ? cityInsights({
    soldCents: d.sold_cents, prevSoldCents: d.sold_prev_cents, cancelled: d.cancelled, orders: d.orders, topCanceller: d.top_canceller,
    avgAcceptMin: d.avg_accept_min, avgDeliveryMin: d.avg_delivery_min, partnersOnline: d.partners_online, partnersFree: d.partners_free,
    partnersTotal: d.partners_total, storesOpen: d.stores_open, storesTotal: d.stores_total,
    liveOpen: m.live.na_loja + m.live.preparando + m.live.prontos + m.live.a_caminho, oldestOpenMin: m.live.oldest_min,
    ratingLow: m.rating.low, customersTotal: m.customers.total, customersNew: m.customers.new, heat: m.heat,
    nowHour: now.hour, nowDay: now.day, brl,
  }) : []), [d, m, now]);

  if (failed && !d) return <div className="dz-empty"><strong>Não deu para carregar o dashboard</strong>Confira a internet. Tentamos de novo a cada minuto.</div>;
  if (!d || !m) return <DashSkeleton />;

  const prevLabel = DASH_PREV_LABEL[period];
  const ticket = d.orders ? Math.round(d.sold_cents / d.orders) : 0;
  const ticketPrev = d.orders_prev ? Math.round(d.sold_prev_cents / d.orders_prev) : 0;
  const tabs: { k: Metric; label: string; value: number; prev: number; fmt: (n: number) => string; spark: number[] }[] = [
    { k: "sold", label: "Vendido na cidade", value: d.sold_cents, prev: d.sold_prev_cents, fmt: brl, spark: m.series.filter((p) => !p.future).map((p) => p.sold) },
    { k: "commission", label: "Sua comissão", value: d.commission_cents, prev: d.commission_prev_cents, fmt: brl, spark: m.series.filter((p) => !p.future).map((p) => p.commission) },
    { k: "orders", label: "Pedidos", value: d.orders, prev: d.orders_prev, fmt: count, spark: m.series.filter((p) => !p.future).map((p) => p.orders) },
    { k: "ticket", label: "Ticket médio", value: ticket, prev: ticketPrev, fmt: brl, spark: m.series.filter((p) => !p.future).map((p) => (p.orders ? p.sold / p.orders : 0)) },
  ];
  const tab = tabs.find((t) => t.k === metric)!;
  const pick = (p: DashPoint, prev: boolean) => {
    const sold = prev ? p.prev_sold : p.sold, orders = prev ? p.prev_orders : p.orders, comm = prev ? p.prev_commission : p.commission;
    return metric === "sold" ? sold : metric === "commission" ? comm : metric === "orders" ? orders : orders ? Math.round(sold / orders) : 0;
  };
  const lastIdx = m.series.reduce((last, p, k) => (p.future ? last : k), -1);
  const points = m.series.map((p, k) => {
    const l = dashPointLabel(p.at, period);
    // O último ponto é o dia (ou a hora, ou o mês) que ainda está acontecendo
    const tip = k === lastIdx ? `${l.tip} (até agora)` : l.tip;
    return { key: p.at, axis: l.axis, tip, value: p.future ? null : pick(p, false), prev: pick(p, true) };
  });
  const chartTitle = { sold: "Vendas", commission: "Sua comissão", orders: "Pedidos", ticket: "Ticket médio" }[metric];
  const best = points.filter((p) => p.value != null).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];

  const open = m.live.na_loja + m.live.preparando + m.live.prontos + m.live.a_caminho;
  const busy = Math.max(0, d.partners_online - d.partners_free);
  const storeTotal = m.stores.reduce((s, x) => s + x.cents, 0);
  const peak = heatPeak(m.heat);
  const hoodMax = Math.max(1, ...m.neighborhoods.map((n) => n.orders));
  const prodMax = Math.max(1, ...m.products.map((p) => p.qty));
  const cancelRate = d.orders + d.cancelled ? Math.round((d.cancelled / (d.orders + d.cancelled)) * 100) : 0;
  const returning = Math.max(0, m.customers.total - m.customers.new);
  const fromApp = m.sources.app ?? 0, launched = Object.entries(m.sources).filter(([k]) => k !== "app").reduce((s, [, v]) => s + v, 0);

  return (
    <div className="dz">
      <header className="dz-head">
        <div>
          <p className="dz-kicker">{greeting(now.hour)} · {city.name} · todas as lojas <Live label="atualiza sozinho" /></p>
          <h1>Dashboard da cidade</h1>
        </div>
        <div className="seg" role="tablist" aria-label="Período">
          {PERIODS.map(([k, label]) => <button key={k} role="tab" aria-selected={period === k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{label}</button>)}
        </div>
      </header>

      {/* Agora na cidade */}
      <section className="dz-now" aria-label="Agora na cidade">
        <div>
          <span className="dz-now-label">Vendido hoje</span>
          <div className="dz-now-big"><CountUp value={m.live.today_sold} format={brl} /></div>
          <div className="dz-now-sub">
            {plural(m.live.today_orders, "pedido", "pedidos")} · semana passada até esta hora: {brl(m.live.last_week_same_time)}
            <Trend cur={m.live.today_sold} prev={m.live.last_week_same_time} />
          </div>
        </div>
        <div className="dz-pipe">
          <span className="dz-now-label">Em andamento agora · {plural(open, "pedido", "pedidos")}{m.live.oldest_min != null && open ? ` · mais antigo há ${m.live.oldest_min} min` : ""}</span>
          <div className="dz-pipe-bar" aria-hidden>
            {open ? STAGES.map(([k, , c]) => (m.live[k] ? <span key={k} style={{ flexGrow: m.live[k], background: c }} /> : null)) : <span style={{ flexGrow: 1, background: "rgb(255 255 255 / 10%)" }} />}
          </div>
          <div className="dz-pipe-steps">
            {STAGES.map(([k, label, c]) => <div key={k} className="dz-step"><strong><i style={{ background: c }} />{m.live[k]}</strong><span>{label}</span></div>)}
          </div>
          <div className="dz-now-foot">
            <span><span className="dz-dots" aria-hidden>{Array.from({ length: Math.min(8, d.partners_total) }, (_, k) => <i key={k} className={k < d.partners_free ? "on" : k < d.partners_free + busy ? "busy" : ""} />)}</span>
              <b>{d.partners_online}</b> de {d.partners_total} entregadores online · {d.partners_free} livres</span>
            <span><b>{d.stores_open}</b> de {d.stores_total} lojas abertas</span>
            <Link href="/cidade" style={{ color: "#fff", fontWeight: 800 }}>Abrir a central →</Link>
          </div>
        </div>
      </section>

      {/* Indicadores que viram gráfico */}
      <section className="card dz-main">
        <div className="dz-tabs" role="tablist" aria-label="Indicador do gráfico">
          {tabs.map((t) => (
            <button key={t.k} role="tab" aria-selected={metric === t.k} className={`dz-tab${metric === t.k ? " on" : ""}`} onClick={() => setMetric(t.k)}>
              <span className="dz-tab-label">{t.label}<Trend cur={t.value} prev={t.prev} /></span>
              <span className="dz-tab-value"><CountUp value={t.value} format={t.fmt} /></span>
              <span className="dz-tab-sub">antes: {t.fmt(t.prev)}</span>
              <Sparkline values={t.spark.length > 1 ? t.spark : [0, ...t.spark, 0]} height={30} color={metric === t.k ? "var(--accent)" : "var(--muted)"} />
            </button>
          ))}
        </div>
        <div className="dz-main-body">
          <div className="dz-main-head">
            <h2>{chartTitle} {period === "hoje" ? "hora a hora" : period === "ano" ? "mês a mês" : "dia a dia"}
              {best && best.value ? <span className="muted" style={{ fontWeight: 500, fontSize: 13 }}> · melhor: {best.tip} ({tab.fmt(best.value)})</span> : null}</h2>
            <span className="dz-legend"><span><i className="dz-sw now" />Agora</span><span><i className="dz-sw prev" />{prevLabel[0]!.toUpperCase() + prevLabel.slice(1)}</span></span>
          </div>
          <TrendChart points={points} format={tab.fmt} prevLabel="Antes" label={`${chartTitle} no período, comparado com ${prevLabel}`} />
        </div>
      </section>

      {/* O que fazer agora */}
      <WeekAiCard cityId={city.id} />

      <div className="dz-sec-title"><h2>O que fazer agora</h2><span>Recomendações a partir dos números da cidade</span></div>
      <div className="dz-grid-4">
        {insights.map((i) => (
          <article key={i.id} className={`card dz-ins ${i.tone}`}>
            <div className="dz-ins-top"><span className="dz-ins-ico"><Ico name={INS_ICON[i.tone]} size={16} /></span><h3>{i.title}</h3></div>
            <p>{i.text}</p>
            {i.href ? <Link href={i.href}>{i.cta ?? "Abrir"} →</Link> : null}
          </article>
        ))}
      </div>

      {/* Lojas + quando a cidade pede */}
      <div className="dz-grid-2">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Ranking das lojas</h2><Link className="muted" href="/cidade/lojas">Ver todas →</Link></div>
          {m.stores.length === 0 ? <div className="dz-empty"><strong>Sem vendas no período</strong>Quando as lojas venderem, o ranking aparece aqui.</div> : (
            <table className="dz-rank">
              <thead><tr><th /><th>Loja</th><th className="r">Vendido</th><th className="r hide-sm">Pedidos</th><th className="r hide-sm">Nota</th><th className="r">vs. antes</th></tr></thead>
              <tbody>
                {m.stores.map((s, k) => (
                  <tr key={s.name}>
                    <td><span className="dz-rank-pos">{k + 1}</span></td>
                    <td><span className="dz-rank-name">{s.name}</span>
                      {s.cancelled ? <span className="dz-warn-txt dz-rank-sub">{plural(s.cancelled, "cancelado", "cancelados")}</span> : null}
                      <div className="dz-share"><span style={{ width: `${storeTotal ? Math.max(2, (s.cents / storeTotal) * 100) : 0}%` }} /></div></td>
                    <td className="r"><strong>{brl(s.cents)}</strong><br /><span className="muted" style={{ fontSize: 12 }}>{storeTotal ? Math.round((s.cents / storeTotal) * 100) : 0}% da cidade</span></td>
                    <td className="r hide-sm">{count(s.orders)}</td>
                    <td className="r hide-sm">{s.rating != null ? <><span className="dz-star">★</span> {String(s.rating).replace(".", ",")}</> : <span className="muted">—</span>}</td>
                    <td className="r"><Trend cur={s.cents} prev={s.prev_cents} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Quando a cidade pede</h2><span className="muted">últimas 4 semanas</span></div>
          {peak ? <p style={{ margin: 0, fontSize: 13.5 }}>O horário mais forte é <strong>{WEEKDAYS_MON_LONG[peak.day]} às {peak.hour}h</strong>. Bom horário para ter mais entregadores e lojas abertas.</p> : null}
          <Heatmap heat={m.heat} days={WEEKDAYS_MON} fromHour={8} toHour={23} />
          <div className="dz-heat-scale">menos {[0.16, 0.4, 0.65, 1].map((k) => <i key={k} style={{ background: `rgb(232 70 26 / ${k})` }} />)} mais</div>
        </section>
      </div>

      {/* Clientes, pagamento, avaliações */}
      <div className="dz-grid-3">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Clientes</h2><Trend cur={m.customers.total} prev={m.customers.prev_total} /></div>
          <div className="dz-big"><CountUp value={m.customers.total} /><small>{m.customers.total === 1 ? "comprou" : "compraram"} no período</small></div>
          <div className="dz-split">
            <div><strong>{count(m.customers.new)}</strong><span>primeira compra</span></div>
            <div><strong>{count(returning)}</strong><span>voltaram a pedir</span></div>
          </div>
          <StackBar format={(n) => plural(n, "cliente", "clientes")} parts={[{ label: "Novos", value: m.customers.new, color: "#FF8A57" }, { label: "Voltaram", value: returning, color: "#E8461A" }]} />
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Como pagaram</h2><span className="muted">{fromApp + launched ? `${Math.round((fromApp / (fromApp + launched)) * 100)}% pelo app` : ""}</span></div>
          <StackBar format={brl} parts={PAY.map(([k, label, color]) => ({ label, value: m.payments[k]?.cents ?? 0, color }))} />
          {launched ? <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>{plural(launched, "pedido lançado", "pedidos lançados")} pela central ou pela loja.</p> : null}
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Avaliações</h2><Link className="muted" href="/cidade/avaliacoes">Ver →</Link></div>
          {m.rating.count ? (
            <>
              <div className="dz-big">{String(m.rating.avg ?? 0).replace(".", ",")}
                <span className="dz-stars" aria-label={`${m.rating.avg} de 5`}>{[1, 2, 3, 4, 5].map((s) => <span key={s} className={(m.rating.avg ?? 0) + 0.25 >= s ? "" : "off"}>★</span>)}</span></div>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Nota das lojas · {plural(m.rating.count, "avaliação", "avaliações")}</p>
              <div className="dz-split">
                <div><strong>{m.rating.partner_avg != null ? String(m.rating.partner_avg).replace(".", ",") : "—"}</strong><span>nota dos entregadores</span></div>
                <div><strong className={m.rating.low ? "dz-warn-txt" : ""}>{count(m.rating.low)}</strong><span>notas 1 ou 2</span></div>
              </div>
            </>
          ) : <div className="dz-empty"><strong>Sem avaliações no período</strong>O cliente avalia depois que o pedido chega.</div>}
        </section>
      </div>

      {/* Bairros + mais vendidos */}
      <div className="dz-grid-2">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Bairros que mais pedem</h2><Link className="muted" href="/cidade/mapa">Mapa →</Link></div>
          {m.neighborhoods.length === 0 ? <div className="dz-empty"><strong>Sem entregas no período</strong></div> : (
            <ul className="dz-bars">
              {m.neighborhoods.map((n) => (
                <li key={n.name ?? "-"}><span>{n.name ?? "Sem bairro"}</span>
                  <span className="dz-bars-val">{plural(n.orders, "pedido", "pedidos")}<Trend cur={n.orders} prev={n.prev_orders} /></span>
                  <div className="dz-share"><span style={{ width: `${(n.orders / hoodMax) * 100}%` }} /></div></li>
              ))}
            </ul>
          )}
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Mais vendidos na cidade</h2></div>
          {m.products.length === 0 ? <div className="dz-empty"><strong>Sem vendas no período</strong></div> : (
            <ul className="dz-bars">
              {m.products.map((p) => (
                <li key={`${p.store}-${p.name}`}><span><strong>{p.name}</strong> <span className="sub">· {p.store}</span></span>
                  <span className="dz-bars-val">{count(p.qty)}× <span className="sub">{brl(p.cents)}</span></span>
                  <div className="dz-share"><span style={{ width: `${(p.qty / prodMax) * 100}%` }} /></div></li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Saúde + cancelamentos */}
      <div className="dz-grid-2">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Saúde da operação</h2><Link className="muted" href="/cidade/saude">Detalhes →</Link></div>
          <div className="dz-meters">
            <Meter label="Tempo médio de entrega" value={d.avg_delivery_min} text={minutes(d.avg_delivery_min)} goal={40} goalText="até 40 min" max={80} />
            <Meter label="Loja aceita o pedido em" value={d.avg_accept_min} text={minutes(d.avg_accept_min)} goal={3} goalText="até 3 min" max={8} />
            <Meter label="Pedidos cancelados" value={d.orders + d.cancelled ? cancelRate : null} text={`${cancelRate}%`} goal={5} goalText="até 5%" max={15} />
          </div>
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Cancelamentos</h2><span className="muted">{plural(d.cancelled, "pedido", "pedidos")} · {brl(d.cancelled_cents)}</span></div>
          {m.cancel_reasons.length === 0 ? <div className="dz-empty"><strong>Nenhum cancelamento no período</strong>Ótimo sinal.</div> : (
            <>
              <ul className="dz-bars">
                {m.cancel_reasons.map((r) => (
                  <li key={r.reason}><span>{r.reason}</span><span className="dz-bars-val">{count(r.orders)}</span>
                    <div className="dz-share"><span style={{ width: `${(r.orders / Math.max(1, d.cancelled)) * 100}%`, background: "#dc2626" }} /></div></li>
                ))}
              </ul>
              {d.top_canceller ? <p className="muted" style={{ margin: 0, fontSize: 13 }}>Loja que mais cancelou: <strong style={{ color: "var(--text)" }}>{d.top_canceller.name}</strong> ({brl(d.top_canceller.cents)})</p> : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

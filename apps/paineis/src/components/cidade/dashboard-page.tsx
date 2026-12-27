"use client";
import { elapsedText } from "@app/shared";

// Dashboard da cidade. 27/12 (auditoria): primeiro o que está acontecendo agora e o que pede ação, depois os
// números do período; bairros, mais vendidos, clientes, pagamento e cancelamentos ficam num bloco com abas.
// Sem capa com degradê, sem mini gráficos e sem borda colorida. Versão anterior refeita em 22/12 (o Danilo achou o anterior "simples, com cara de IA").
// Referências: Uber Eats Manager (vendas, operação, clientes e recomendações), iFood Portal do Parceiro
// (pedidos por dia e horário, mais vendidos, avaliações e cancelamentos), Stripe e Shopify (indicador
// que vira gráfico, período anterior pontilhado, faixa "agora" ao vivo).
import { everyWhileVisible } from "@/lib/poll";
import { WeekAiCard } from "@/components/cidade/week-ai";
import "./dashboard.css";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  DASH_PREV_LABEL, WEEKDAYS_MON, WEEKDAYS_MON_LONG, cityInsights, dashPointLabel, dashTrend, heatPeak, plural,
  type DashInsight, type DashPeriod, type DashPoint,
} from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { CountUp, Ico } from "@/components/viz";
import { Empty } from "@/components/ui";
import { ActionList, DashSkeleton, Heatmap, LiveStrip, Meter, StackBar, Trend, TrendChart, type ActionItem } from "./dash-viz";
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
// Cores dos gráficos vêm do tema (dashboard.css), para ficarem certas no claro e no escuro
const PAY: [string, string, string][] = [
  ["pix_online", "Pix no app", "var(--accent)"], ["cartao_online", "Cartão no app", "var(--dz-c2)"],
  ["cartao_entrega", "Cartão na entrega", "var(--dz-c3)"], ["dinheiro_entrega", "Dinheiro", "var(--dz-c4)"],
];
const STAGES = [["na_loja", "Esperando a loja"], ["preparando", "Preparando"], ["prontos", "Prontos"], ["a_caminho", "A caminho"]] as const;
const TONE_ORDER: Record<DashInsight["tone"], number> = { bad: 0, warn: 1, info: 2, good: 3 };
type MoreTab = "bairros" | "produtos" | "clientes" | "pagamento" | "cancelamentos";
const MORE: [MoreTab, string][] = [["bairros", "Bairros"], ["produtos", "Mais vendidos"], ["clientes", "Clientes"], ["pagamento", "Pagamento"], ["cancelamentos", "Cancelamentos"]];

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
  const [more, setMore] = useState<MoreTab>("bairros");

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
    const stopPoll = everyWhileVisible(load, 60_000);
    return () => { active = false; stopPoll(); };
  }, [city.id, period]);

  const insights = useMemo(() => (d && m ? cityInsights({
    soldCents: d.sold_cents, prevSoldCents: d.sold_prev_cents, cancelled: d.cancelled, orders: d.orders, topCanceller: d.top_canceller,
    avgAcceptMin: d.avg_accept_min, avgDeliveryMin: d.avg_delivery_min, partnersOnline: d.partners_online, partnersFree: d.partners_free,
    partnersTotal: d.partners_total, storesOpen: d.stores_open, storesTotal: d.stores_total,
    liveOpen: m.live.na_loja + m.live.preparando + m.live.prontos + m.live.a_caminho, oldestOpenMin: m.live.oldest_min,
    ratingLow: m.rating.low, customersTotal: m.customers.total, customersNew: m.customers.new, heat: m.heat,
    nowHour: now.hour, nowDay: now.day, brl,
  }) : []), [d, m, now]);

  if (failed && !d) return <p className="error">Não deu para carregar o dashboard. Confira a internet. Tentamos de novo a cada minuto.</p>;
  if (!d || !m) return <DashSkeleton />;

  const prevLabel = DASH_PREV_LABEL[period];
  const ticket = d.orders ? Math.round(d.sold_cents / d.orders) : 0;
  const ticketPrev = d.orders_prev ? Math.round(d.sold_prev_cents / d.orders_prev) : 0;
  const tabs: { k: Metric; label: string; value: number; prev: number; fmt: (n: number) => string }[] = [
    { k: "sold", label: "Vendido na cidade", value: d.sold_cents, prev: d.sold_prev_cents, fmt: brl },
    { k: "commission", label: "Sua comissão", value: d.commission_cents, prev: d.commission_prev_cents, fmt: brl },
    { k: "orders", label: "Pedidos", value: d.orders, prev: d.orders_prev, fmt: count },
    { k: "ticket", label: "Ticket médio", value: ticket, prev: ticketPrev, fmt: brl },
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

  const updated = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date());
  const noFree = open > 0 && d.partners_free === 0;
  const lastWeek = dashTrend(m.live.today_sold, m.live.last_week_same_time);
  const actions: ActionItem[] = [...insights].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

  return (
    <div className="dz">
      <header className="dz-head">
        <div>
          <h1>Dashboard da cidade</h1>
          <p className="dz-sub">{city.name} · todas as lojas · atualizado às {updated}</p>
        </div>
        <div className="seg" role="tablist" aria-label="Período">
          {PERIODS.map(([k, label]) => <button key={k} role="tab" aria-selected={period === k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{label}</button>)}
        </div>
      </header>

      {/* 1. O que está acontecendo agora */}
      <LiveStrip label="Agora na cidade" note="atualiza a cada minuto" action={<Link className="btn sm" href="/cidade">Abrir a central</Link>} cells={[
        { label: "Em andamento", value: open, tone: m.live.oldest_min != null && open && m.live.oldest_min > 40 ? "bad" : undefined,
          sub: open ? `${m.live.oldest_min != null ? `mais antigo há ${elapsedText(m.live.oldest_min)} · ` : ""}${STAGES.filter(([k]) => m.live[k]).map(([k, label]) => `${m.live[k]} ${label.toLowerCase()}`).join(" · ")}` : "nenhum pedido aberto" },
        { label: "Entregadores livres", value: <>{d.partners_free}<em> de {d.partners_online} online</em></>, tone: noFree ? "bad" : undefined, sub: `${d.partners_total} cadastrados` },
        { label: "Lojas abertas", value: <>{d.stores_open}<em> de {d.stores_total}</em></> },
        { label: "Vendido hoje", value: <CountUp value={m.live.today_sold} format={brl} />,
          sub: <>{plural(m.live.today_orders, "pedido", "pedidos")} · semana passada até agora {brl(m.live.last_week_same_time)}{lastWeek.dir === "up" || lastWeek.dir === "down" ? <> · <Trend cur={m.live.today_sold} prev={m.live.last_week_same_time} /></> : null}</> },
      ]} />

      {/* 2. O que pede ação */}
      <ActionList items={actions} />

      {/* 3. Números do período, que viram gráfico */}
      <section className="card dz-main">
        <div className="dz-tabs" role="tablist" aria-label="Indicador do gráfico">
          {tabs.map((t) => (
            <button key={t.k} role="tab" aria-selected={metric === t.k} className={`dz-tab${metric === t.k ? " on" : ""}`} onClick={() => setMetric(t.k)}>
              <span className="dz-tab-label">{t.label}</span>
              <span className="dz-tab-value"><CountUp value={t.value} format={t.fmt} /></span>
              <span className="dz-tab-sub">{prevLabel}: {t.fmt(t.prev)} <Trend cur={t.value} prev={t.prev} /></span>
            </button>
          ))}
        </div>
        <div className="dz-main-body">
          <div className="dz-main-head">
            <h2>{chartTitle} {period === "hoje" ? "hora a hora" : period === "ano" ? "mês a mês" : "dia a dia"}
              {best && best.value ? <span className="dz-best"> · melhor: {best.tip} ({tab.fmt(best.value)})</span> : null}</h2>
            <span className="dz-legend"><span><i className="dz-sw now" />Agora</span><span><i className="dz-sw prev" />{prevLabel[0]!.toUpperCase() + prevLabel.slice(1)}</span></span>
          </div>
          <TrendChart points={points} format={tab.fmt} prevLabel="Antes" label={`${chartTitle} no período, comparado com ${prevLabel}`} />
        </div>
      </section>

      {/* 4. Lojas + quando a cidade pede */}
      <div className="dz-grid-2">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Ranking das lojas</h2><Link className="muted" href="/cidade/lojas">Ver todas</Link></div>
          {m.stores.length === 0 ? <Empty>Sem vendas no período. Quando as lojas venderem, o ranking aparece aqui.</Empty> : (
            <table className="dz-rank">
              <thead><tr><th /><th>Loja</th><th className="r">Vendido</th><th className="r hide-sm">Pedidos</th><th className="r hide-sm">Nota</th><th className="r">vs. antes</th></tr></thead>
              <tbody>
                {m.stores.map((s, k) => (
                  <tr key={s.name}>
                    <td><span className="dz-rank-pos">{k + 1}</span></td>
                    <td><span className="dz-rank-name">{s.name}</span>
                      {s.cancelled ? <span className="dz-warn-txt dz-rank-sub">{plural(s.cancelled, "cancelado", "cancelados")}</span> : null}
                      <div className="dz-share"><span style={{ width: `${storeTotal ? Math.max(2, (s.cents / storeTotal) * 100) : 0}%` }} /></div></td>
                    <td className="r"><strong>{brl(s.cents)}</strong><br /><span className="muted fs-xs">{storeTotal ? Math.round((s.cents / storeTotal) * 100) : 0}% da cidade</span></td>
                    <td className="r hide-sm">{count(s.orders)}</td>
                    <td className="r hide-sm">{s.rating != null ? <><Ico name="estrela" size={13} className="dz-star" /> {String(s.rating).replace(".", ",")}</> : <span className="muted">—</span>}</td>
                    <td className="r"><Trend cur={s.cents} prev={s.prev_cents} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Quando a cidade pede</h2><span className="muted">últimas 4 semanas</span></div>
          {peak ? <p className="m-0 fs-sm">O horário mais forte é <strong>{WEEKDAYS_MON_LONG[peak.day]} às {peak.hour}h</strong>. Bom horário para ter mais entregadores e lojas abertas.</p> : null}
          <Heatmap heat={m.heat} days={WEEKDAYS_MON} fromHour={8} toHour={23} />
          <div className="dz-heat-scale">menos {[0.16, 0.4, 0.65, 1].map((k) => <i key={k} style={{ ["--k" as string]: k }} />)} mais</div>
        </section>
      </div>

      {/* 5. Saúde + avaliações */}
      <div className="dz-grid-2">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Saúde da operação</h2><Link className="muted" href="/cidade/saude">Detalhes</Link></div>
          <div className="dz-meters">
            <Meter label="Tempo médio de entrega" value={d.avg_delivery_min} text={minutes(d.avg_delivery_min)} goal={40} goalText="até 40 min" max={80} />
            <Meter label="Loja aceita o pedido em" value={d.avg_accept_min} text={minutes(d.avg_accept_min)} goal={3} goalText="até 3 min" max={8} />
            <Meter label="Pedidos cancelados" value={d.orders + d.cancelled ? cancelRate : null} text={`${cancelRate}%`} goal={5} goalText="até 5%" max={15} />
          </div>
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Avaliações</h2><Link className="muted" href="/cidade/avaliacoes">Ver todas</Link></div>
          {m.rating.count ? (
            <dl className="dz-facts">
              <div><dt>Nota das lojas</dt><dd><Ico name="estrela" size={15} className="dz-star" /> {String(m.rating.avg ?? 0).replace(".", ",")}<small>{plural(m.rating.count, "avaliação", "avaliações")}</small></dd></div>
              <div><dt>Nota dos entregadores</dt><dd>{m.rating.partner_avg != null ? String(m.rating.partner_avg).replace(".", ",") : "—"}</dd></div>
              <div><dt>Notas 1 ou 2</dt><dd className={m.rating.low ? "t-bad" : ""}>{count(m.rating.low)}</dd></div>
            </dl>
          ) : <Empty>Sem avaliações no período. O cliente avalia depois que o pedido chega.</Empty>}
        </section>
      </div>

      {/* 6. O resto do período, uma aba por vez */}
      <section className="card dz-card">
        <div className="dz-card-head dz-more-head"><h2>Mais do período</h2>
          <div className="seg" role="tablist" aria-label="Mais do período">
            {MORE.map(([k, label]) => <button key={k} role="tab" aria-selected={more === k} className={more === k ? "on" : ""} onClick={() => setMore(k)}>{label}</button>)}
          </div>
        </div>
        {more === "bairros" ? (m.neighborhoods.length === 0 ? <Empty>Sem entregas no período.</Empty> : (
          <ul className="dz-bars">
            {m.neighborhoods.map((n) => (
              <li key={n.name ?? "-"}><span>{n.name ?? "Sem bairro"}</span>
                <span className="dz-bars-val">{plural(n.orders, "pedido", "pedidos")}<Trend cur={n.orders} prev={n.prev_orders} /></span>
                <div className="dz-share"><span style={{ width: `${(n.orders / hoodMax) * 100}%` }} /></div></li>
            ))}
          </ul>
        )) : null}
        {more === "produtos" ? (m.products.length === 0 ? <Empty>Sem vendas no período.</Empty> : (
          <ul className="dz-bars">
            {m.products.map((p) => (
              <li key={`${p.store}-${p.name}`}><span><strong>{p.name}</strong> <span className="sub">· {p.store}</span></span>
                <span className="dz-bars-val">{count(p.qty)}× <span className="sub">{brl(p.cents)}</span></span>
                <div className="dz-share"><span style={{ width: `${(p.qty / prodMax) * 100}%` }} /></div></li>
            ))}
          </ul>
        )) : null}
        {more === "clientes" ? (
          <div className="dz-more-2">
            <dl className="dz-facts">
              <div><dt>Compraram no período</dt><dd>{count(m.customers.total)}<Trend cur={m.customers.total} prev={m.customers.prev_total} /></dd></div>
              <div><dt>Primeira compra</dt><dd>{count(m.customers.new)}</dd></div>
              <div><dt>Voltaram a pedir</dt><dd>{count(returning)}</dd></div>
            </dl>
            <StackBar format={(n) => plural(n, "cliente", "clientes")} parts={[{ label: "Novos", value: m.customers.new, color: "var(--dz-c2)" }, { label: "Voltaram", value: returning, color: "var(--accent)" }]} />
          </div>
        ) : null}
        {more === "pagamento" ? (
          <div className="dz-more-2">
            <StackBar format={brl} parts={PAY.map(([k, label, color]) => ({ label, value: m.payments[k]?.cents ?? 0, color }))} />
            <p className="muted m-0 fs-sm">{fromApp + launched ? `${Math.round((fromApp / (fromApp + launched)) * 100)}% dos pedidos vieram pelo app.` : ""}
              {launched ? ` ${plural(launched, "pedido lançado", "pedidos lançados")} pela central ou pela loja.` : ""}</p>
          </div>
        ) : null}
        {more === "cancelamentos" ? (m.cancel_reasons.length === 0 ? <Empty>Nenhum cancelamento no período.</Empty> : (
          <>
            <p className="muted m-0 fs-sm">{plural(d.cancelled, "pedido cancelado", "pedidos cancelados")} · {brl(d.cancelled_cents)}
              {d.top_canceller ? <> · loja que mais cancelou: <strong className="t-text">{d.top_canceller.name}</strong> ({brl(d.top_canceller.cents)})</> : null}</p>
            <ul className="dz-bars">
              {m.cancel_reasons.map((r) => (
                <li key={r.reason}><span>{r.reason}</span><span className="dz-bars-val">{count(r.orders)}</span>
                  <div className="dz-share bad"><span style={{ width: `${(r.orders / Math.max(1, d.cancelled)) * 100}%` }} /></div></li>
              ))}
            </ul>
          </>
        )) : null}
      </section>

      <WeekAiCard cityId={city.id} />
    </div>
  );
}

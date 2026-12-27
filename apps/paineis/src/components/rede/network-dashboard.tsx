"use client";
import { elapsedText } from "@app/shared";

// Topo da "Visão geral" do painel da rede. 27/12 (auditoria): "Agora" em quadros, as cidades lado a lado
// logo abaixo (é o que faz a cara de rede), depois o gráfico; sem capa com degradê e sem mini gráficos.
// Versão de 22/12:
// faixa "agora" ao vivo, indicadores que viram gráfico (30 dias × 30 dias antes), cidades lado a lado,
// lojas que mais vendem na rede, mapa de calor e a saúde da rede com meta.
import { everyWhileVisible } from "@/lib/poll";
import { Empty } from "@/components/ui";
import { WeekAiCard } from "@/components/cidade/week-ai";
import "../cidade/dashboard.css";
import { useEffect, useState } from "react";
import { WEEKDAYS_MON, WEEKDAYS_MON_LONG, dashPointLabel, heatPeak, plural, type DashPoint } from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { CountUp, Ico } from "@/components/viz";
import { Heatmap, LiveStrip, Meter, Trend, TrendChart } from "../cidade/dash-viz";

type More = {
  series: DashPoint[]; heat: number[][];
  totals: { sold: number; orders: number; commission: number; cancelled: number; prev_sold: number; prev_orders: number; prev_commission: number };
  cities: { id: string; name: string; state: string; status: string; cents: number; prev_cents: number; orders: number; cancelled: number; rating: number | null }[];
  stores: { name: string; city: string; cents: number; orders: number; prev_cents: number }[];
  live: { na_loja: number; preparando: number; prontos: number; a_caminho: number; oldest_min: number | null };
};
export type NetIndicators = {
  cities: Record<string, number>; stores: Record<string, number>; partners: Record<string, number>;
  orders_today: number; orders_yesterday_same_time: number; sold_today_cents: number; sold_yesterday_same_time_cents: number;
  cancelled_month: number; cancelled_prev_month: number; orders_month: number; avg_delivery_min: number | null; avg_delivery_prev_min: number | null;
  rating: number | null; reviews: number;
};
type Metric = "sold" | "commission" | "orders" | "ticket";

const STAGES = [["na_loja", "Esperando a loja"], ["preparando", "Preparando"], ["prontos", "Prontos"], ["a_caminho", "A caminho"]] as const;
const STATUS: Record<string, string> = { ativa: "Ativa", implantacao: "Em implantação", pausada: "Pausada" };
const count = (n: number) => n.toLocaleString("pt-BR");

export function NetworkDashboard({ i, brl, onOpenCity, urgent }: { i: NetIndicators; brl: (c: number) => string; onOpenCity: (id: string) => void; urgent: number }) {
  const [m, setM] = useState<More | null>(null);
  const [metric, setMetric] = useState<Metric>("sold");

  useEffect(() => {
    let active = true;
    const load = () => getSupabase().rpc("network_dashboard_more").then(({ data }) => { if (active && data) setM(data as unknown as More); });
    load();
    const stopPoll = everyWhileVisible(load, 60_000);
    return () => { active = false; stopPoll(); };
  }, []);

  const open = m ? m.live.na_loja + m.live.preparando + m.live.prontos + m.live.a_caminho : 0;
  const noPartner = (i.partners.online ?? 0) === 0 && (i.stores.aberta_agora ?? 0) > 0;
  const cancelRate = i.orders_month + i.cancelled_month ? Math.round((i.cancelled_month / (i.orders_month + i.cancelled_month)) * 100) : null;

  return (
    <div className="dz mt-4">
      <LiveStrip label="Agora na rede" note="todas as cidades · atualiza a cada minuto" cells={[
        { label: "Vendido hoje", value: <CountUp value={i.sold_today_cents} format={brl} />,
          sub: <>{plural(i.orders_today, "pedido", "pedidos")} · ontem até agora {brl(i.sold_yesterday_same_time_cents)} <Trend cur={i.sold_today_cents} prev={i.sold_yesterday_same_time_cents} /></> },
        { label: "Em andamento", value: m ? open : "–", tone: m?.live.oldest_min != null && open && m.live.oldest_min > 40 ? "bad" : undefined,
          sub: m && open ? `${m.live.oldest_min != null ? `mais antigo há ${elapsedText(m.live.oldest_min)} · ` : ""}${STAGES.filter(([k]) => m.live[k]).map(([k, label]) => `${m.live[k]} ${label.toLowerCase()}`).join(" · ")}` : "nenhum pedido aberto" },
        { label: "Lojas abertas", value: <>{i.stores.aberta_agora ?? 0}<em> de {i.stores.ativa ?? 0}</em></>,
          sub: <>{plural(i.cities.ativa ?? 0, "cidade ativa", "cidades ativas")}{i.cities.implantacao ? ` · ${i.cities.implantacao} em implantação` : ""}</> },
        { label: "Entregadores online", value: <>{i.partners.online ?? 0}<em> de {i.partners.aprovado ?? 0}</em></>, tone: noPartner ? "bad" : undefined,
          sub: noPartner ? "lojas abertas sem entregador" : urgent ? `${urgent} ${urgent === 1 ? "alerta pede" : "alertas pedem"} ação agora` : undefined },
      ]} />

      {m ? <Body m={m} metric={metric} setMetric={setMetric} brl={brl} onOpenCity={onOpenCity} i={i} cancelRate={cancelRate} /> : <div className="dz-skel" style={{ height: 420 }} />}
    </div>
  );
}

function Body({ m, metric, setMetric, brl, onOpenCity, i, cancelRate }: {
  m: More; metric: Metric; setMetric: (k: Metric) => void; brl: (c: number) => string; onOpenCity: (id: string) => void; i: NetIndicators; cancelRate: number | null;
}) {
  const t = m.totals;
  const ticket = t.orders ? Math.round(t.sold / t.orders) : 0, ticketPrev = t.prev_orders ? Math.round(t.prev_sold / t.prev_orders) : 0;
  const tabs: { k: Metric; label: string; value: number; prev: number; fmt: (n: number) => string }[] = [
    { k: "sold", label: "Vendido na rede", value: t.sold, prev: t.prev_sold, fmt: brl },
    { k: "commission", label: "Receita da rede", value: t.commission, prev: t.prev_commission, fmt: brl },
    { k: "orders", label: "Pedidos", value: t.orders, prev: t.prev_orders, fmt: count },
    { k: "ticket", label: "Ticket médio", value: ticket, prev: ticketPrev, fmt: brl },
  ];
  const tab = tabs.find((x) => x.k === metric)!;
  const pick = (p: DashPoint, prev: boolean) => {
    const sold = prev ? p.prev_sold : p.sold, orders = prev ? p.prev_orders : p.orders, comm = prev ? p.prev_commission : p.commission;
    return metric === "sold" ? sold : metric === "commission" ? comm : metric === "orders" ? orders : orders ? Math.round(sold / orders) : 0;
  };
  const points = m.series.map((p) => { const l = dashPointLabel(p.at, "mes"); return { key: p.at, axis: l.axis, tip: l.tip, value: pick(p, false), prev: pick(p, true) }; });
  const total = m.cities.reduce((s, c) => s + c.cents, 0);
  const storeMax = Math.max(1, ...m.stores.map((s) => s.cents));
  const peak = heatPeak(m.heat);

  return (
    <>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Cidades lado a lado</h2><span className="muted">últimos 30 dias · clique numa cidade para abrir</span></div>
          <table className="dz-rank">
            <thead><tr><th /><th>Cidade</th><th className="r">Vendido</th><th className="r hide-sm">Pedidos</th><th className="r hide-sm">Cancel.</th><th className="r hide-sm">Nota</th><th className="r">vs. antes</th></tr></thead>
            <tbody>
              {m.cities.map((c, k) => {
                const rate = c.orders + c.cancelled ? Math.round((c.cancelled / (c.orders + c.cancelled)) * 100) : null;
                return (
                  <tr key={c.id} onClick={() => onOpenCity(c.id)} style={{ cursor: "pointer" }}>
                    <td><span className="dz-rank-pos">{k + 1}</span></td>
                    <td><button className="linkbtn" style={{ color: "var(--text)" }} onClick={(e) => { e.stopPropagation(); onOpenCity(c.id); }}><span className="dz-rank-name">{c.name} · {c.state}</span></button>
                      <span className="dz-rank-sub">{STATUS[c.status] ?? c.status}</span>
                      <div className="dz-share"><span style={{ width: `${total ? Math.max(2, (c.cents / total) * 100) : 0}%` }} /></div></td>
                    <td className="r"><strong>{brl(c.cents)}</strong><br /><span className="muted fs-xs">{total ? Math.round((c.cents / total) * 100) : 0}% da rede</span></td>
                    <td className="r hide-sm">{count(c.orders)}</td>
                    <td className={`r hide-sm${rate != null && rate > 5 ? " dz-warn-txt" : ""}`}>{rate != null ? `${rate}%` : "—"}</td>
                    <td className="r hide-sm">{c.rating != null ? <><Ico name="estrela" size={13} className="dz-star" /> {String(c.rating).replace(".", ",")}</> : <span className="muted">—</span>}</td>
                    <td className="r"><Trend cur={c.cents} prev={c.prev_cents} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

      <section className="card dz-main">
        <div className="dz-tabs" role="tablist" aria-label="Indicador do gráfico">
          {tabs.map((x) => (
            <button key={x.k} role="tab" aria-selected={metric === x.k} className={`dz-tab${metric === x.k ? " on" : ""}`} onClick={() => setMetric(x.k)}>
              <span className="dz-tab-label">{x.label}</span>
              <span className="dz-tab-value"><CountUp value={x.value} format={x.fmt} /></span>
              <span className="dz-tab-sub">30 dias antes: {x.fmt(x.prev)} <Trend cur={x.value} prev={x.prev} /></span>
            </button>
          ))}
        </div>
        <div className="dz-main-body">
          <div className="dz-main-head"><h2>Últimos 30 dias, dia a dia</h2>
            <span className="dz-legend"><span><i className="dz-sw now" />Últimos 30 dias</span><span><i className="dz-sw prev" />30 dias antes</span></span></div>
          <TrendChart points={points} format={tab.fmt} prevLabel="30 dias antes" label="Últimos 30 dias da rede comparados com os 30 dias antes" />
        </div>
      </section>

      <div className="dz-grid-2">
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Lojas que mais vendem na rede</h2><span className="muted">últimos 30 dias</span></div>
          {m.stores.length === 0 ? <Empty>Sem vendas nos últimos 30 dias.</Empty> : (
            <ul className="dz-bars">
              {m.stores.map((s) => (
                <li key={`${s.city}-${s.name}`}><span><strong>{s.name}</strong> <span className="sub">· {s.city}</span></span>
                  <span className="dz-bars-val">{brl(s.cents)}<Trend cur={s.cents} prev={s.prev_cents} /></span>
                  <div className="dz-share"><span style={{ width: `${(s.cents / storeMax) * 100}%` }} /></div></li>
              ))}
            </ul>
          )}
        </section>
        <section className="card dz-card">
          <div className="dz-card-head"><h2>Saúde da rede</h2><span className="muted">este mês</span></div>
          <div className="dz-meters">
            <Meter label="Tempo médio de entrega" value={i.avg_delivery_min} text={i.avg_delivery_min != null ? `${i.avg_delivery_min} min` : "—"} goal={40} goalText="até 40 min" max={80} />
            <Meter label="Pedidos cancelados" value={cancelRate} text={cancelRate != null ? `${cancelRate}%` : "—"} goal={5} goalText="até 5%" max={15} />
          </div>
          <dl className="dz-facts dz-facts-2">
            <div><dt>Nota das lojas</dt><dd><Ico name="estrela" size={15} className="dz-star" /> {i.rating != null ? String(i.rating).replace(".", ",") : "—"}<small>{plural(i.reviews, "avaliação", "avaliações")}</small></dd></div>
            <div><dt>Cadastros esperando</dt><dd>{(i.stores.em_analise ?? 0) + (i.partners.em_analise ?? 0)}<small>{i.stores.em_analise ?? 0} de loja e {i.partners.em_analise ?? 0} de entregador</small></dd></div>
          </dl>
        </section>
      </div>

      {/* Mapa de calor na largura toda; o resumo da IA vem embaixo, numa faixa (lado a lado sobrava meio bloco vazio) */}
      <div className="dz dz-stack">
        <section className="card dz-card dz-heat-wide">
          <div className="dz-card-head"><h2>Quando a rede vende</h2><span className="muted">últimas 4 semanas</span></div>
          {peak ? <p className="m-0 fs-sm">Horário mais forte: <strong>{WEEKDAYS_MON_LONG[peak.day]} às {peak.hour}h</strong>. Bom momento para campanhas.</p> : null}
          <Heatmap heat={m.heat} days={WEEKDAYS_MON} fromHour={8} toHour={23} />
        </section>
        <WeekAiCard />
      </div>
    </>
  );
}

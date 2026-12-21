"use client";

import { plural } from "@app/shared";

// Dashboard da cidade (protótipo 4-painel-cidade/Dashboard)
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { brl, useCity } from "./city-context";

type Dash = {
  sold_cents: number; sold_prev_cents: number; commission_cents: number; commission_prev_cents: number;
  orders: number; orders_prev: number; cancelled: number; cancelled_cents: number;
  top_canceller: { name: string; cents: number } | null;
  top_stores: { name: string; cents: number; orders: number }[];
  top_neighborhoods: { name: string | null; orders: number }[];
  by_hour: number[]; week: { this: number; last: number }[]; months: { this: number; last: number }[];
  avg_delivery_min: number | null; avg_accept_min: number | null;
  partners_online: number; partners_free: number; partners_total: number; stores_open: number; stores_total: number;
};
const PERIODS = [["hoje", "Hoje", "o mesmo dia da semana passada"], ["7d", "7 dias", "7 dias antes"], ["mes", "Mês", "mês passado"], ["ano", "12 meses", "12 meses antes"]] as const;
const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

function delta(cur: number, prev: number) {
  if (!prev) return cur ? { text: "novo", cls: "up" } : { text: "—", cls: "" };
  const p = Math.round(((cur - prev) / prev) * 100);
  return { text: `${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}%`, cls: p >= 0 ? "up" : "down" };
}

/** Barras lado a lado (atual em destaque, anterior em cinza) com o valor ao passar o mouse. */
function Bars({ data, labels, money = true, single = false }: { data: { this: number; last: number }[]; labels: string[]; money?: boolean; single?: boolean }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.this, single ? 0 : d.last]));
  const fmt = (v: number) => (money ? brl(v) : `${v} pedidos`);
  return (
    <div className="bars" role="img" aria-label="Gráfico de barras">
      {data.map((d, i) => (
        <div key={i} className="bar-group" title={`${labels[i]}: ${fmt(d.this)}${single ? "" : ` · anterior ${fmt(d.last)}`}`}>
          <div className="bar-pair">
            <span className="bar now" style={{ height: `${(d.this / max) * 100}%` }} />
            {single ? null : <span className="bar prev" style={{ height: `${(d.last / max) * 100}%` }} />}
          </div>
          <span className="bar-label">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export function DashboardPage() {
  const { city } = useCity();
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>("7d");
  const [d, setD] = useState<Dash | null>(null);

  useEffect(() => {
    let active = true;
    getSupabase().rpc("city_dashboard", { city: city.id, period }).then(({ data }) => { if (active) setD(data as unknown as Dash); });
    return () => { active = false; };
  }, [city.id, period]);

  if (!d) return <p className="muted">Carregando o dashboard…</p>;
  const ref = PERIODS.find((p) => p[0] === period)![2];
  const ticket = d.orders ? Math.round(d.sold_cents / d.orders) : 0;
  const ticketPrev = d.orders_prev ? Math.round(d.sold_prev_cents / d.orders_prev) : 0;
  const kpis = [
    ["Vendido na cidade", brl(d.sold_cents), delta(d.sold_cents, d.sold_prev_cents)],
    ["Sua comissão", brl(d.commission_cents), delta(d.commission_cents, d.commission_prev_cents)],
    ["Pedidos", String(d.orders), delta(d.orders, d.orders_prev)],
    ["Ticket médio", brl(ticket), delta(ticket, ticketPrev)],
  ] as const;
  const peak = d.by_hour.reduce((best, v, h) => (v > d.by_hour[best]! ? h : best), 0);
  const cancelRate = d.orders + d.cancelled ? Math.round((d.cancelled / (d.orders + d.cancelled)) * 100) : 0;
  const health = [
    ["Entrega média", d.avg_delivery_min != null ? `${d.avg_delivery_min} min` : "—", d.avg_delivery_min == null ? "" : d.avg_delivery_min <= 40 ? "ok" : "warn"],
    ["Loja aceita em", d.avg_accept_min != null ? `${String(d.avg_accept_min).replace(".", ",")} min` : "—", d.avg_accept_min == null ? "" : d.avg_accept_min <= 3 ? "ok" : "warn"],
    ["Cancelamentos", `${cancelRate}%`, cancelRate <= 5 ? "ok" : "warn"],
    ["Entregadores online agora", `${d.partners_online} de ${d.partners_total} (${d.partners_free} livres)`, d.partners_online > 0 ? "ok" : "warn"],
    ["Lojas abertas agora", `${d.stores_open} de ${d.stores_total}`, ""],
  ] as const;

  return (
    <>
      <div className="row">
        <div><p className="muted">{city.name} · todas as lojas · atualizado agora</p><h1 className="h1">Dashboard da cidade</h1></div>
        <div className="seg">
          {PERIODS.map(([k, label]) => <button key={k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{label}</button>)}
        </div>
      </div>

      <div className="kpis">
        {kpis.map(([label, value, dl]) => (
          <div key={label} className="card kpi"><p>{label}</p><strong>{value}</strong><p><span className={`delta ${dl.cls}`}>{dl.text}</span> vs. {ref}</p></div>
        ))}
      </div>

      <div className="dash-grid">
        <section className="card">
          <div className="row"><h2>Vendas por dia · esta semana × anterior</h2>
            <span className="legend"><i className="sw now" />Esta semana <i className="sw prev" />Semana anterior</span></div>
          <Bars data={d.week} labels={DAYS} />
        </section>
        <section className="card">
          <div className="row"><h2>Faturamento mês a mês</h2>
            <span className="legend"><i className="sw now" />Este ano <i className="sw prev" />Ano passado</span></div>
          <Bars data={d.months} labels={MONTHS} />
        </section>
        <section className="card">
          <h2>Lojas que mais venderam</h2>
          {d.top_stores.length === 0 ? <p>Sem vendas no período.</p> : null}
          <ol className="rank">
            {d.top_stores.map((s) => <li key={s.name}><span className="grow">{s.name}</span><strong>{brl(s.cents)}</strong><span className="muted">{plural(s.orders, "pedido", "pedidos")}</span></li>)}
          </ol>
        </section>
        <section className="card">
          <div className="row"><h2>Pedidos por horário</h2>{d.by_hour.some((v) => v) ? <span className="muted">Pico: {peak}h</span> : null}</div>
          <Bars data={d.by_hour.map((v) => ({ this: v, last: 0 }))} labels={d.by_hour.map((_, h) => (h % 3 === 0 ? `${h}h` : ""))} money={false} single />
          <p>Cancelados no período: {d.cancelled} ({brl(d.cancelled_cents)}){d.top_canceller ? ` · mais cancela: ${d.top_canceller.name} (${brl(d.top_canceller.cents)})` : ""}</p>
        </section>
        <section className="card">
          <h2>Bairros que mais pedem</h2>
          {d.top_neighborhoods.length === 0 ? <p>Sem entregas no período.</p> : null}
          <ol className="rank">
            {d.top_neighborhoods.map((n) => <li key={n.name ?? "-"}><span className="grow">{n.name ?? "Sem bairro"}</span><strong>{plural(n.orders, "pedido", "pedidos")}</strong></li>)}
          </ol>
        </section>
        <section className="card">
          <h2>Saúde da operação</h2>
          <ul className="health">
            {health.map(([label, value, st]) => (
              <li key={label}><span className="grow">{label}</span><strong>{value}</strong>{st ? <span className={`sla ${st}`}>{st === "ok" ? "bom" : "atenção"}</span> : null}</li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

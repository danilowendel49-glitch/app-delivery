"use client";

// Ranking das cidades (Danilo, 22/12: "qual cidade mais está vendendo"). As cidades lado a lado num período,
// com o período anterior para comparar, nota de saúde de 0 a 100, meta do mês e passos para abrir.
import { Loading } from "@/components/ui";
import {
  CITY_PERIODS, cancelPct, checklistProgress, cityHealth, cityPeriodRange, goalPace, growthPct, ordersPerThousand, repeatPct,
  type CityPeriod, type CityTone,
} from "@app/shared";
import { useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Stat } from "@/components/viz";
import { StarIco } from "@/components/viz";

export type CompareCity = {
  id: string; name: string; state: string; status: string; population: number | null; blocked: boolean; blocked_reason: string | null;
  orders: number; prev_orders: number; sold_cents: number; prev_sold_cents: number; commission_cents: number;
  cancelled: number; prev_cancelled: number; customers: number; prev_customers: number; repeat_customers: number; new_customers: number;
  avg_delivery_min: number | null; rating: number | null; stores_active: number; partners_approved: number;
  goal_month_cents: number | null; sold_month_cents: number; royalties_overdue_cents: number; royalties_open_cents: number;
  first_order_at: string | null; checklist_done: number; checklist_total: number;
};
type Compare = { from: string; to: string; days: number; cities: CompareCity[] };

const SORTS = [
  ["sold", "Faturamento"], ["growth", "Crescimento"], ["orders", "Pedidos"], ["ticket", "Ticket médio"], ["density", "Pedidos por mil habitantes"],
  ["score", "Saúde"], ["rating", "Nota"], ["cancel", "Menos cancelamento"], ["repeat", "Clientes que voltam"],
] as const;
type Sort = (typeof SORTS)[number][0];

const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const TONE: Record<CityTone, { tone: "ok" | "warn" | "bad" | "off" }> = {
  ok: { tone: "ok" }, warn: { tone: "warn" }, bad: { tone: "bad" },
};
const dayBr = (iso: string) => iso.split("-").reverse().join("/");

export function enrich(c: CompareCity, days: number, today = new Date()) {
  const goal = goalPace(c.sold_month_cents, c.goal_month_cents, today);
  const health = cityHealth(c, goal ? { pace: goal.pace } : undefined);
  return {
    ...c, goal, health,
    growth: growthPct(c.sold_cents, c.prev_sold_cents),
    ticket: c.orders ? Math.round(c.sold_cents / c.orders) : 0,
    density: ordersPerThousand(c.orders, c.population, days),
    cancel: cancelPct(c),
    repeat: repeatPct(c),
    setup: checklistProgress(Array.from({ length: c.checklist_total }, (_, n) => ({ done: n < c.checklist_done }))),
  };
}
type Row = ReturnType<typeof enrich>;

const sortValue = (r: Row, s: Sort): number => {
  switch (s) {
    case "sold": return r.sold_cents;
    case "growth": return r.growth ?? -Infinity;
    case "orders": return r.orders;
    case "ticket": return r.ticket;
    case "density": return r.density ?? -Infinity;
    case "score": return r.health.score ?? -Infinity;
    case "rating": return r.rating ?? -Infinity;
    case "cancel": return r.orders ? -r.cancel : -Infinity;
    case "repeat": return r.customers ? r.repeat : -Infinity;
  }
};

function Delta({ cur, prev, goodDown = false }: { cur: number; prev: number; goodDown?: boolean }) {
  const g = growthPct(cur, prev);
  if (g == null) return <span className="muted small-up">{cur ? "novo" : "—"}</span>;
  const good = goodDown ? g <= 0 : g >= 0;
  return <span className={`pill-delta ${g === 0 ? "" : good ? "up" : "down"}`}>{g > 0 ? "+" : g < 0 ? "−" : ""}{Math.abs(g)}%</span>;
}

export function NetworkRanking({ onOpen, version }: { onOpen: (cityId: string) => void; version: number }) {
  const [period, setPeriod] = useState<CityPeriod>("30d");
  const [sort, setSort] = useState<Sort>("sold");
  const [data, setData] = useState<Compare | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const r = cityPeriodRange(period, new Date());
    getSupabase().rpc("network_compare", { from_day: r.from, to_day: r.to }).then(({ data: d, error: e }) => {
      if (e) setError(e.message); else { setData(d as unknown as Compare); setError(null); }
    });
  }, [period, version]);

  const rows = useMemo(() => {
    if (!data) return [];
    return data.cities.map((c) => enrich(c, data.days)).sort((a, b) => sortValue(b, sort) - sortValue(a, sort) || a.name.localeCompare(b.name, "pt-BR"));
  }, [data, sort]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <Loading kind="page" label="Carregando o ranking…" />;

  const live = rows.filter((r) => r.orders > 0);
  const best = (f: (r: Row) => number | null, list = live) =>
    list.reduce<Row | null>((top, r) => { const v = f(r); return v != null && (top == null || v > (f(top) ?? -Infinity)) ? r : top; }, null);
  const topSold = best((r) => r.sold_cents);
  const topGrowth = best((r) => (r.prev_sold_cents ? r.growth : null));
  const topDensity = best((r) => r.density);
  const worst = live.filter((r) => r.health.score != null).sort((a, b) => (a.health.score ?? 0) - (b.health.score ?? 0))[0];
  const idle = rows.find((r) => r.status === "ativa" && r.orders === 0);
  const attention = worst && worst.health.tone === "bad" ? "worst" : idle ? "idle" : worst && worst.health.tone === "warn" ? "worst" : null;
  const total = live.reduce((t, r) => t + r.sold_cents, 0);
  const totalPrev = rows.reduce((t, r) => t + r.prev_sold_cents, 0);

  return (
    <>
      <div className="row mt-16 fw gap-12">
        <div className="seg seg-scroll" role="tablist" aria-label="Período">
          {CITY_PERIODS.map(([k, label]) => <button key={k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{label}</button>)}
        </div>
        <label className="row-left gap-8">
          <span className="muted">Ordenar por</span>
          <select className="input" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Ordenar o ranking por">
            {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
      </div>
      <p className="muted small-up mt-8">
        De {dayBr(data.from)} a {dayBr(data.to)} ({data.days} dias), comparando com os {data.days} dias antes. Rede inteira no período: <strong>{brl(total)}</strong>{" "}
        <Delta cur={total} prev={totalPrev} />
      </p>

      <div className="stats">
        <Stat icon="estrela" tone="gold" label="Mais vendeu" text={topSold ? topSold.name : "—"} sub={topSold ? `${brl(topSold.sold_cents)} · ${Math.round((topSold.sold_cents / (total || 1)) * 100)}% da rede` : "Sem vendas no período"} />
        <Stat icon="pedidos" tone="green" label="Mais cresceu" text={topGrowth ? topGrowth.name : "—"} sub={topGrowth?.growth != null ? `vendas ${topGrowth.growth >= 0 ? "+" : ""}${topGrowth.growth}% contra o período anterior` : "Precisa de vendas nos dois períodos"} />
        <Stat icon="cidades" label="Mais pedidos por habitante" text={topDensity ? topDensity.name : "—"} sub={topDensity?.density != null ? `${String(topDensity.density).replace(".", ",")} pedidos por mil habitantes em 30 dias` : "Preencha a população na ficha da cidade"} />
        {attention === "idle" && idle ? <Stat icon="alerta" label="Pede mais atenção" text={idle.name} sub="Cidade aberta e sem nenhum pedido no período" />
          : attention && worst ? <Stat icon="alerta" tone={worst.health.tone === "bad" ? "danger" : "plain"} label="Pede mais atenção" text={worst.name}
              sub={`saúde ${worst.health.score}/100${worst.health.reasons[0] ? ` · ${worst.health.reasons[0]}` : ""}`} />
          : <Stat icon="alerta" label="Pede mais atenção" text="Nenhuma" sub={worst ? `A menor nota de saúde é ${worst.name}, com ${worst.health.score}` : "A nota aparece com 10 pedidos ou mais no período"} />}
      </div>

      <div className="table-wrap">
      <table className="table rank-table" aria-label="Ranking das cidades">
        <thead><tr>
          <th>Cidade</th><th>Faturamento</th><th>Pedidos</th>
          <th>Clientes</th><th>Cancel.</th><th>Entrega e nota</th><th>Saúde</th><th>Meta do mês</th><th>Implantação</th>
        </tr></thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={r.id}>
              <td>
                <div className="rank-city">
                  <strong className="rank-pos">{n < 3 && sortValue(r, sort) > -Infinity && r.orders ? <span className={`medal m${n + 1}`}>{n + 1}º</span> : `${n + 1}º`}</strong>
                  <button className="linkbtn" style={{ whiteSpace: "nowrap", textAlign: "left" }} onClick={() => onOpen(r.id)}><strong>{r.name}</strong></button>
                </div>
                {r.blocked ? <div><span className="tag" data-tone="bad">{r.blocked_reason === "royalties" ? "Travada: royalties" : "Travada pela rede"}</span></div>
                  : r.royalties_open_cents ? <div className="muted small-up nowrap">deve {brl(r.royalties_open_cents)}</div> : null}
              </td>
              <td><div className="rank-cell"><strong>{brl(r.sold_cents)}</strong><Delta cur={r.sold_cents} prev={r.prev_sold_cents} /></div></td>
              <td><div className="rank-cell"><span>{r.orders} <Delta cur={r.orders} prev={r.prev_orders} /></span>{r.orders ? <span className="small-up">ticket {brl(r.ticket)}</span> : null}{r.density != null ? <span className="small-up">{String(r.density).replace(".", ",")} por mil hab.</span> : null}</div></td>
              <td><div className="rank-cell"><span>{r.customers}</span>{r.customers ? <><span className="small-up">{r.new_customers} na 1ª compra</span><span className="small-up">{r.repeat}% voltaram</span></> : null}</div></td>
              <td className="nowrap">{r.orders || r.cancelled ? `${String(r.cancel).replace(".", ",")}%` : "—"}</td>
              <td className="nowrap">{r.avg_delivery_min != null ? `${r.avg_delivery_min} min` : "—"}<div className="muted small-up">{r.rating != null ? <><StarIco size={12} /> {String(r.rating).replace(".", ",")}</> : "sem nota"}</div></td>
              <td title={r.health.reasons.join("\n")}>
                {r.health.score != null && r.health.tone
                  ? <span className="tag nowrap" data-tone={TONE[r.health.tone].tone}>{r.health.score} · {r.health.label}</span>
                  : <span className="muted small-up">{r.health.label}</span>}
                {r.health.reasons[0] ? <div className="muted small-up" style={{ maxWidth: 170, minWidth: 112 }}>{r.health.reasons[0]}</div> : null}
              </td>
              <td style={{ minWidth: 96 }}>
                {r.goal ? (
                  <>
                    <div className="share" aria-label={`${r.goal.pct}% da meta`}><i style={{ width: `${Math.min(100, Math.max(2, r.goal.pct))}%`, background: r.goal.pace >= 100 ? "var(--ok)" : r.goal.pace >= 80 ? "var(--warn)" : "var(--bad)" }} /></div>
                    <span className="muted small-up">{r.goal.pct}% · fecha em {brl(r.goal.projected_cents)}</span>
                  </>
                ) : <button className="linkbtn small-up" onClick={() => onOpen(r.id)}>definir meta</button>}
              </td>
              <td style={{ minWidth: 84 }}><span className="muted small-up nowrap">{r.checklist_done} de {r.checklist_total} passos</span>
                <div className="share"><i style={{ width: `${Math.max(2, r.setup)}%` }} /></div></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="muted small-up mt-8">
        Saúde: nota de 0 a 100 com cancelamento, tempo de entrega, nota dos clientes, clientes que voltam, crescimento e meta. Passe o mouse na nota para ver o que tirou ponto.
        “Deve” é a soma dos royalties e da mensalidade de suporte ainda em aberto. Pedidos por mil habitantes deixa comparar cidade pequena com cidade grande.
      </p>
    </>
  );
}

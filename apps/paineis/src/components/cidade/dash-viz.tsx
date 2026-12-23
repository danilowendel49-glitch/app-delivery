"use client";

// Peças do dashboard da cidade: gráfico principal (atual × anterior pontilhado, como no Stripe),
// mapa de calor dia × hora, barra empilhada, medidor com meta e esqueleto de carregamento.
import { useId } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { dashTrend } from "@app/shared";

/** Pílula de variação contra o período anterior (▲ verde, ▼ vermelho). `goodDown` para tempo e cancelamento. */
export function Trend({ cur, prev, goodDown = false }: { cur: number; prev: number; goodDown?: boolean }) {
  const t = dashTrend(cur, prev);
  if (t.dir === "none") return null;
  const cls = goodDown && (t.dir === "up" || t.dir === "down") ? (t.dir === "up" ? "down" : "up") : t.dir;
  return <em className={`dz-pct ${cls}`}>{t.dir === "up" ? "▲ " : t.dir === "down" ? "▼ " : ""}{t.text}</em>;
}

export type TrendPoint = { key: string; axis: string; tip: string; value: number | null; prev: number };

function TrendTip({ active, payload, format, prevLabel }: { active?: boolean; payload?: { payload: TrendPoint }[]; format: (n: number) => string; prevLabel: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const t = p.value != null ? dashTrend(p.value, p.prev) : null;
  return (
    <div className="dz-tip">
      <span className="dz-tip-when">{p.tip}</span>
      <span className="dz-tip-row"><i className="dz-sw now" />{p.value != null ? format(p.value) : "ainda não chegou"}
        {t && t.dir !== "none" ? <em className={`dz-pct ${t.dir}`}>{t.text}</em> : null}</span>
      <span className="dz-tip-row muted"><i className="dz-sw prev" />{prevLabel}: {format(p.prev)}</span>
    </div>
  );
}

/** Arredonda o topo do gráfico para um número "redondo" (1, 2, 2,5, 5 ou 10 × potência de 10). */
export function niceMax(v: number) {
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / mag;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return n * mag;
}

/** Gráfico principal: área com degradê para o período atual e linha pontilhada para o anterior. */
export function TrendChart({ points, format, prevLabel, height = 260, label }: {
  points: TrendPoint[]; format: (n: number) => string; prevLabel: string; height?: number; label: string;
}) {
  const id = useId().replace(/:/g, "");
  const top = niceMax(Math.max(1, ...points.map((p) => Math.max(p.value ?? 0, p.prev))));
  const ticks = [0, top / 2, top];
  return (
    <div className="dz-trend" style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={points} margin={{ top: 16, right: 6, left: 6, bottom: 0 }}>
          <defs>
            <linearGradient id={`t${id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="2 6" className="rgrid" />
          <XAxis dataKey="axis" tickLine={false} axisLine={false} minTickGap={18} interval="preserveStartEnd" tick={{ fontSize: 11, fill: "var(--muted)" }} />
          <YAxis width={64} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted)" }} ticks={ticks}
            tickFormatter={(v: number) => format(Math.round(v)).replace(",00", "")} domain={[0, top]} />
          <Tooltip content={<TrendTip format={format} prevLabel={prevLabel} />} cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3", opacity: 0.5 }} />
          <Line type="monotone" dataKey="prev" stroke="var(--muted)" strokeOpacity={0.55} strokeWidth={1.8} strokeDasharray="4 4" dot={false}
            activeDot={{ r: 4, fill: "var(--muted)", stroke: "var(--surface)", strokeWidth: 2 }} animationDuration={700} />
          <Area type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.6} fill={`url(#t${id})`} connectNulls={false}
            activeDot={{ r: 6, stroke: "var(--surface)", strokeWidth: 3, fill: "var(--accent)" }} animationDuration={1000} animationEasing="ease-out" />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Mapa de calor: 7 linhas (segunda a domingo) × horas. Mais escuro = mais pedidos. */
export function Heatmap({ heat, days, fromHour = 0, toHour = 23 }: { heat: number[][]; days: string[]; fromHour?: number; toHour?: number }) {
  const hours = Array.from({ length: toHour - fromHour + 1 }, (_, k) => fromHour + k);
  const max = Math.max(1, ...heat.flat());
  return (
    <div className="dz-heat" style={{ gridTemplateColumns: `34px repeat(${hours.length}, minmax(0, 1fr))` }} role="table" aria-label="Pedidos por dia da semana e hora">
      {days.map((d, di) => (
        <div key={d} className="dz-heat-row" role="row" style={{ display: "contents" }}>
          <span className="dz-heat-day" role="rowheader">{d}</span>
          {hours.map((h) => {
            const v = heat[di]?.[h] ?? 0;
            const k = v / max;
            return (
              <span key={h} role="cell" className={`dz-cell${v ? "" : " zero"}`} title={`${d} às ${h}h: ${v} ${v === 1 ? "pedido" : "pedidos"}`}
                style={{ ["--k" as string]: v ? (0.16 + k * 0.84).toFixed(2) : 0, animationDelay: `${(di * 18 + (h - fromHour) * 9)}ms` }} />
            );
          })}
        </div>
      ))}
      <span />
      {hours.map((h) => <span key={h} className="dz-heat-hour">{h % 3 === 0 ? `${h}h` : ""}</span>)}
    </div>
  );
}

/** Barra única dividida em partes coloridas, com legenda embaixo. */
export function StackBar({ parts, format }: { parts: { label: string; value: number; color: string }[]; format: (n: number) => string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <p className="muted">Sem dados no período.</p>;
  return (
    <div className="dz-stack">
      <div className="dz-stack-bar">
        {parts.filter((p) => p.value > 0).map((p) => <span key={p.label} style={{ flexGrow: p.value, background: p.color }} title={`${p.label}: ${format(p.value)}`} />)}
      </div>
      <ul className="dz-stack-legend">
        {parts.map((p) => (
          <li key={p.label}><i style={{ background: p.color }} /><span className="grow">{p.label}</span>
            <strong>{Math.round((p.value / total) * 100)}%</strong><span className="muted">{format(p.value)}</span></li>
        ))}
      </ul>
    </div>
  );
}

/** Medidor: valor contra a meta. `lowerIsBetter` para tempo e cancelamento. */
export function Meter({ label, value, text, goal, goalText, max }: { label: string; value: number | null; text: string; goal: number; goalText: string; max: number }) {
  const st = value == null ? "none" : value <= goal ? "ok" : value <= goal * 1.5 ? "warn" : "bad";
  const pct = value == null ? 0 : Math.min(100, (value / max) * 100);
  return (
    <div className={`dz-meter ${st}`}>
      <div className="dz-meter-head"><span>{label}</span><strong>{text}</strong></div>
      <div className="dz-meter-track"><span className="dz-meter-fill" style={{ width: `${pct}%` }} /><i className="dz-meter-goal" style={{ left: `${Math.min(100, (goal / max) * 100)}%` }} /></div>
      <p className="dz-meter-sub">{st === "none" ? "Sem dados no período" : st === "ok" ? `Dentro da meta (${goalText})` : `Acima da meta (${goalText})`}</p>
    </div>
  );
}

/** Esqueleto enquanto os números chegam (no lugar de "Carregando…"). */
export function DashSkeleton() {
  return (
    <div className="dz" aria-busy="true" aria-label="Carregando o dashboard">
      <div className="dz-skel" style={{ height: 150, borderRadius: 24 }} />
      <div className="dz-skel" style={{ height: 420, borderRadius: 24 }} />
      <div className="dz-grid-4">{[0, 1, 2, 3].map((k) => <div key={k} className="dz-skel" style={{ height: 130 }} />)}</div>
    </div>
  );
}

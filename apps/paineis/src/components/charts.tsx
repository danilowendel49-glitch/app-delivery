"use client";

// Gráficos com a biblioteca recharts, separados de viz.tsx (27/12) para que as telas sem gráfico não
// baixem a biblioteca (cerca de 124 KB). Quem usa: Relatórios, Números da loja e Visão geral da rede.
import { useId } from "react";
import { Area, AreaChart as RArea, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Dica do gráfico: cartão escuro com o valor e o dia. */
function Tip({ active, payload, format, prevLabel = "Antes" }: { active?: boolean; payload?: { payload: ChartPoint; value: number; dataKey: string }[]; format: (n: number) => string; prevLabel?: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <div className="chart-tip static">
      <span>{p.tip ?? p.label}</span>
      {payload.map((x) => <strong key={x.dataKey}>{x.dataKey === "prev" ? `${prevLabel}: ` : ""}{format(x.value)}</strong>)}
    </div>
  );
}

export type ChartPoint = { key: string; label: string; value: number; prev?: number; tip?: string };

/** Gráfico de área no estilo "brilhante": linha com brilho, degradê por baixo, grade pontilhada e dica ao passar o mouse ou o dedo. */
export function AreaChart({ points, format, height = 220, label }: { points: ChartPoint[]; format: (n: number) => string; height?: number; label: string }) {
  const id = useId().replace(/:/g, "");
  if (points.length === 0) return <p className="muted">Sem vendas no período.</p>;
  return (
    <div className="area-chart" style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <RArea data={points} margin={{ top: 14, right: 8, left: 8, bottom: 0 }}>
          <defs>
            <linearGradient id={`f${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity={0.32} /><stop offset="100%" stopColor="var(--accent)" stopOpacity={0} /></linearGradient>
            <filter id={`g${id}`} x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 5" className="rgrid" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} tick={{ fontSize: 11, fill: "var(--muted)" }} />
          <YAxis hide domain={[0, (m: number) => Math.max(1, m * 1.15)]} />
          <Tooltip content={<Tip format={format} />} cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3", opacity: 0.5 }} />
          <Area type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.5} fill={`url(#f${id})`} filter={`url(#g${id})`}
            activeDot={{ r: 6, stroke: "var(--surface)", strokeWidth: 3, fill: "var(--accent)" }} animationDuration={1100} animationEasing="ease-out" />
        </RArea>
      </ResponsiveContainer>
    </div>
  );
}

/** Barras arredondadas de este ano contra o ano passado, com dica. */
export function CompareBars({ points, format, height = 220, label, prevLabel, axis }: { points: ChartPoint[]; format: (n: number) => string; /** Valores na lateral (curtos), para ler o gráfico sem passar o mouse */ axis?: (n: number) => string; height?: number; label: string; prevLabel?: string }) {
  const hasPrev = points.some((p) => p.prev != null);
  return (
    <div className="area-chart" style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 14, right: 8, left: 8, bottom: 0 }} barGap={3}>
          <CartesianGrid vertical={false} strokeDasharray="3 5" className="rgrid" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted)" }} />
          {axis ? <YAxis width={74} allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted)" }} tickFormatter={axis} /> : <YAxis hide />}
          <Tooltip content={<Tip format={format} prevLabel={prevLabel} />} cursor={{ fill: "var(--accent)", opacity: 0.06 }} />
          <Bar dataKey="value" fill="var(--accent)" radius={[6, 6, 2, 2]} maxBarSize={22} animationDuration={900} />
          {hasPrev ? <Bar dataKey="prev" fill="var(--muted)" fillOpacity={0.35} radius={[6, 6, 2, 2]} maxBarSize={22} animationDuration={900} /> : null}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

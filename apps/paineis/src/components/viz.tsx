"use client";

// Peças visuais dos painéis: número que sobe, mini gráfico de linha, gráfico de área com dica ao passar o mouse,
// cartão de indicador com ícone e tendência e o pontinho "ao vivo". Tudo em SVG, sem biblioteca, e respeitando
// quem pediu ao sistema para reduzir animações.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Area, AreaChart as RArea, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PATHS } from "./panel-shell";

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Número que sobe até o valor (e anima de novo quando o valor muda). */
export function CountUp({ value, format = (n) => n.toLocaleString("pt-BR"), ms = 900 }: { value: number; format?: (n: number) => string; ms?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) { from.current = value; const t = requestAnimationFrame(() => setShown(value)); return () => cancelAnimationFrame(t); }
    const start = performance.now(), a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(a + (value - a) * e));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <span className="num">{format(shown)}</span>;
}

export function Ico({ name, size = 18, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name] ?? PATHS.painel} />
    </svg>
  );
}

/** Linha pequena com área por baixo, para mostrar a tendência dentro de um cartão. */
export function Sparkline({ values, color = "var(--accent)", height = 40 }: { values: number[]; color?: string; height?: number }) {
  const id = `sp${useId().replace(/:/g, "")}`;
  if (values.length < 2) return null;
  const max = Math.max(1, ...values), W = 100;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, height - 3 - (v / max) * (height - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join("");
  const last = pts[pts.length - 1]!;
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" height={height} aria-hidden>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${line}L${W},${height}L0,${height}Z`} fill={`url(#${id})`} className="spark-area" />
      <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" className="spark-line" />
      <circle cx={last[0]} cy={last[1]} r={2.4} fill={color} className="spark-dot" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export type Delta = { text: string; cls: string };

/** Cartão de indicador: ícone, nome, número que sobe, tendência e mini gráfico opcional. */
export function Stat({ icon, label, value, format, text, sub, delta, spark, tone = "plain", children }: {
  icon: string; label: string; value?: number; format?: (n: number) => string; text?: string; sub?: ReactNode;
  delta?: Delta; spark?: number[]; tone?: "plain" | "accent" | "green" | "gold" | "danger"; children?: ReactNode;
}) {
  return (
    <div className={`card stat tone-${tone}`}>
      <div className="stat-head"><span className="stat-ico"><Ico name={icon} /></span><span className="stat-label">{label}</span>
        {delta && delta.text !== "—" ? <span className={`pill-delta ${delta.cls}`}>{delta.text}</span> : null}</div>
      <strong className="stat-value">{value != null ? <CountUp value={value} format={format} /> : text}</strong>
      {sub ? <p className="stat-sub">{sub}</p> : null}
      {spark ? <Sparkline values={spark} color={tone === "green" ? "#16a34a" : "var(--accent)"} /> : null}
      {children}
    </div>
  );
}

/** Pontinho verde que pulsa: os números estão ao vivo. */
export function Live({ label = "ao vivo" }: { label?: string }) {
  return <span className="live"><i />{label}</span>;
}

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
export function CompareBars({ points, format, height = 220, label, prevLabel }: { points: ChartPoint[]; format: (n: number) => string; height?: number; label: string; prevLabel?: string }) {
  const hasPrev = points.some((p) => p.prev != null);
  return (
    <div className="area-chart" style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 14, right: 8, left: 8, bottom: 0 }} barGap={3}>
          <CartesianGrid vertical={false} strokeDasharray="3 5" className="rgrid" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted)" }} />
          <YAxis hide />
          <Tooltip content={<Tip format={format} prevLabel={prevLabel} />} cursor={{ fill: "var(--accent)", opacity: 0.06 }} />
          <Bar dataKey="value" fill="var(--accent)" radius={[6, 6, 2, 2]} maxBarSize={22} animationDuration={900} />
          {hasPrev ? <Bar dataKey="prev" fill="var(--muted)" fillOpacity={0.35} radius={[6, 6, 2, 2]} maxBarSize={22} animationDuration={900} /> : null}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

"use client";

// Peças visuais dos painéis: número que sobe, mini gráfico de linha, gráfico de área com dica ao passar o mouse,
// cartão de indicador com ícone e tendência e o pontinho "ao vivo". Tudo em SVG, sem biblioteca, e respeitando
// quem pediu ao sistema para reduzir animações.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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

export function Ico({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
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

/** Gráfico de área com eixo, linha que se desenha e dica ao passar o mouse ou o dedo. */
export function AreaChart({ points, format, height = 220, label }: {
  points: { key: string; label: string; value: number; tip?: string }[]; format: (n: number) => string; height?: number; label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  const fill = `af${useId().replace(/:/g, "")}`;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = points.length;
  if (n === 0) return <p className="muted">Sem vendas no período.</p>;
  const padL = 8, padR = 8, padT = 16, padB = 26;
  const max = Math.max(1, ...points.map((p) => p.value)) * 1.12;
  const x = (i: number) => padL + (n === 1 ? (w - padL - padR) / 2 : (i / (n - 1)) * (w - padL - padR));
  const y = (v: number) => padT + (1 - v / max) * (height - padT - padB);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const area = `${line}L${x(n - 1)},${height - padB}L${x(0)},${height - padB}Z`;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 64))));
  const h = hover != null ? points[hover]! : null;
  const onMove = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const rel = (clientX - r.left - padL) / Math.max(1, w - padL - padR);
    setHover(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
  };
  return (
    <div ref={box} className="area-chart" style={{ height }} role="img" aria-label={label}
      onMouseMove={(e) => onMove(e.clientX)} onMouseLeave={() => setHover(null)} onTouchMove={(e) => onMove(e.touches[0]!.clientX)} onTouchEnd={() => setHover(null)}>
      <svg width={w} height={height} key={`${n}-${points[0]?.key}`}>
        <defs><linearGradient id={fill} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".26" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75, 1].map((g) => <line key={g} x1={padL} x2={w - padR} y1={y(max * g / 1.12)} y2={y(max * g / 1.12)} className="grid" />)}
        <path d={area} fill={`url(#${fill})`} className="spark-area" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" pathLength={1} className="draw" />
        {points.map((p, i) => (i % every === 0 || i === n - 1 ? <text key={p.key} x={x(i)} y={height - 6} textAnchor="middle" className="axis">{p.label}</text> : null))}
        {h && hover != null ? (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={height - padB} className="cross" />
            <circle cx={x(hover)} cy={y(h.value)} r={5} fill="var(--surface)" stroke="var(--accent)" strokeWidth={2.5} />
          </>
        ) : null}
      </svg>
      {h && hover != null ? (
        <div className="chart-tip" style={{ left: Math.min(w - 150, Math.max(0, x(hover) - 75)), top: Math.max(0, y(h.value) - 64) }}>
          <strong>{format(h.value)}</strong><span>{h.tip ?? h.label}</span>
        </div>
      ) : null}
    </div>
  );
}

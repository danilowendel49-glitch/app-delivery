"use client";

// Peças visuais dos painéis: número que sobe, mini gráfico de linha, gráfico de área com dica ao passar o mouse,
// cartão de indicador com ícone e tendência e o pontinho "ao vivo". Tudo em SVG, sem biblioteca, e respeitando
// quem pediu ao sistema para reduzir animações.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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

/** Estrela desenhada (cheia ou vazia) para notas, no lugar do caractere ★. */
export const StarIco = ({ full = true, size = 14 }: { full?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="star-ico" fill={full ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round">
    <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />
  </svg>
);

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
      <strong className={`stat-value${value == null && (text?.length ?? 0) > 12 ? " stat-text-long" : ""}`}>{value != null ? <CountUp value={value} format={format} /> : text}</strong>
      {sub ? <p className="stat-sub">{sub}</p> : null}
      {spark ? <Sparkline values={spark} color={tone === "green" ? "var(--ok)" : "var(--accent)"} /> : null}
      {children}
    </div>
  );
}

/** Pontinho verde que pulsa: os números estão ao vivo. */
export function Live({ label = "ao vivo" }: { label?: string }) {
  return <span className="live"><i />{label}</span>;
}

export type { ChartPoint } from "./charts";

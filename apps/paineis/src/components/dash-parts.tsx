"use client";

// Peças dos dashboards sem gráfico: faixa "Agora" e lista "Precisa de você" (cidade, rede e loja).
import Link from "next/link";
import type { ReactNode } from "react";
import { Ico } from "@/components/viz";
import { Ticker } from "@/components/ui";
import { dashTrend } from "@app/shared";

/** Pílula de variação contra o período anterior (▲ verde, ▼ vermelho). `goodDown` para tempo e cancelamento. */
export function Trend({ cur, prev, goodDown = false }: { cur: number; prev: number; goodDown?: boolean }) {
  const t = dashTrend(cur, prev);
  if (t.dir === "none") return null;
  const cls = goodDown && (t.dir === "up" || t.dir === "down") ? (t.dir === "up" ? "down" : "up") : t.dir;
  return <em className={`dz-pct ${cls}`}>{t.text}</em>;
}

export type LiveCell = { label: string; value: ReactNode; sub?: ReactNode; tone?: "bad" | "warn" };

/** Faixa "Agora": o que está acontecendo neste minuto, em quadros iguais aos da Central. */
export function LiveStrip({ label, note, cells, action }: { label: string; note?: ReactNode; cells: LiveCell[]; action?: ReactNode }) {
  return (
    <section className="card dz-live" aria-label={label}>
      <div className="dz-card-head"><h2>Agora</h2>{note ? <span className="muted dz-live-note">{note}</span> : null}{action}</div>
      <div className="dz-live-grid">
        {cells.map((c) => (
          <div key={c.label} className={`dz-live-cell${c.tone ? ` ${c.tone}` : ""}`}>
            <span>{c.label}</span><strong>{typeof c.value === "string" || typeof c.value === "number" ? <Ticker value={c.value} /> : c.value}</strong>{c.sub ? <small>{c.sub}</small> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

export type ActionItem = { id: string; tone: "bad" | "warn" | "info" | "good"; title: string; text: string; href?: string; cta?: string };
const ACT_ICON: Record<ActionItem["tone"], string> = { bad: "alerta", warn: "alerta", info: "loja", good: "pronto" };

/** Lista "Precisa de você": o que pede ação primeiro. A cor fica só no ícone. */
export function ActionList({ items, title = "Precisa de você" }: { items: ActionItem[]; title?: string }) {
  if (!items.length) return null;
  const urgent = items.filter((i) => i.tone === "bad" || i.tone === "warn").length;
  return (
    <section className="card dz-acts" aria-label={title}>
      <div className="dz-card-head"><h2>{title}</h2><span className="muted">{urgent ? `${urgent} ${urgent === 1 ? "pede" : "pedem"} ação` : "nada urgente"}</span></div>
      <ul>
        {items.map((i) => (
          <li key={i.id} className={`dz-act ${i.tone}`}>
            <span className="dz-act-ico"><Ico name={ACT_ICON[i.tone]} size={16} /></span>
            <div className="dz-act-txt"><strong>{i.title}</strong><p>{i.text}</p></div>
            {i.href ? <Link className="btn sm" href={i.href}>{i.cta ?? "Abrir"}</Link> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Esqueleto enquanto os números chegam (no lugar de "Carregando…"). */
export function DashSkeleton() {
  return (
    <div className="dz" aria-busy="true" aria-label="Carregando o dashboard">
      <div className="dz-skel" style={{ height: 112 }} />
      <div className="dz-skel" style={{ height: 160 }} />
      <div className="dz-skel" style={{ height: 420 }} />
    </div>
  );
}

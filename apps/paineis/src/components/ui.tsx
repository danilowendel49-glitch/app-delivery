"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { createPortal } from "react-dom";

/**
 * Peças pequenas que se repetem nos painéis.
 * RowMenu: o botão "⋯" no fim da linha, com as ações que não são a principal
 * (o padrão dos painéis profissionais, no lugar de três botões iguais por linha).
 */
export function RowMenu({ label, items, text }: { label: string; text?: string; items: { label: string; onClick: () => void; danger?: boolean; hidden?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ right: number; top?: number; bottom?: number }>({ right: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // O menu abre por cima da página (fora da tabela): dentro dela, a última linha cortava as opções.
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const right = Math.max(8, Math.min(document.documentElement.clientWidth - r.right, document.documentElement.clientWidth - 200));
      const up = r.bottom + 16 + 40 * shown.length > window.innerHeight && r.top > window.innerHeight / 2;
      setAt(up ? { right, bottom: window.innerHeight - r.top + 6 } : { right, top: r.bottom + 6 });
    }
    setOpen((o) => !o);
  };
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector("button")?.focus({ preventScroll: true });
    const gone = () => setOpen(false);
    window.addEventListener("scroll", gone, true);
    window.addEventListener("resize", gone);
    return () => { window.removeEventListener("scroll", gone, true); window.removeEventListener("resize", gone); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length) return null;
  return (
    <div className="row-menu" ref={ref}>
      {text ? (
        <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
          {text}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
        </button>
      ) : (
        <button type="button" className="btn sm icon-only" aria-haspopup="menu" aria-expanded={open} aria-label={`Mais ações: ${label}`} onClick={toggle}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        </button>
      )}
      {open ? createPortal(
        <div className="row-menu-list" role="menu" ref={list} style={at}>
          {shown.map((i) => (
            <button key={i.label} type="button" role="menuitem" className={i.danger ? "danger" : undefined} onClick={() => { setOpen(false); i.onClick(); }}>{i.label}</button>
          ))}
        </div>, document.body) : null}
    </div>
  );
}

/** Situação como etiqueta com bolinha (verde, cinza, vermelha ou amarela), igual em todas as tabelas. */
export function StatusTag({ tone, children }: { tone: "ok" | "off" | "bad" | "warn"; children: ReactNode }) {
  return <span className={`status-tag ${tone}`}><i aria-hidden />{children}</span>;
}

/**
 * Estados de tela iguais em todos os painéis (prompt de design, seção de estados):
 * Loading: linhas cinza que brilham no lugar do texto "Carregando…", para a tela não pular quando os dados chegam.
 * Empty: caixa tracejada com ícone e uma frase do que fazer, quando a lista está vazia.
 */
export function Loading({ label = "Carregando…", rows, kind = "lines" }: { label?: string; rows?: number; kind?: "lines" | "table" | "page" | "cards" | "block" }) {
  const table = (n: number) => (
    <div className="sk-table" aria-hidden>
      <div className="sk-tr sk-th"><i /><i /><i /><i /></div>
      {Array.from({ length: n }, (_, i) => <div key={i} className="sk-tr"><i /><i /><i /><i /></div>)}
    </div>
  );
  return (
    <div className={`state-loading is-${kind}`} role="status" aria-live="polite" aria-label={label}>
      {kind === "lines" ? Array.from({ length: rows ?? 3 }, (_, i) => <i key={i} className="sk-line" />) : null}
      {kind === "table" ? table(rows ?? 5) : null}
      {kind === "page" ? (
        <>
          <div className="sk-kpis" aria-hidden><i /><i /><i /><i /></div>
          {table(rows ?? 6)}
        </>
      ) : null}
      {kind === "cards" ? <div className="sk-cards" aria-hidden>{Array.from({ length: rows ?? 3 }, (_, i) => <i key={i} />)}</div> : null}
      {kind === "block" ? <i className="sk-box" aria-hidden /> : null}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="state-empty">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 13l2.5-7h13L21 13M3 13v6h18v-6M3 13h5l1.5 2.5h5L16 13h5" />
      </svg>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Interruptor de liga e desliga (no lugar da caixinha de marcar dentro de pílula). */
export function Switch({ checked, onChange, label, text, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; text?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" disabled={disabled} onClick={() => onChange(!checked)}>
      {text ? <span className="switch-text">{text}</span> : null}
      <span className={`track${checked ? " on" : ""}`}><span className="knob" /></span>
    </button>
  );
}

/** "Como funciona" fechado ao lado do título: a explicação longa só aparece para quem pedir. */
export function HowItWorks({ children, title = "Como funciona" }: { children: ReactNode; title?: string }) {
  return (
    <details className="how">
      <summary><span aria-hidden className="how-q">?</span>{title}</summary>
      <div className="how-body">{children}</div>
    </details>
  );
}

/** "Mostrar mais": a lista aparece aos poucos (20 por vez) para a tela não ficar enorme. */
export function ShowMore({ shown, total, onMore, step = 20 }: { shown: number; total: number; onMore: () => void; step?: number }) {
  if (shown >= total) return null;
  return (
    <div className="show-more">
      <span className="muted">Mostrando {shown} de {total}</span>
      <button type="button" className="btn" onClick={onMore}>Mostrar mais {Math.min(step, total - shown)}</button>
    </div>
  );
}

/**
 * Número que muda na hora (contadores ao vivo): o novo valor sobe no lugar do antigo, em menos de meio segundo.
 * Na primeira vez aparece parado; só anima quando o valor muda de verdade.
 */
export function Ticker({ value }: { value: string | number }) {
  return (
    <span className="ticker">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={String(value)} initial={{ y: "70%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-70%", opacity: 0 }}
          transition={{ type: "spring", stiffness: 520, damping: 36 }}>{value}</motion.span>
      </AnimatePresence>
    </span>
  );
}

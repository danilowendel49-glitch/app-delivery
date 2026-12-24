"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Peças pequenas que se repetem nos painéis.
 * RowMenu: o botão "⋯" no fim da linha, com as ações que não são a principal
 * (o padrão dos painéis profissionais, no lugar de três botões iguais por linha).
 */
export function RowMenu({ label, items, text }: { label: string; text?: string; items: { label: string; onClick: () => void; danger?: boolean; hidden?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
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
        <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {text}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
        </button>
      ) : (
        <button type="button" className="btn sm icon-only" aria-haspopup="menu" aria-expanded={open} aria-label={`Mais ações: ${label}`} onClick={() => setOpen((o) => !o)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        </button>
      )}
      {open ? (
        <div className="row-menu-list" role="menu">
          {shown.map((i) => (
            <button key={i.label} type="button" role="menuitem" className={i.danger ? "danger" : undefined} onClick={() => { setOpen(false); i.onClick(); }}>{i.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Situação como etiqueta com bolinha (verde, cinza, vermelha ou amarela), igual em todas as tabelas. */
export function StatusTag({ tone, children }: { tone: "ok" | "off" | "bad" | "warn"; children: ReactNode }) {
  return <span className={`status-tag ${tone}`}><i aria-hidden />{children}</span>;
}

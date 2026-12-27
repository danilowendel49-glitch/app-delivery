"use client";

import { useEffect, useState } from "react";

/**
 * Modo escuro dos painéis (loja, cidade e rede). Na loja é obrigatório (briefing, seção 9), porque o painel fica ligado na cozinha à noite.
 * A escolha fica guardada neste aparelho e vale para todos os painéis. Sem escolha, segue o modo do computador.
 */
export type StoreTheme = "claro" | "escuro";
const KEY = "painel-tema";
/** Nome antigo, de quando só o painel da loja tinha modo escuro */
const OLD_KEY = "loja-tema";

function initialTheme(): StoreTheme {
  if (typeof window === "undefined") return "claro";
  const saved = localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY);
  if (saved === "claro" || saved === "escuro") return saved;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "escuro" : "claro";
}

export function useStoreTheme() {
  // Começa claro (igual ao que o servidor desenha) e lê a escolha do aparelho logo depois.
  // null até ler o aparelho: assim não apaga o tema que o script do <head> já pôs (sem piscar branco à noite).
  const [theme, setTheme] = useState<StoreTheme | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setTheme(initialTheme()); }, []);

  useEffect(() => {
    if (theme === null) return;
    const root = document.documentElement;
    if (theme === "escuro") root.dataset.theme = "dark"; else delete root.dataset.theme;
    return () => { delete root.dataset.theme; };
  }, [theme]);

  const toggle = () => setTheme((t) => {
    const next = (t ?? initialTheme()) === "escuro" ? "claro" : "escuro";
    localStorage.setItem(KEY, next);
    return next;
  });
  return { theme: theme ?? "claro", toggle };
}

export function ThemeToggle({ theme, onToggle }: { theme: StoreTheme; onToggle: () => void }) {
  const dark = theme === "escuro";
  return (
    <button type="button" className="icon-btn theme-toggle" onClick={onToggle} aria-pressed={dark}
      aria-label={dark ? "Voltar para o modo claro" : "Usar o modo escuro"} title={dark ? "Modo claro" : "Modo escuro (bom para a cozinha à noite)"}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark
          ? <path d="M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
          : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />}
      </svg>
    </button>
  );
}

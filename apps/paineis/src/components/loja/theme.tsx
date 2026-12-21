"use client";

import { useEffect, useState } from "react";

/**
 * Modo escuro do painel da loja (briefing, seção 9: obrigatório, porque o painel fica ligado na cozinha à noite).
 * A escolha fica guardada neste aparelho. Sem escolha, segue o modo do computador.
 * Vale só dentro do painel da loja: ao sair dele, a página volta ao tema claro.
 */
export type StoreTheme = "claro" | "escuro";
const KEY = "loja-tema";

function initialTheme(): StoreTheme {
  if (typeof window === "undefined") return "claro";
  const saved = localStorage.getItem(KEY);
  if (saved === "claro" || saved === "escuro") return saved;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "escuro" : "claro";
}

export function useStoreTheme() {
  // Começa claro (igual ao que o servidor desenha) e lê a escolha do aparelho logo depois.
  const [theme, setTheme] = useState<StoreTheme>("claro");
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setTheme(initialTheme()); }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "escuro") root.dataset.theme = "dark"; else delete root.dataset.theme;
    return () => { delete root.dataset.theme; };
  }, [theme]);

  const toggle = () => setTheme((t) => {
    const next = t === "escuro" ? "claro" : "escuro";
    localStorage.setItem(KEY, next);
    return next;
  });
  return { theme, toggle };
}

export function ThemeToggle({ theme, onToggle }: { theme: StoreTheme; onToggle: () => void }) {
  const dark = theme === "escuro";
  return (
    <button type="button" className="btn sm theme-toggle" onClick={onToggle} aria-pressed={dark}
      title={dark ? "Voltar para o modo claro" : "Usar o modo escuro (bom para a cozinha à noite)"}>
      <span aria-hidden>{dark ? "☀" : "☾"}</span> {dark ? "Modo claro" : "Modo escuro"}
    </button>
  );
}

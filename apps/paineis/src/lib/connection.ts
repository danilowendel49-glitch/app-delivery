"use client";

import { useSyncExternalStore } from "react";

/**
 * Situação da conexão do painel. Fica "sem conexão" quando o navegador avisa que caiu a internet
 * ou quando um pedido ao servidor falha por rede (4G fraco costuma deixar o navegador achando que
 * está tudo bem). Volta sozinho na primeira resposta que chegar.
 */
type State = { online: boolean; lastOkAt: number | null };

let state: State = { online: true, lastOkAt: null };
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  const merged = { ...state, ...next };
  if (merged.online === state.online && merged.lastOkAt === state.lastOkAt) return;
  state = merged;
  listeners.forEach((l) => l());
}

export function markRequestOk() { set({ online: true, lastOkAt: Date.now() }); }
export function markRequestFailed() { set({ online: false }); }

let wired = false;
function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  if (!navigator.onLine) state = { ...state, online: false };
  window.addEventListener("offline", () => set({ online: false }));
  // "online" do navegador ainda não garante que o servidor responde: a próxima resposta confirma.
  window.addEventListener("online", () => set({ online: true }));
}

function subscribe(l: () => void) { wire(); listeners.add(l); return () => { listeners.delete(l); }; }
const SERVER: State = { online: true, lastOkAt: null };

export function useConnection(): State {
  return useSyncExternalStore(subscribe, () => state, () => SERVER);
}

/** fetch que avisa a situação da conexão. Erro de rede vira "sem conexão"; resposta do servidor (mesmo erro 4xx/5xx) prova que a rede está de pé. */
export const trackedFetch: typeof fetch = async (input, init) => {
  try {
    const res = await fetch(input, init);
    markRequestOk();
    return res;
  } catch (e) {
    if (!(e instanceof DOMException && e.name === "AbortError")) markRequestFailed();
    throw e;
  }
};

// Confirmações e avisos do próprio painel (no lugar do window.confirm do navegador).
// askConfirm abre uma janela com o texto e dois botões e devolve true/false;
// notify mostra um aviso curto embaixo ("Pronto: ...") que some sozinho.
import { useSyncExternalStore } from "react";

export type AskOptions = {
  title?: string;
  ok?: string;
  cancel?: string;
  /** Ação que apaga ou tira algo: botão vermelho. */
  danger?: boolean;
};
export type AskRequest = AskOptions & { text: string; resolve: (r: "ok" | "cancel" | null) => void };
export type Toast = { id: number; text: string; error?: boolean };

type State = { ask: AskRequest | null; toast: Toast | null };
let state: State = { ask: null, toast: null };
const subs = new Set<() => void>();
const emit = (next: Partial<State>) => { state = { ...state, ...next }; subs.forEach((f) => f()); };
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let toastSeq = 0;

/** Pergunta com duas saídas. Esc ou clique fora contam como "não". */
export function askConfirm(text: string, opts: AskOptions = {}): Promise<boolean> {
  return askChoice(text, opts).then((r) => r === "ok");
}

/** Para quando os dois botões fazem coisas diferentes: "ok", "cancel" ou null (fechou sem escolher). */
export function askChoice(text: string, opts: AskOptions = {}): Promise<"ok" | "cancel" | null> {
  state.ask?.resolve(null);
  return new Promise((resolve) => emit({ ask: { ...opts, text, resolve } }));
}

export function answerAsk(r: "ok" | "cancel" | null) {
  const a = state.ask;
  if (!a) return;
  emit({ ask: null });
  a.resolve(r);
}

export function notify(text: string, opts: { error?: boolean } = {}) {
  clearTimeout(toastTimer);
  emit({ toast: { id: ++toastSeq, text, error: opts.error } });
  toastTimer = setTimeout(() => emit({ toast: null }), opts.error ? 6000 : 3500);
}
export function dismissToast() { clearTimeout(toastTimer); emit({ toast: null }); }

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snap = () => state;
const serverSnap: State = { ask: null, toast: null };
export function useAsk(): State { return useSyncExternalStore(subscribe, snap, () => serverSnap); }

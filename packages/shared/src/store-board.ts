// Quadro de pedidos da loja para a hora do pico: em que raia o pedido fica, quão urgente ele está
// e quando sugerir "cozinha cheia". As mesmas regras servem ao painel do computador e ao celular.
import type { OrderStatus, OrderType } from "./order-status";
import { elapsedText, prepStartedAt, prepState } from "./store-prep";
import { storeArrivedAt } from "./schedule";

/** As quatro raias do quadro. Entregue e cancelado saem do quadro e vão para "Encerrados hoje". */
export const BOARD_LANES = [
  { key: "novos", label: "Aceitar", hint: "Chegaram agora. Aceite ou recuse." },
  { key: "prep", label: "Preparando", hint: "Na cozinha. O mais atrasado fica em cima." },
  { key: "pronto", label: "Prontos", hint: "Esperando o entregador ou o cliente." },
  { key: "rota", label: "Saíram", hint: "Com o entregador, a caminho do cliente." },
] as const;
export type BoardLaneKey = (typeof BOARD_LANES)[number]["key"];

export function boardLaneOf(status: OrderStatus): BoardLaneKey | null {
  switch (status) {
    case "enviado_loja": return "novos";
    case "aceito":
    case "em_preparo": return "prep";
    case "pronto": return "pronto";
    case "coletado": return "rota";
    default: return null;
  }
}

/** Pedido encerrado hoje: entregue, recusado ou cancelado. */
export const isClosedToday = (status: OrderStatus) => boardLaneOf(status) === null && status !== "agendado" && status !== "criado" && status !== "aguardando_pagamento";

type BoardOrder = {
  status: OrderStatus; type: OrderType; own_delivery?: boolean | null; created_at: string;
  order_events?: readonly { status: string; at: string }[] | null;
};

export type Urgency = { level: "ok" | "warn" | "late"; text: string; minutes: number; ratio?: number };

/** Quanto tempo o pedido já está na raia: o pedido novo espera a loja; o pronto espera o entregador. */
const READY_WARN_MIN = 8;
const READY_LATE_MIN = 15;

const minutesBetween = (iso: string | null | undefined, now: number) =>
  iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000)) : 0;
const eventAt = (o: BoardOrder, s: string) => o.order_events?.find((e) => e.status === s)?.at ?? null;

export function orderUrgency(o: BoardOrder, prepTarget: number, now: number): Urgency | null {
  switch (boardLaneOf(o.status)) {
    case "novos": {
      const secs = Math.max(0, (now - new Date(storeArrivedAt(o)).getTime()) / 1000);
      const minutes = Math.floor(secs / 60);
      return { level: secs >= 180 ? "late" : secs >= 60 ? "warn" : "ok", minutes, text: minutes < 1 ? "Chegou agora" : `Esperando ${elapsedText(minutes)}` };
    }
    case "prep": {
      const p = prepState(o.status, prepStartedAt(o) ?? o.created_at, prepTarget, now);
      if (!p) return null;
      const left = p.target - p.minutes;
      return {
        level: p.late ? "late" : p.ratio >= 0.8 ? "warn" : "ok",
        minutes: p.minutes,
        ratio: p.ratio,
        text: p.late ? `Atrasado ${elapsedText(p.minutes - p.target)}` : left <= 0 ? "Vence agora" : `Faltam ${left} min`,
      };
    }
    case "pronto": {
      const minutes = minutesBetween(eventAt(o, "pronto"), now);
      return {
        level: minutes >= READY_LATE_MIN ? "late" : minutes >= READY_WARN_MIN ? "warn" : "ok",
        minutes,
        text: minutes < 1 ? "Pronto agora" : `Pronto há ${elapsedText(minutes)}`,
      };
    }
    case "rota": {
      const minutes = minutesBetween(eventAt(o, "coletado"), now);
      return { level: "ok", minutes, text: minutes < 1 ? "Saiu agora" : `Saiu há ${elapsedText(minutes)}` };
    }
    default: return null;
  }
}

const LEVEL_ORDER = { late: 0, warn: 1, ok: 2 } as const;

/**
 * Ordem dentro da raia: primeiro os atrasados, depois quem está há mais tempo.
 * Assim, no pico, o pedido que precisa de atenção está sempre em cima.
 */
export function sortLane<T extends BoardOrder>(list: readonly T[], prepTarget: number, now: number): T[] {
  return list
    .map((o) => ({ o, u: orderUrgency(o, prepTarget, now) }))
    .sort((a, b) => {
      const la = LEVEL_ORDER[a.u?.level ?? "ok"], lb = LEVEL_ORDER[b.u?.level ?? "ok"];
      if (la !== lb) return la - lb;
      return (b.u?.minutes ?? 0) - (a.u?.minutes ?? 0);
    })
    .map((x) => x.o);
}

/** A partir de quantos pedidos abertos na cozinha (aceitar + preparando) o painel entra no "modo pico". */
export const PEAK_OPEN_ORDERS = 6;

/**
 * Sugestão de "cozinha cheia" no pico: muitos pedidos na cozinha ou dois ou mais atrasados.
 * Não liga nada sozinho: só mostra o aviso com o botão. Se a loja já somou minutos, não sugere de novo.
 */
export function peakSuggestion(input: { novos: number; prep: number; late: number; busyExtra: number }): { extra: number; text: string } | null {
  if (input.busyExtra > 0) return null;
  const open = input.novos + input.prep;
  if (open < PEAK_OPEN_ORDERS && input.late < 2) return null;
  const extra = open >= PEAK_OPEN_ORDERS * 2 || input.late >= 4 ? 20 : 10;
  const why = input.late >= 2
    ? `${input.late} pedidos atrasados`
    : `${open} pedidos na cozinha`;
  return { extra, text: `Movimento forte: ${why}. Avise os próximos clientes que vai demorar um pouco mais.` };
}

/** Resumo curto dos itens para o cartão: os dois primeiros e "+N itens". */
export function itemsShort(items: readonly { quantity: number; name?: string | null }[], max = 2): string {
  const shown = items.slice(0, max).map((i) => `${i.quantity}× ${i.name ?? "Item"}`).join(" · ");
  const rest = items.slice(max).reduce((a, i) => a + i.quantity, 0);
  return rest > 0 ? `${shown} · +${rest} ${rest === 1 ? "item" : "itens"}` : shown;
}

/** Título da aba do navegador: o operador vê que tem pedido novo mesmo olhando outra aba. */
export const boardTabTitle = (novos: number) => (novos > 0 ? `(${novos}) ${novos === 1 ? "Pedido novo" : "Pedidos novos"} · Pedidos` : "Pedidos");

/**
 * Contagem do cancelamento automático na raia "Aceitar": o pedido cai sozinho quando passa do tempo da cidade
 * (auto_cancel_minutes, padrão 6). Conta de quando o pedido chegou à loja (evento enviado_loja).
 */
export function autoCancelCountdown(sentAt: string | null | undefined, cancelMinutes: number, now: number):
  { level: "ok" | "risk" | "late"; text: string; secondsLeft: number } | null {
  if (!sentAt || !(cancelMinutes > 0)) return null;
  const left = Math.round((new Date(sentAt).getTime() + cancelMinutes * 60_000 - now) / 1000);
  if (left <= 0) return { level: "late", text: "Cancelando por falta de aceite", secondsLeft: 0 };
  const m = Math.floor(left / 60);
  const s = left % 60;
  const clock = m > 0 ? `${m} min${s >= 30 ? " e meio" : ""}` : `${s} s`;
  return { level: left <= 120 ? "late" : left <= cancelMinutes * 30 ? "risk" : "ok", text: `Cancela sozinho em ${clock}`, secondsLeft: left };
}

/** Pergunta "ainda quer o pedido?" que a loja manda ao cliente quando o tempo de aceitar acaba. */
export type OrderReconfirm = { asked_at: string; expires_at: string; answer: "sim" | "nao" | null } | null | undefined;

/**
 * O que a loja pode fazer com o pedido que espera aceite (decisão do Danilo de 29/12):
 * dentro do tempo aceita; passou do tempo o aceite trava e, no pedido do app, a loja tem alguns minutos para
 * perguntar ao cliente se ele ainda quer; perguntado, espera a resposta. Sem pergunta ou sem resposta, cancela.
 */
export type AcceptStep =
  | { kind: "accept"; level: "ok" | "risk" | "late"; text: string; secondsLeft: number }
  | { kind: "ask"; level: "late"; text: string; secondsLeft: number }
  | { kind: "waiting"; level: "risk"; text: string; until: string }
  | { kind: "closing"; level: "late"; text: string };

export function storeAcceptStep(
  o: { source?: string | null },
  sentAt: string | null | undefined,
  minutes: { cancel: number; ask: number },
  reconfirm: OrderReconfirm,
  now: number,
): AcceptStep | null {
  if (reconfirm) {
    if (reconfirm.answer) return null; // respondido: o pedido já mudou de etapa
    const until = new Date(reconfirm.expires_at).getTime();
    if (until <= now) return { kind: "closing", level: "late", text: "O cliente não respondeu. Cancelando" };
    return { kind: "waiting", level: "risk", text: `Esperando o cliente responder até ${clockBR(reconfirm.expires_at)}`, until: reconfirm.expires_at };
  }
  const c = autoCancelCountdown(sentAt, minutes.cancel, now);
  if (!c) return null;
  if (c.secondsLeft > 0) return { kind: "accept", level: c.level, secondsLeft: c.secondsLeft, text: c.text.replace("Cancela sozinho em", "Aceite em até") };
  const canAsk = (o.source ?? "app") === "app" && minutes.ask > 0;
  const askLeft = sentAt ? Math.round((new Date(sentAt).getTime() + (minutes.cancel + minutes.ask) * 60_000 - now) / 1000) : 0;
  if (!canAsk || askLeft <= 0) return { kind: "closing", level: "late", text: "Tempo de aceite acabou. Cancelando" };
  const m = Math.floor(askLeft / 60);
  const s = askLeft % 60;
  return { kind: "ask", level: "late", text: `Tempo de aceite acabou. Pergunte ao cliente em ${m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s} s`}`, secondsLeft: askLeft };
}

/** Hora "16:05" no fuso de Brasília. */
export const clockBR = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Troca o "Aceitar" pelo passo certo quando o tempo de aceite acabou: perguntar ao cliente, ou nenhum botão. */
export function lockedAcceptAction<A extends { kind: string }>(a: A | null, step: AcceptStep | null | undefined):
  A | { label: string; short: string; kind: "ask" } | null {
  if (a?.kind !== "accept" || !step || step.kind === "accept") return a;
  return step.kind === "ask" ? { label: "Perguntar ao cliente se ainda quer", short: "Perguntar", kind: "ask" } : null;
}

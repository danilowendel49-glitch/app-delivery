/**
 * Acompanhamento da central: diz se cada pedido em andamento está no prazo, quase atrasando ou atrasado,
 * em qual etapa e por quê. O prazo do preparo é o que a loja colocou (stores.prep_minutes);
 * os outros prazos são regras da cidade (cities.rules), com os padrões abaixo.
 */
import { elapsedText } from "./store-prep";

export type WatchLevel = "late" | "risk" | "ok";
export type WatchStage = "loja" | "preparo" | "coleta" | "rota";

export type WatchRules = {
  accept_minutes: number;
  /** Preparo fica amarelo nesta porcentagem do prazo da loja */
  watch_prep_warn_pct: number;
  /** Pedido pronto esperando o entregador pegar */
  watch_ready_warn: number;
  watch_ready_late: number;
  /** Entregador aceitou e ainda não chegou na loja */
  watch_pickup_warn: number;
  watch_pickup_late: number;
  /** Entregador com o pedido, a caminho do cliente */
  watch_route_warn: number;
  watch_route_late: number;
  /** Sem sinal do GPS do entregador há tantos minutos */
  watch_gps_minutes: number;
};

export const WATCH_DEFAULTS: WatchRules = {
  accept_minutes: 3,
  watch_prep_warn_pct: 80,
  watch_ready_warn: 5,
  watch_ready_late: 10,
  watch_pickup_warn: 10,
  watch_pickup_late: 20,
  watch_route_warn: 25,
  watch_route_late: 40,
  watch_gps_minutes: 5,
};

/** Junta as regras da cidade com os padrões; valor vazio, zero ou inválido usa o padrão. */
export function watchRules(rules: Record<string, unknown> | null | undefined): WatchRules {
  const out = { ...WATCH_DEFAULTS };
  for (const key of Object.keys(out) as (keyof WatchRules)[]) {
    const v = Number(rules?.[key]);
    if (Number.isFinite(v) && v > 0) out[key] = v;
  }
  return out;
}

export type WatchOrder = {
  id: string;
  number: number;
  status: string;
  type: "entrega" | "retirada" | string;
  own_delivery: boolean;
  store_name: string;
  prep_minutes: number;
  scheduled_for: string | null;
  sent_at: string | null;
  accepted_at: string | null;
  ready_at: string | null;
  picked_at: string | null;
  partner_id: string | null;
  partner_name: string | null;
  partner_accepted_at: string | null;
  partner_at_store_at: string | null;
  gps_at: string | null;
};

export type WatchSegment = { stage: WatchStage; minutes: number; level: WatchLevel | "future"; label: string };
export type WatchReason = { level: WatchLevel; stage: WatchStage; text: string; over: number };
export type WatchResult = {
  level: WatchLevel;
  stage: WatchStage;
  /** Motivo principal (o pior) e os outros */
  reason: WatchReason | null;
  reasons: WatchReason[];
  /** Minutos desde que o pedido chegou à loja */
  total_minutes: number;
  /** Hora que o cliente viu como previsão máxima de chegada (null antes da loja aceitar) */
  promised_at: string | null;
  promise_broken: boolean;
  segments: WatchSegment[];
  /** Para ordenar: maior primeiro */
  score: number;
};

const ACTIVE = ["enviado_loja", "aceito", "em_preparo", "pronto", "coletado"];
const PREP = ["aceito", "em_preparo"];
const LEVEL_RANK: Record<WatchLevel, number> = { late: 2, risk: 1, ok: 0 };

const minutesBetween = (from: string | null, to: number) => (from ? Math.max(0, (to - new Date(from).getTime()) / 60000) : 0);

function judge(elapsed: number, warn: number, late: number): WatchLevel {
  if (elapsed >= late) return "late";
  if (elapsed >= warn) return "risk";
  return "ok";
}

export function isWatched(o: Pick<WatchOrder, "status">): boolean {
  return ACTIVE.includes(o.status);
}

/** Previsão máxima que o app do cliente mostra: aceito + preparo + 20 min (entrega) ou + 5 (retirada). Agendado: a hora marcada. */
export function promisedAt(o: Pick<WatchOrder, "accepted_at" | "prep_minutes" | "type" | "scheduled_for">): string | null {
  if (o.scheduled_for) return o.scheduled_for;
  if (!o.accepted_at) return null;
  const extra = o.type === "entrega" ? 20 : 5;
  return new Date(new Date(o.accepted_at).getTime() + (o.prep_minutes + extra) * 60000).toISOString();
}

export function watchOrder(o: WatchOrder, r: WatchRules, now: number): WatchResult {
  const reasons: WatchReason[] = [];
  const add = (level: WatchLevel, stage: WatchStage, text: string, over: number) => {
    if (level !== "ok") reasons.push({ level, stage, text, over });
  };
  const delivery = o.type === "entrega" && !o.own_delivery;
  const who = o.partner_name ? `Entregador ${o.partner_name}` : "O entregador";
  const stage: WatchStage = o.status === "enviado_loja" ? "loja" : PREP.includes(o.status) ? "preparo" : o.status === "pronto" ? "coleta" : "rota";

  // 1. Loja aceitar
  const waitStore = o.status === "enviado_loja" ? minutesBetween(o.sent_at, now) : 0;
  let storeLevel: WatchLevel = "ok";
  if (o.status === "enviado_loja") {
    storeLevel = judge(waitStore, Math.max(1, r.accept_minutes - 1), r.accept_minutes);
    add(storeLevel, "loja", `Loja ainda não aceitou (limite ${r.accept_minutes} min)`, waitStore - r.accept_minutes);
  }

  // 2. Preparo: prazo da loja, contado de quando aceitou. Agendado: tem que ficar pronto até a hora marcada (menos 15 min se for entrega).
  let prepLevel: WatchLevel = "ok";
  const prepElapsed = o.accepted_at ? minutesBetween(o.accepted_at, o.ready_at ? new Date(o.ready_at).getTime() : now) : 0;
  if (PREP.includes(o.status) && o.accepted_at) {
    if (o.scheduled_for) {
      const deadline = new Date(o.scheduled_for).getTime() - (o.type === "entrega" ? 15 : 0) * 60000;
      const left = (deadline - now) / 60000;
      prepLevel = left <= 0 ? "late" : left <= 10 ? "risk" : "ok";
      add(prepLevel, "preparo", left <= 0 ? `Agendado: devia estar pronto há ${elapsedText(-left)}` : `Agendado: faltam ${elapsedText(left)} para ficar pronto`, -left);
    } else {
      const limit = o.prep_minutes;
      prepLevel = judge(prepElapsed, (limit * r.watch_prep_warn_pct) / 100, limit + 0.0001);
      if (prepLevel === "late") add("late", "preparo", `Preparo passou ${elapsedText(prepElapsed - limit)} do prazo da loja (${elapsedText(limit)})`, prepElapsed - limit);
      else add(prepLevel, "preparo", `Preparo em ${Math.round((prepElapsed / limit) * 100)}% do prazo da loja (${elapsedText(limit)})`, prepElapsed - limit);
    }
  }

  // 3. Coleta: pronto esperando; e entregador que aceitou e não chegou na loja
  let pickLevel: WatchLevel = "ok";
  const readyWait = o.status === "pronto" ? minutesBetween(o.ready_at, now) : 0;
  if (o.status === "pronto" && delivery) {
    pickLevel = judge(readyWait, r.watch_ready_warn, r.watch_ready_late);
    if (!o.partner_id) add(pickLevel, "coleta", `Pronto há ${elapsedText(readyWait)} e sem entregador`, readyWait - r.watch_ready_late);
    else if (o.partner_at_store_at) add(pickLevel, "coleta", `${who} está na loja e o pedido pronto há ${elapsedText(readyWait)} ainda não saiu`, readyWait - r.watch_ready_late);
  }
  if (delivery && o.partner_id && !o.partner_at_store_at && ["aceito", "em_preparo", "pronto"].includes(o.status)) {
    const going = minutesBetween(o.partner_accepted_at, now);
    const lvl = judge(going, r.watch_pickup_warn, r.watch_pickup_late);
    // Enquanto a loja ainda prepara, o entregador chegar depois não atrasa nada: só conta como "quase"
    const capped: WatchLevel = o.status === "pronto" ? lvl : lvl === "late" ? "risk" : lvl;
    add(capped, "coleta", `${who} aceitou há ${elapsedText(going)} e não chegou na loja`, going - r.watch_pickup_late);
    if (LEVEL_RANK[capped] > LEVEL_RANK[pickLevel]) pickLevel = capped;
  }

  // 4. Rota
  let routeLevel: WatchLevel = "ok";
  const route = o.status === "coletado" ? minutesBetween(o.picked_at, now) : 0;
  if (o.status === "coletado" && delivery) {
    routeLevel = judge(route, r.watch_route_warn, r.watch_route_late);
    add(routeLevel, "rota", `${who} em rota há ${elapsedText(route)} (costuma ser até ${r.watch_route_warn} min)`, route - r.watch_route_late);
  }

  // GPS sem sinal com o pedido na mão (ou indo buscar)
  if (delivery && o.partner_id && ["aceito", "em_preparo", "pronto", "coletado"].includes(o.status)) {
    const gps = o.gps_at ? minutesBetween(o.gps_at, now) : Infinity;
    if (gps >= r.watch_gps_minutes) {
      const text = Number.isFinite(gps) ? `${who} está sem sinal do GPS há ${elapsedText(gps)}` : `${who} está sem sinal do GPS`;
      // Vermelho também antes da coleta: é caso de agir (trocar o entregador) e é assim que o Monitoramento conta.
      // Antes a Central punha em "De olho" e o Monitoramento contava como atraso, e as duas telas davam números diferentes.
      add("late", stage, text, 0);
    }
  }

  // Previsão do cliente
  const promised = promisedAt(o);
  // Retirada pronta esperando o cliente não é atraso da operação
  const promiseBroken = promised != null && now > new Date(promised).getTime() && (delivery || PREP.includes(o.status));
  if (promiseBroken && reasons.every((x) => x.level !== "late")) add("risk", stage, "Passou da previsão que o cliente viu", 0);

  reasons.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.over - a.over);
  const level: WatchLevel = reasons[0]?.level ?? "ok";

  // Linha do tempo: uma faixa por etapa, com a cor dela
  const t = (iso: string | null) => (iso ? new Date(iso).getTime() : null);
  const sent = t(o.sent_at), acc = t(o.accepted_at), ready = t(o.ready_at), picked = t(o.picked_at);
  const seg = (s: WatchStage, from: number | null, to: number | null, lvl: WatchLevel, label: string): WatchSegment =>
    from == null ? { stage: s, minutes: 0, level: "future", label } : { stage: s, minutes: Math.max(0, ((to ?? now) - from) / 60000), level: lvl, label };
  const segments: WatchSegment[] = [
    seg("loja", sent, acc, o.status === "enviado_loja" ? storeLevel : "ok", "loja"),
    seg("preparo", acc, ready, PREP.includes(o.status) ? prepLevel : o.ready_at && o.accepted_at && !o.scheduled_for && prepElapsed > o.prep_minutes ? "late" : "ok", "preparo"),
  ];
  if (delivery) {
    segments.push(seg("coleta", ready, picked, o.status === "pronto" ? pickLevel : "ok", "coleta"));
    segments.push(seg("rota", picked, null, routeLevel, "rota"));
  }
  const total = minutesBetween(o.sent_at, now);
  const worst = reasons[0];
  return {
    level, stage, reason: worst ?? null, reasons, total_minutes: total, promised_at: promised, promise_broken: promiseBroken, segments,
    score: LEVEL_RANK[level] * 100000 + (worst ? Math.max(-999, Math.min(9999, worst.over)) : 0) * 10 + total / 1000,
  };
}

/** Ordena para a fila de atenção: atrasados primeiro, mais atrasado em cima. */
export function sortByAttention<T extends { watch: WatchResult }>(list: T[]): T[] {
  return [...list].sort((a, b) => b.watch.score - a.watch.score);
}

/** Loja com 2 ou mais pedidos atrasados no preparo agora: sugere cozinha cheia (mesma regra do painel da loja). */
export function storesToSlowDown(items: { store_id: string; store_name: string; watch: WatchResult }[]): { store_id: string; store_name: string; late: number }[] {
  const by = new Map<string, { store_id: string; store_name: string; late: number }>();
  for (const i of items) {
    if (i.watch.level !== "late" || i.watch.reason?.stage !== "preparo") continue;
    const cur = by.get(i.store_id) ?? { store_id: i.store_id, store_name: i.store_name, late: 0 };
    cur.late += 1;
    by.set(i.store_id, cur);
  }
  return [...by.values()].filter((s) => s.late >= 2).sort((a, b) => b.late - a.late);
}

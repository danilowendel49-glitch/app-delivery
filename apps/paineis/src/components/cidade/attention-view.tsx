"use client";

// Peças do acompanhamento de prazo da Central: tipos, a linha do tempo das etapas e o agrupamento por motivo.
// Regras em packages/shared/src/order-watch.ts; a fila que usa isso fica em ops-desk.tsx.
import { elapsedText, type WatchOrder, type WatchResult, type WatchSegment } from "@app/shared";

export type WatchRow = WatchOrder & {
  store_id: string; busy_extra_minutes: number;
  claimed_by: string | null; claimed_at: string | null; claimed_by_me: boolean | null;
};
export type WatchItem = WatchRow & { watch: WatchResult };
export type CentralAlert = {
  kind: "sem_entregador" | "loja_parada" | "reembolso" | "atraso"; order_id: string; refund_id: string | null; number: number;
  store_name: string; since: string; rounds: number | null; bonus_cents: number | null; phone: string | null; person_id: string | null; amount_cents: number | null;
};
export type StoreToday = { store_id: string; store_name: string; ready: number; late: number };

const STAGE_LABEL: Record<WatchSegment["stage"], string> = { loja: "loja", preparo: "preparo", coleta: "coleta", rota: "rota" };

export function Timeline({ segments }: { segments: WatchSegment[] }) {
  const done = segments.filter((s) => s.level !== "future");
  const total = done.reduce((a, s) => a + s.minutes, 0) || 1;
  const futureShare = segments.length > done.length ? 18 : 0;
  return (
    <div className="watch-tl" role="img" aria-label={done.map((s) => `${STAGE_LABEL[s.stage]} ${elapsedText(s.minutes)}`).join(", ")}>
      {done.map((s) => (
        <span key={s.stage} className={`seg-${s.level}`} style={{ flexGrow: Math.max(4, (s.minutes / total) * (100 - futureShare)) }}
          title={`${STAGE_LABEL[s.stage]}: ${elapsedText(s.minutes)}`}>
          {s.minutes / total > 0.22 ? `${STAGE_LABEL[s.stage]} ${elapsedText(s.minutes)}` : Math.round(s.minutes)}
        </span>
      ))}
      {futureShare ? <span className="seg-future" style={{ flexGrow: futureShare }}>{STAGE_LABEL[segments.find((s) => s.level === "future")!.stage]}</span> : null}
    </div>
  );
}

// No pico, dezenas de pedidos atrasam pelo mesmo motivo (quase sempre: falta entregador).
// Motivo com 4 ou mais pedidos vira um grupo (ops-desk.tsx): o título diz a causa, os 3 piores aparecem e o resto abre num clique.
export const GROUP_LABEL: Record<string, string> = {
  "coleta-sem": "Pronto e sem entregador",
  coleta: "Entregador demorando na coleta",
  preparo: "Preparo passando do prazo",
  loja: "Loja ainda não aceitou",
  rota: "Demorando na rota",
};
export function groupKey(i: WatchItem): string {
  const st = i.watch.reason?.stage ?? i.watch.stage;
  return st === "coleta" && !i.partner_id ? "coleta-sem" : st;
}

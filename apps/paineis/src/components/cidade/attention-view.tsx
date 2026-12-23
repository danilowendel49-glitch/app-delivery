"use client";

// Aba "Atenção" da central: só o que está atrasado ou quase, o mais atrasado em cima,
// com o motivo, a linha do tempo das etapas e o que fazer. Regras em packages/shared/src/order-watch.ts.
import { elapsedText, plural, type WatchOrder, type WatchResult, type WatchSegment } from "@app/shared";
import { getSupabase } from "@/lib/supabase";
import { PrivatePhone } from "@/components/private-phone";
import { brl } from "./city-context";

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
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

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

export function AttentionView({ items, alerts, storesToday, slowStores, isAdmin, busy, now, onOpen, onAct, onIgnore }: {
  items: WatchItem[];
  alerts: CentralAlert[];
  storesToday: StoreToday[];
  slowStores: { store_id: string; store_name: string; late: number }[];
  isAdmin: boolean;
  busy: string | null;
  now: number;
  onOpen: (orderId: string) => void;
  onAct: (key: string, fn: () => PromiseLike<{ error: { message: string } | null }>) => void;
  onIgnore: (a: CentralAlert) => void;
}) {
  const db = getSupabase();
  const late = items.filter((i) => i.watch.level === "late");
  const risk = items.filter((i) => i.watch.level === "risk");
  const byOrder = new Map<string, CentralAlert[]>();
  for (const a of alerts) byOrder.set(a.order_id, [...(byOrder.get(a.order_id) ?? []), a]);
  const refunds = alerts.filter((a) => a.kind === "reembolso");
  // Alerta de pedido que não está na fila (ex.: sem entregador, mas ainda dentro do prazo)
  const listed = new Set(items.filter((i) => i.watch.level !== "ok").map((i) => i.id));
  const loose = alerts.filter((a) => a.kind !== "reembolso" && !listed.has(a.order_id));
  const slowIds = new Set(slowStores.map((s) => s.store_id));
  const todayOnly = storesToday.filter((s) => !slowIds.has(s.store_id) && s.late >= 2);

  const row = (i: WatchItem) => {
    const w = i.watch;
    const extra = w.reasons.slice(1).map((r) => r.text);
    const its = byOrder.get(i.id) ?? [];
    const noPartner = its.find((a) => a.kind === "sem_entregador");
    const storeStop = its.find((a) => a.kind === "loja_parada");
    return (
      <div key={i.id} className={`watch-item watch-${w.level}`}>
        <div className="watch-id">
          <button className="linkbtn" onClick={() => onOpen(i.id)}><strong>#{i.number}</strong></button>
          <div className="muted">{i.store_name}</div>
          <span className={`sla ${w.level === "late" ? "late" : "warn"}`}>{elapsedText(w.total_minutes)} de pedido</span>
        </div>
        <div className="watch-why">
          <strong>{w.reason?.text}</strong>
          {extra.length ? <div className="muted small-up">{extra.join(" · ")}</div> : null}
          {w.promised_at ? (
            <div className={`small-up ${w.promise_broken ? "error-text" : "muted"}`}>
              Cliente viu previsão até {hm.format(new Date(w.promised_at))}{w.promise_broken ? ` · já são ${hm.format(new Date(now))}` : ""}
            </div>
          ) : null}
          <Timeline segments={w.segments} />
          {i.claimed_at ? (
            <div className="small-up watch-claim">{i.claimed_by_me ? "Você está cuidando" : `${i.claimed_by} está cuidando`} desde {hm.format(new Date(i.claimed_at))}</div>
          ) : null}
        </div>
        <div className="watch-acts">
          {noPartner ? (
            <button className="btn sm primary" disabled={busy === i.id}
              onClick={() => onAct(i.id, () => db.rpc("city_dispatch_bonus", { order_id: i.id, bonus_cents: 200 }))}>Oferecer + R$ 2,00</button>
          ) : null}
          {storeStop?.phone ? <PrivatePhone key={i.id} masked={storeStop.phone} person={storeStop.person_id} orderId={i.id} whatsappLabel="WhatsApp da loja" /> : null}
          <button className="btn sm" onClick={() => onOpen(i.id)}>Ver pedido</button>
          {i.claimed_by_me ? (
            <button className="btn sm" disabled={busy === i.id} onClick={() => onAct(i.id, () => db.rpc("city_watch_claim", { order_id: i.id, take: false }))}>Deixar de cuidar</button>
          ) : (
            <button className="btn sm" disabled={busy === i.id} onClick={() => onAct(i.id, () => db.rpc("city_watch_claim", { order_id: i.id, take: true }))}>
              {i.claimed_at ? "Assumir" : "Estou cuidando"}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="stack">
      {late.length + risk.length + refunds.length + loose.length === 0 ? (
        <section className="card"><p className="ok-text">Tudo no prazo. Nenhum pedido precisa de você agora.</p></section>
      ) : null}
      {late.length ? <><h2 className="watch-h">Atrasados · {late.length}</h2>{grouped(late, row)}</> : null}
      {risk.length ? <><h2 className="watch-h">Quase atrasando · {risk.length}</h2>{grouped(risk, row)}</> : null}

      {refunds.length || loose.length ? (
        <>
          <h2 className="watch-h">Outros avisos</h2>
          {[...loose, ...refunds].map((a) => (
            <div key={`${a.kind}:${a.order_id}`} className={`alert alert-${a.kind}`}>
              <div className="grow">
                <strong>
                  {a.kind === "sem_entregador" && `#${a.number} ${a.store_name}: ninguém aceitou depois de ${plural(Math.max(1, (a.rounds ?? 1) - 1), "rodada", "rodadas")}${a.bonus_cents ? `, já com ${brl(a.bonus_cents)} de bônus` : ""}.`}
                  {a.kind === "loja_parada" && `${a.store_name} não aceitou o #${a.number}.`}
                  {a.kind === "atraso" && `#${a.number} ${a.store_name} está em rota há muito tempo.`}
                  {a.kind === "reembolso" && `Reembolso de ${brl(a.amount_cents ?? 0)} do #${a.number} (${a.store_name}) espera sua aprovação.`}
                </strong>
                {a.kind === "reembolso" ? <div className="muted small-up">O pedido foi cancelado depois que a loja aceitou. Aprove para devolver o dinheiro ao cliente.</div> : null}
              </div>
              {a.kind === "sem_entregador" ? (
                <button className="btn sm primary" disabled={busy === a.order_id}
                  onClick={() => onAct(a.order_id, () => db.rpc("city_dispatch_bonus", { order_id: a.order_id, bonus_cents: 200 }))}>Oferecer + R$ 2,00</button>
              ) : null}
              {a.kind === "reembolso" && isAdmin && a.refund_id ? (
                <button className="btn sm primary" disabled={busy === a.order_id}
                  onClick={() => onAct(a.order_id, () => db.rpc("approve_refund", { refund: a.refund_id! }))}>Aprovar reembolso</button>
              ) : null}
              <button className="btn sm" onClick={() => onOpen(a.order_id)}>Ver pedido</button>
              <button className="linkbtn small-up" onClick={() => onIgnore(a)}>Ignorar</button>
            </div>
          ))}
        </>
      ) : null}

      {slowStores.length || todayOnly.length ? (
        <>
          <h2 className="watch-h">Lojas atrasando</h2>
          {slowStores.map((s) => {
            const today = storesToday.find((t) => t.store_id === s.store_id);
            const busyNow = items.find((i) => i.store_id === s.store_id)?.busy_extra_minutes ?? 0;
            return (
              <div key={s.store_id} className="alert">
                <div className="grow">
                  <strong>{s.store_name}: {plural(s.late, "pedido atrasado", "pedidos atrasados")} no preparo agora</strong>
                  <div className="muted small-up">
                    {today ? `${today.late} de ${today.ready} pedidos de hoje passaram do prazo. ` : ""}
                    {busyNow ? `Já está com cozinha cheia (+${busyNow} min).` : "Ligar a cozinha cheia aumenta o prazo que o cliente vê nos pedidos novos, por 2 horas."}
                  </div>
                </div>
                {busyNow < 20 ? (
                  <button className="btn sm" disabled={busy === s.store_id}
                    onClick={() => onAct(s.store_id, () => db.rpc("store_set_busy", { store: s.store_id, extra_minutes: 20, hours: 2 }))}>Cozinha cheia +20 min</button>
                ) : null}
              </div>
            );
          })}
          {todayOnly.map((s) => (
            <div key={s.store_id} className="alert">
              <div className="grow"><strong>{s.store_name}: {s.late} de {s.ready} pedidos de hoje passaram do prazo de preparo</strong>
                <div className="muted small-up">Vale conversar com a loja sobre o prazo que ela colocou.</div></div>
            </div>
          ))}
        </>
      ) : null}
    </div>
  );
}

// No pico, dezenas de pedidos atrasam pelo mesmo motivo (quase sempre: falta entregador).
// Motivo com 4 ou mais pedidos vira um grupo: o título diz a causa, os 3 piores aparecem e o resto abre num clique.
const GROUP_LABEL: Record<string, string> = {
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
function grouped(list: WatchItem[], row: (i: WatchItem) => React.ReactNode) {
  const groups = new Map<string, WatchItem[]>();
  for (const i of list) groups.set(groupKey(i), [...(groups.get(groupKey(i)) ?? []), i]);
  return Array.from(groups.entries()).map(([key, items]) => items.length < 4 ? items.map(row) : (
    <div key={key} className="alert-group">
      <strong className="small-up">{GROUP_LABEL[key] ?? "Outros"} · {items.length} pedidos</strong>
      {items.slice(0, 3).map(row)}
      <details>
        <summary className="small-up">Ver os outros {items.length - 3}</summary>
        <div className="stack">{items.slice(3).map(row)}</div>
      </details>
    </div>
  ));
}

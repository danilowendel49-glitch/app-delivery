"use client";

// Mesa de operação da Central (pedido do Danilo em 27/12: "uma página operacional de fácil visualização").
// Uma faixa de números no topo que também filtra, e UMA fila só, dividida em "Agir agora", "De olho" e "No prazo".
// Antes a mesma informação aparecia duas vezes (Fila agora + aba Atenção) e o operador tinha que descer a página.
// Nada de regra nova: os prazos vêm de order-watch.ts e os sinais de encomenda/mototáxi de rideLevel.
import { elapsedText, plural } from "@app/shared";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getSupabase } from "@/lib/supabase";
import { useConnection } from "@/lib/connection";
import { PrivatePhone } from "@/components/private-phone";
import { Ico } from "@/components/viz";
import { brl } from "./city-context";
import { GROUP_LABEL, Timeline, groupKey, type CentralAlert, type StoreToday, type WatchItem } from "./attention-view";
import {
  RIDE_STEPS, RIDE_STEP_OF, RIDE_TEXT, Ring, SERVICE_LABEL, STEPS, STEP_OF, STEP_TEXT, ServiceMark, StoreMark, TICKET_MOTION,
  limitOf, minsSince, rideLevel, rideWho, type TowerLevel, type TowerOrder, type TowerRide, type TowerService,
} from "./control-tower";

export type DeskOrder = TowerOrder & { partner_id: string | null; dispatch_alert: boolean; own_delivery?: boolean };
/** O que a faixa do topo filtra na fila. */
export type DeskFocus = "tudo" | "late" | "risk" | "loja" | "sem";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const RANK: Record<TowerLevel, number> = { late: 0, risk: 1, ok: 2 };

/** Sem entregador: entrega pronta (ou que o despacho já desistiu) sem ninguém, ou encomenda/corrida procurando. */
export function orderWithoutPartner(o: DeskOrder): boolean {
  return o.type === "entrega" && !o.partner_id && (o.status === "pronto" || o.dispatch_alert);
}
export function rideWithoutPartner(r: TowerRide): boolean {
  return r.status === "procurando";
}

type Entry<T extends DeskOrder = DeskOrder> = {
  key: string; level: TowerLevel; at: number; reason?: string;
  order?: T; ride?: TowerRide; watch?: WatchItem;
};

export type StripTile = { key: DeskFocus | "livres" | "media"; label: string; value: string | number; sub?: string; tone?: "bad" | "warn" | "ok" | "neutral" };

/** Faixa do topo: seis números do mesmo tamanho. Os quatro primeiros filtram a fila; tocar de novo tira o filtro. */
export function StatusStrip({ tiles, focus, onFocus }: { tiles: StripTile[]; focus: DeskFocus; onFocus: (f: DeskFocus) => void }) {
  return (
    <div className="cx-strip" role="group" aria-label="Situação agora">
      {tiles.map((t) => {
        const filter = t.key !== "livres" && t.key !== "media";
        const body = (
          <>
            <span className="cx-tile-label">{t.label}</span>
            <strong className="cx-tile-num">{t.value}</strong>
            <span className="cx-tile-sub">{t.sub ?? " "}</span>
          </>
        );
        const cls = `cx-tile ${t.tone ?? "neutral"}${filter && focus === t.key ? " on" : ""}`;
        return filter ? (
          <button key={t.key} type="button" className={cls} aria-pressed={focus === t.key}
            onClick={() => onFocus(focus === t.key ? "tudo" : (t.key as DeskFocus))}>{body}</button>
        ) : <div key={t.key} className={cls}>{body}</div>;
      })}
    </div>
  );
}

/** Contador: sempre o mesmo selo, do mesmo tamanho, com o número dentro. Vermelho quando conta atrasados. */
export function Count({ n, tone }: { n: number; tone?: "bad" }) {
  return <b className={`cx-count${tone ? ` ${tone}` : ""}`}>{n > 999 ? "999+" : n}</b>;
}

export function OpsQueue<T extends DeskOrder>({
  orders, rides, watched, alerts, service, onService, focus, onClearFocus, partnerText, now, busy, isAdmin,
  onOpen, onOpenRide, onAct, onIgnore, toolbar, reminders, clock, onRemind, board = false, latePending = 0, onNotifyLate,
}: {
  orders: T[]; rides: TowerRide[]; watched: Map<string, WatchItem>; alerts: CentralAlert[];
  service: TowerService; onService: (s: TowerService) => void; focus: DeskFocus; onClearFocus: () => void;
  partnerText: (o: T) => { text: string; cls: string }; now: number; busy: string | null; isAdmin: boolean;
  onOpen: (id: string) => void; onOpenRide: (id: string) => void;
  onAct: (key: string, fn: () => PromiseLike<{ error: { message: string } | null }>) => void; onIgnore: (a: CentralAlert) => void;
  toolbar?: ReactNode;
  /** "Me lembra em 5 min": quando volta (ms) de cada linha guardada. */
  reminders: Record<string, number>; clock: number; onRemind: (key: string, minutes: number | null) => void;
  /** Quadro do pico: pedidos separados pelo que precisa ser feito, em linhas curtas (escolha do Danilo, 28/12). */
  board?: boolean; latePending?: number; onNotifyLate?: () => void;
}) {
  const [openCols, setOpenCols] = useState<Record<string, boolean>>({});
  const [showCalm, setShowCalm] = useState(false);
  const [confirmBonus, setConfirmBonus] = useState(false);
  const { online } = useConnection();
  const db = getSupabase();
  type E = Entry<T>;
  const all: E[] = [
    ...orders.map((o) => {
      const w = watched.get(o.id);
      return { key: o.id, level: w?.watch.level ?? "ok", at: new Date(o.created_at).getTime(), order: o, watch: w, reason: w?.watch.reason?.text } as E;
    }),
    ...rides.map((r) => { const l = rideLevel(r, now); return { key: `r${r.id}`, level: l.level, at: new Date(r.created_at).getTime(), ride: r, reason: l.reason } as E; }),
  ];
  const inService = (e: E, k: TowerService) => k === "tudo" || (k === "comida" ? !!e.order : e.ride?.kind === k);
  const inFocus = (e: E) => focus === "tudo"
    || (focus === "late" && e.level === "late") || (focus === "risk" && e.level === "risk")
    || (focus === "loja" && e.order?.status === "enviado_loja")
    || (focus === "sem" && (e.order ? orderWithoutPartner(e.order) : e.ride ? rideWithoutPartner(e.ride) : false));
  const count = (k: TowerService) => all.filter((e) => inService(e, k)).length;
  const lateOf = (k: TowerService) => all.filter((e) => e.level === "late" && inService(e, k)).length;
  const shown = all.filter((e) => inService(e, service) && inFocus(e))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || (b.watch?.watch.score ?? 0) - (a.watch?.watch.score ?? 0) || a.at - b.at);
  // Guardado com "Me lembra em 5 min": sai de Agir agora/De olho até a hora e volta destacado
  const sleeping = (e: E) => e.level !== "ok" && (reminders[e.key] ?? 0) > clock;
  const parked = shown.filter(sleeping);
  const late = shown.filter((e) => e.level === "late" && !sleeping(e));
  const risk = shown.filter((e) => e.level === "risk" && !sleeping(e));
  const ok = shown.filter((e) => e.level === "ok");

  // Avisos da central que não viraram linha da fila (ex.: sem entregador ainda no prazo) e reembolsos para aprovar
  const listed = new Set(shown.filter((e) => e.level !== "ok").map((e) => e.key));
  const due = (key: string) => reminders[key] !== undefined && reminders[key] <= clock;
  const remindBtn = (key: string) => due(key) ? (
    <button className="btn sm" onClick={() => onRemind(key, null)}>Visto</button>
  ) : (
    <button className="btn sm ghost" title="Tira da frente por 5 minutos e avisa de novo se ainda estiver atrasado"
      onClick={() => onRemind(key, 5)}>Me lembra em 5 min</button>
  );
  const foodOn = service === "tudo" || service === "comida";
  const byOrder = new Map<string, CentralAlert[]>();
  for (const a of alerts) byOrder.set(a.order_id, [...(byOrder.get(a.order_id) ?? []), a]);
  const loose = !foodOn || (focus !== "tudo" && focus !== "late") ? []
    : alerts.filter((a) => a.kind === "reembolso" || !listed.has(a.order_id));

  const claimBtn = (i: WatchItem) => i.claimed_by_me ? (
    <button className="btn sm" disabled={busy === i.id} onClick={() => onAct(i.id, () => db.rpc("city_watch_claim", { order_id: i.id, take: false }))}>Deixar de cuidar</button>
  ) : (
    <button className="btn sm" disabled={busy === i.id} onClick={() => onAct(i.id, () => db.rpc("city_watch_claim", { order_id: i.id, take: true }))}>
      {i.claimed_at ? "Assumir" : "Estou cuidando"}
    </button>
  );

  /** Linha de quem precisa de atenção: número, loja, etapa, o motivo por inteiro e o que fazer ali mesmo. */
  const hot = (e: E) => {
    if (e.ride) return rideRow(e, true);
    const o = e.order!;
    const i = e.watch;
    const w = i?.watch;
    const its = byOrder.get(o.id) ?? [];
    const noPartner = its.find((a) => a.kind === "sem_entregador");
    const storeStop = its.find((a) => a.kind === "loja_parada");
    const extra = w ? w.reasons.slice(1).map((r) => r.text) : [];
    const p = partnerText(o);
    return (
      <motion.div key={e.key} {...TICKET_MOTION} className={`cx-row ${e.level}${due(e.key) ? " remind" : ""}`}>
        <button type="button" className="cx-row-open" onClick={() => onOpen(o.id)} aria-label={`Abrir pedido ${o.number}`}>
          <Ring value={minsSince(o.created_at, now)} max={limitOf(o.status)} level={e.level} />
          <span className="cx-row-main">
            <span className="cx-row-top">
              <strong className="cx-num">#{o.number}</strong>
              <span className="cx-store">{o.stores?.name ?? "Loja"}</span>
            </span>
            <span className={`cx-why ${e.level}`}>{e.reason ?? p.text}</span>
            <span className="cx-meta">
              <span>{STEP_TEXT[o.status] ?? o.status}{o.type === "entrega" ? (o.address_snapshot?.neighborhood ? ` · ${o.address_snapshot.neighborhood}` : "") : " · retirada"}</span>
              {w?.promised_at ? <span className={w.promise_broken ? "bad" : undefined}>Cliente viu até {hm.format(new Date(w.promised_at))}</span> : null}
              <span className={p.cls === "error-text" ? "bad" : undefined}>{p.text}</span>
              {extra.length ? <span>{extra.join(" · ")}</span> : null}
            </span>
            {w ? <Timeline segments={w.segments} /> : null}
          </span>
        </button>
        <div className="cx-acts">
          {due(e.key) ? <span className="cx-remind">Lembrete das {hm.format(new Date(reminders[e.key]))}: confira de novo</span> : null}
          {i?.claimed_at ? (
            <span className={`cx-claim${i.claimed_by_me ? " me" : ""}`}>{i.claimed_by_me ? "Você está cuidando" : `${i.claimed_by} cuidando`} · {hm.format(new Date(i.claimed_at))}</span>
          ) : null}
          <div className="cx-acts-btns">
            {noPartner ? (
              <button className="btn sm primary" disabled={busy === o.id}
                onClick={() => onAct(o.id, () => db.rpc("city_dispatch_bonus", { order_id: o.id, bonus_cents: 200 }))}>+ R$ 2,00 na oferta</button>
            ) : null}
            {waitsPartner(o) ? <PassNearest orderId={o.id} busy={busy} onAct={onAct} /> : null}
            {storeStop?.phone ? <PrivatePhone key={o.id} masked={storeStop.phone} person={storeStop.person_id} orderId={o.id} whatsappLabel="WhatsApp da loja" /> : null}
            {i ? claimBtn(i) : null}
            {remindBtn(e.key)}
          </div>
        </div>
      </motion.div>
    );
  };

  /** Linha curta de quem está no prazo: cabe muita coisa na tela no pico. */
  const calm = (e: E) => {
    if (e.ride) return rideRow(e, false);
    const o = e.order!;
    const p = partnerText(o);
    const step = STEP_OF[o.status] ?? 0;
    return (
      <motion.button key={e.key} {...TICKET_MOTION} type="button" className="cx-line" onClick={() => onOpen(o.id)}>
        <StoreMark name={o.stores?.name ?? "Loja"} logo={o.stores?.logo_url} />
        <strong className="cx-num">#{o.number}</strong>
        <span className="cx-store">{o.stores?.name ?? "Loja"}</span>
        <span className="cx-steps" aria-label={`Etapa: ${STEP_TEXT[o.status] ?? o.status}`}>
          {STEPS.map((s, idx) => <i key={s} className={idx < step ? "done" : idx === step ? "now" : ""} />)}
        </span>
        <span className="cx-stage">{STEP_TEXT[o.status] ?? o.status}</span>
        <span className={`cx-who ${p.cls === "error-text" ? "bad" : ""}`}>{p.text}</span>
        <span className="cx-min">{elapsedText(minsSince(o.created_at, now))}</span>
      </motion.button>
    );
  };

  function rideRow(e: E, big: boolean) {
    const r = e.ride!;
    const steps = RIDE_STEPS[r.kind];
    const step = RIDE_STEP_OF[r.status] ?? 0;
    const m = minsSince(r.created_at, now);
    const who = r.partner ? `${r.kind === "moto" ? "Piloto" : "Entregador"}: ${r.partner.replace(/\s*\(teste\)/i, "")}` : `Procurando ${rideWho(r)}`;
    const route = <>{r.pickup ?? "—"} <Ico name="seta" size={11} className="ico-inline" /> {r.dropoff ?? "—"}</>;
    if (!big) {
      return (
        <motion.button key={e.key} {...TICKET_MOTION} type="button" className={`cx-line svc-${r.kind}`} onClick={() => onOpenRide(r.id)}>
          <ServiceMark kind={r.kind} />
          <strong className="cx-num">#{r.number}</strong>
          <span className="cx-store">{r.kind === "moto" ? "Mototáxi" : r.description ?? "Encomenda"}</span>
          <span className="cx-steps three" aria-label={`Etapa: ${RIDE_TEXT[r.status] ?? r.status}`}>
            {steps.map((x, i) => <i key={x} className={i < step ? "done" : i === step ? "now" : ""} />)}
          </span>
          <span className="cx-stage">{RIDE_TEXT[r.status] ?? r.status}</span>
          <span className={`cx-who ${r.partner ? "" : "warn"}`}>{who}</span>
          <span className="cx-min">{elapsedText(m)}</span>
        </motion.button>
      );
    }
    return (
      <motion.div key={e.key} {...TICKET_MOTION} className={`cx-row ${e.level} svc-${r.kind}${due(e.key) ? " remind" : ""}`}>
        <button type="button" className="cx-row-open" onClick={() => onOpenRide(r.id)} aria-label={`Abrir ${r.kind === "moto" ? "corrida" : "encomenda"} ${r.number}`}>
          <Ring value={m} max={r.status === "procurando" ? 5 : 40} level={e.level} />
          <span className="cx-row-main">
            <span className="cx-row-top">
              <strong className="cx-num">#{r.number}</strong>
              <span className="cx-store">{r.kind === "moto" ? "Mototáxi" : r.description ?? "Encomenda"}</span>
              <span className={`cx-kind ${r.kind}`}>{SERVICE_LABEL[r.kind]}</span>
            </span>
            <span className={`cx-why ${e.level}`}>{e.reason ?? who}</span>
            <span className="cx-meta"><span>{RIDE_TEXT[r.status] ?? r.status} · {route}</span><span>{who}</span></span>
          </span>
        </button>
        <div className="cx-acts">
          {due(e.key) ? <span className="cx-remind">Lembrete das {hm.format(new Date(reminders[e.key]))}: confira de novo</span> : null}
          <div className="cx-acts-btns"><button className="btn sm" onClick={() => onOpenRide(r.id)}>Abrir</button>{remindBtn(e.key)}</div>
        </div>
      </motion.div>
    );
  }

  /** Muitos pedidos atrasados pelo mesmo motivo viram um grupo: os 3 piores à vista, o resto num clique. */
  const groupedHot = (list: E[]) => {
    const groups = new Map<string, E[]>();
    const order: string[] = [];
    for (const e of list) {
      const k = e.watch ? groupKey(e.watch) : `ride-${e.key}`;
      if (!groups.has(k)) { groups.set(k, []); order.push(k); }
      groups.get(k)!.push(e);
    }
    return order.flatMap((k) => {
      const items = groups.get(k)!;
      if (items.length < 4) return items.map(hot);
      return [
        <div key={`g-${k}`} className="cx-group">
          <div className="cx-group-head"><span>{GROUP_LABEL[k] ?? "Outros"}</span><Count n={items.length} /></div>
          {items.slice(0, 3).map(hot)}
          <details className="cx-more">
            <summary>Ver os outros {items.length - 3}</summary>
            <div className="cx-list">{items.slice(3).map(hot)}</div>
          </details>
        </div>,
      ];
    });
  };

  const alertRow = (a: CentralAlert) => (
    <div key={`${a.kind}:${a.order_id}`} className={`cx-alert ${a.kind === "reembolso" ? "money" : "bad"}`}>
      <div className="cx-alert-text">
        <strong>
          {a.kind === "sem_entregador" && `#${a.number} ${a.store_name}: ninguém aceitou depois de ${plural(Math.max(1, (a.rounds ?? 1) - 1), "rodada", "rodadas")}${a.bonus_cents ? `, já com ${brl(a.bonus_cents)} de bônus` : ""}`}
          {a.kind === "loja_parada" && `${a.store_name} não aceitou o #${a.number}`}
          {a.kind === "atraso" && `#${a.number} ${a.store_name} está em rota há muito tempo`}
          {a.kind === "reembolso" && `Reembolso de ${brl(a.amount_cents ?? 0)} do #${a.number} (${a.store_name}) espera aprovação`}
        </strong>
        {a.kind === "reembolso" ? <span>Cancelado depois que a loja aceitou. Aprove para devolver ao cliente.</span> : null}
      </div>
      <div className="cx-acts-btns">
        {a.kind === "sem_entregador" ? (
          <button className="btn sm primary" disabled={busy === a.order_id}
            onClick={() => onAct(a.order_id, () => db.rpc("city_dispatch_bonus", { order_id: a.order_id, bonus_cents: 200 }))}>+ R$ 2,00 na oferta</button>
        ) : null}
        {a.kind === "sem_entregador" ? <PassNearest orderId={a.order_id} busy={busy} onAct={onAct} /> : null}
        {a.kind === "loja_parada" && a.phone ? <PrivatePhone masked={a.phone} person={a.person_id} orderId={a.order_id} whatsappLabel="WhatsApp da loja" /> : null}
        {a.kind === "reembolso" && isAdmin && a.refund_id ? (
          <button className="btn sm primary" disabled={busy === a.order_id}
            onClick={() => onAct(a.order_id, () => db.rpc("approve_refund", { refund: a.refund_id! }))}>Aprovar reembolso</button>
        ) : null}
        <button className="btn sm" onClick={() => onOpen(a.order_id)}>Ver pedido</button>
        <button className="btn sm ghost" onClick={() => onIgnore(a)}>Ignorar</button>
      </div>
    </div>
  );

  const nowCount = late.length + loose.length;

  // ------------------------------------------------------------------ Quadro do pico
  type Col = "sem" | "loja" | "rota" | "cozinha" | "olho";
  const colOf = (e: E): Col | null => {
    if (e.ride) {
      if (rideWithoutPartner(e.ride)) return "sem";
      return e.level === "late" ? "rota" : e.level === "risk" ? "olho" : null;
    }
    const o = e.order!;
    const st = e.watch ? groupKey(e.watch) : null;
    if (orderWithoutPartner(o) || st === "coleta-sem" || byOrder.get(o.id)?.some((a) => a.kind === "sem_entregador")) return "sem";
    if (e.level === "ok") return null;
    if (st === "loja" || o.status === "enviado_loja") return e.level === "late" ? "loja" : "olho";
    if (st === "preparo") return "cozinha";
    return e.level === "late" ? "rota" : "olho";
  };
  const awake = shown.filter((e) => !sleeping(e));
  const byCol = (c: Col) => awake.filter((e) => colOf(e) === c);
  const inBoard = new Set(awake.filter((e) => colOf(e)).map((e) => e.key));
  // No quadro, "no prazo" é só quem não caiu em coluna nenhuma
  const calmList = board ? ok.filter((e) => !inBoard.has(e.key)) : ok;
  const stageOf = (e: E) => e.ride ? (["coletado", "em_viagem", "devolvendo"].includes(e.ride.status) ? "rota" : "cozinha")
    : e.order!.status === "pronto" ? "pronto" : e.order!.status === "coletado" ? "rota" : "cozinha";
  const calmParts = ([["cozinha", "na cozinha"], ["pronto", "prontos"], ["rota", "a caminho"]] as const)
    .map(([key, label]) => ({ key, label, n: calmList.filter((e) => stageOf(e) === key).length })).filter((c) => c.n > 0);
  const looseIn = (c: Col) => loose.filter((a) => (c === "sem" ? a.kind === "sem_entregador" : c === "loja" ? a.kind === "loja_parada"
    : c === "rota" ? a.kind === "atraso" : c === "olho" ? a.kind === "reembolso" : false));
  const LIMIT = 6;

  /** Uma linha curta: tempo, número e loja, o motivo em poucas palavras e UM botão. O resto fica no menu "Mais". */
  const tiny = (e: E, main: ReactNode, extra?: ReactNode) => {
    const o = e.order;
    const r = e.ride;
    const i = e.watch;
    const num = o?.number ?? r!.number;
    const name = o ? o.stores?.name ?? "Loja" : r!.kind === "moto" ? "Mototáxi" : r!.description ?? "Encomenda";
    const m = minsSince(o?.created_at ?? r!.created_at, now);
    const why = e.reason ?? (o ? partnerText(o).text : r!.partner ? "a caminho" : `Procurando ${rideWho(r!)}`);
    const open = () => (o ? onOpen(o.id) : onOpenRide(r!.id));
    return (
      <motion.div key={e.key} {...TICKET_MOTION} className={`cx-tiny ${e.level}${due(e.key) ? " remind" : ""}`}>
        <button type="button" className="cx-tiny-open" onClick={open} aria-label={`Abrir ${o ? "pedido" : r!.kind === "moto" ? "corrida" : "encomenda"} ${num}`}>
          <span className={`cx-tiny-min ${e.level}`}>{m}&apos;</span>
          <span className="cx-tiny-main">
            <b><span className="cx-num">#{num}</span> {name}</b>
            <span className={`cx-tiny-why ${e.level}`}>{due(e.key) ? `Lembrete das ${hm.format(new Date(reminders[e.key]))}: confira de novo`
              : i?.claimed_at ? (i.claimed_by_me ? "Você está cuidando" : `${i.claimed_by} cuidando`) + ` · ${why}` : why}</span>
          </span>
        </button>
        <span className="cx-tiny-acts">
          {due(e.key) ? <button className="btn sm" onClick={() => onRemind(e.key, null)}>Visto</button> : main}
          <RowMenu>
            {i ? (
              <button type="button" disabled={busy === i.id} onClick={() => onAct(i.id, () => db.rpc("city_watch_claim", { order_id: i.id, take: !i.claimed_by_me }))}>
                {i.claimed_by_me ? "Deixar de cuidar" : i.claimed_at ? "Assumir" : "Estou cuidando"}
              </button>
            ) : null}
            {e.level !== "ok" && !due(e.key) ? <button type="button" onClick={() => onRemind(e.key, 5)}>Me lembra em 5 min</button> : null}
            {o && waitsPartner(o) ? (
              <button type="button" disabled={busy === o.id} onClick={() => onAct(o.id, () => db.rpc("city_dispatch_bonus", { order_id: o.id, bonus_cents: 200 }))}>+ R$ 2,00 na oferta</button>
            ) : null}
            <button type="button" onClick={open}>Abrir</button>
          </RowMenu>
        </span>
        {extra ? <span className="cx-tiny-extra">{extra}</span> : null}
      </motion.div>
    );
  };
  const openBtn = (e: E) => <button className="btn sm ghost" onClick={() => (e.order ? onOpen(e.order.id) : onOpenRide(e.ride!.id))}>Abrir</button>;
  const looseTiny = (a: CentralAlert) => (
    <div key={`${a.kind}:${a.order_id}`} className="cx-tiny late">
      <button type="button" className="cx-tiny-open" onClick={() => onOpen(a.order_id)} aria-label={`Abrir pedido ${a.number}`}>
        <span className="cx-tiny-min late">!</span>
        <span className="cx-tiny-main">
          <b><span className="cx-num">#{a.number}</span> {a.store_name}</b>
          <span className="cx-tiny-why late">
            {a.kind === "sem_entregador" && `ninguém aceitou${a.bonus_cents ? `, já com ${brl(a.bonus_cents)}` : ""}`}
            {a.kind === "loja_parada" && "loja não aceitou"}
            {a.kind === "atraso" && "em rota há muito tempo"}
            {a.kind === "reembolso" && `reembolso de ${brl(a.amount_cents ?? 0)} para aprovar`}
          </span>
        </span>
      </button>
      <span className="cx-tiny-acts">
        {a.kind === "sem_entregador" ? <PassNearest orderId={a.order_id} busy={busy} onAct={onAct} /> : null}
        {a.kind === "reembolso" && isAdmin && a.refund_id ? (
          <button className="btn sm primary" disabled={busy === a.order_id} onClick={() => onAct(a.order_id, () => db.rpc("approve_refund", { refund: a.refund_id! }))}>Aprovar</button>
        ) : null}
        <RowMenu><button type="button" onClick={() => onOpen(a.order_id)}>Abrir</button><button type="button" onClick={() => onIgnore(a)}>Ignorar</button></RowMenu>
      </span>
      {a.kind === "loja_parada" && a.phone ? <span className="cx-tiny-extra"><PrivatePhone masked={a.phone} person={a.person_id} orderId={a.order_id} whatsappLabel="WhatsApp da loja" /></span> : null}
    </div>
  );
  /** Mostra as 6 primeiras linhas; o resto num toque, sem empurrar a tela. */
  const capped = (key: string, nodes: ReactNode[]) => (
    <>
      {openCols[key] ? nodes : nodes.slice(0, LIMIT)}
      {nodes.length > LIMIT ? (
        <button type="button" className="cx-col-more" onClick={() => setOpenCols((c) => ({ ...c, [key]: !c[key] }))}>
          {openCols[key] ? "Mostrar menos" : `+ ${plural(nodes.length - LIMIT, "pedido", "pedidos")} · ver todos`}
        </button>
      ) : null}
    </>
  );
  /** Cozinha atrasada: por loja, porque a ação ("cozinha cheia") é da loja e não do pedido. */
  const kitchen = (list: E[], warn: boolean) => {
    const groups = new Map<string, E[]>();
    for (const e of list) {
      const k = e.order!.store_id;
      groups.set(k, [...(groups.get(k) ?? []), e]);
    }
    return [...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([storeId, items]) => {
      const busyNow = items[0].watch?.busy_extra_minutes ?? 0;
      return (
        <div key={`${warn ? "w" : "l"}-${storeId}`} className="cx-kitchen">
          <div className="cx-kitchen-head">
            <span className="cx-kitchen-name">{items[0].order!.stores?.name ?? "Loja"}</span>
            <Count n={items.length} tone={warn ? undefined : "bad"} />
            {!warn && busyNow < 20 ? (
              <button className="btn sm" disabled={busy === storeId} title="Aumenta o prazo que o cliente vê nos pedidos novos, por 2 horas"
                onClick={() => onAct(storeId, () => db.rpc("store_set_busy", { store: storeId, extra_minutes: 20, hours: 2 }))}>Cozinha cheia +20</button>
            ) : busyNow ? <small className="cx-kitchen-busy">cozinha cheia +{busyNow} min</small> : null}
          </div>
          <div className="cx-chips">
            {items.map((e) => {
              const over = e.watch?.watch.reason?.over ?? 0;
              return (
                <button key={e.key} type="button" className={`cx-chip ${e.level}${due(e.key) ? " remind" : ""}`} onClick={() => onOpen(e.order!.id)}
                  title={e.reason}>#{e.order!.number} {e.level === "late" ? `+${Math.max(1, Math.round(over))} min` : `${minsSince(e.order!.created_at, now)}'`}</button>
              );
            })}
          </div>
        </div>
      );
    });
  };
  const waitingBonus = byCol("sem").filter((e) => e.order && waitsPartner(e.order));
  const bonusAll = () => {
    setConfirmBonus(false);
    onAct("bonus-all", async () => {
      for (const e of waitingBonus) {
        const { error } = await db.rpc("city_dispatch_bonus", { order_id: e.order!.id, bonus_cents: 200 });
        if (error) return { error };
      }
      return { error: null };
    });
  };
  const peakBoard = () => {
    const sem = byCol("sem").sort((a, b) => a.at - b.at);
    const loja = byCol("loja");
    const rota = byCol("rota");
    const cozLate = byCol("cozinha").filter((e) => e.level === "late");
    const cozRisk = byCol("cozinha").filter((e) => e.level === "risk");
    const olho = byCol("olho");
    const lSem = looseIn("sem"); const lLoja = looseIn("loja"); const lRota = looseIn("rota"); const lOlho = looseIn("olho");
    const empty = (t: string) => <p className="cx-col-empty">{t}</p>;
    return (
      <div className="cx-board" aria-label="Quadro do pico">
        <section className="cx-col sem">
          <header className="cx-col-head">
            <h3><span>Sem entregador</span><Count n={sem.length + lSem.length} tone={sem.length + lSem.length ? "bad" : undefined} /></h3>
            {waitingBonus.length > 1 ? (confirmBonus ? (
              <div className="cx-col-confirm">
                <span>Somar R$ 2,00 na oferta de {waitingBonus.length} pedidos ({brl(200 * waitingBonus.length)})?</span>
                <span className="cx-col-acts"><button className="btn sm primary" disabled={busy === "bonus-all"} onClick={bonusAll}>Confirmar</button>
                  <button className="btn sm ghost" onClick={() => setConfirmBonus(false)}>Cancelar</button></span>
              </div>
            ) : (
              <div className="cx-col-acts"><button className="btn sm primary" onClick={() => setConfirmBonus(true)}>+ R$ 2 em todos</button></div>
            )) : null}
          </header>
          {capped("sem", [...lSem.map(looseTiny), ...sem.map((e) => tiny(e, e.order && waitsPartner(e.order) ? <PassNearest orderId={e.order.id} busy={busy} onAct={onAct} /> : openBtn(e)))])}
          {!sem.length && !lSem.length ? empty("Todos com entregador.") : null}
        </section>

        <section className="cx-col loja">
          <header className="cx-col-head">
            <h3><span>Loja não aceitou</span><Count n={loja.length + lLoja.length} tone={loja.length + lLoja.length ? "bad" : undefined} /></h3>
          </header>
          {capped("loja", [...lLoja.map(looseTiny), ...loja.map((e) => {
            const a = byOrder.get(e.key)?.find((x) => x.kind === "loja_parada");
            return tiny(e, openBtn(e), a?.phone ? <PrivatePhone key={e.key} masked={a.phone} person={a.person_id} orderId={e.key} whatsappLabel="WhatsApp da loja" /> : undefined);
          })])}
          {!loja.length && !lLoja.length ? empty("Todas as lojas aceitaram.") : null}
          <div className="cx-col-div">Entrega demorando <Count n={rota.length + lRota.length} tone={rota.length + lRota.length ? "bad" : undefined} /></div>
          {capped("rota", [...lRota.map(looseTiny), ...rota.map((e) => tiny(e, openBtn(e)))])}
          {!rota.length && !lRota.length ? empty("Nenhuma entrega demorando.") : null}
        </section>

        <section className="cx-col coz">
          <header className="cx-col-head">
            <h3><span>Cozinha atrasada</span><Count n={cozLate.length} tone={cozLate.length ? "bad" : undefined} /><small>por loja</small></h3>
            {latePending > 0 && onNotifyLate ? (
              <div className="cx-col-acts"><button className="btn sm primary" disabled={busy === "late"} onClick={onNotifyLate}
                title="Cada cliente recebe no celular a nova previsão do pedido. Um aviso por pedido.">Avisar {plural(latePending, "cliente atrasado", "clientes atrasados")}</button></div>
            ) : null}
          </header>
          {kitchen(cozLate, false)}
          {!cozLate.length ? empty("Nenhuma cozinha passou do prazo.") : null}
          {cozRisk.length ? <><div className="cx-col-div warn">Quase passando do prazo <Count n={cozRisk.length} /></div>{kitchen(cozRisk, true)}</> : null}
        </section>

        <section className="cx-col olho">
          <header className="cx-col-head">
            <h3><span>De olho</span><Count n={olho.length + lOlho.length} /><small>vão precisar de você</small></h3>
          </header>
          {capped("olho", [...lOlho.map(looseTiny), ...olho.map((e) => tiny(e, openBtn(e)))])}
          {!olho.length && !lOlho.length ? empty("Nada perto do prazo.") : null}
        </section>
      </div>
    );
  };
  const parkedLine = (e: E) => {
    const num = e.order?.number ?? e.ride?.number;
    const name = e.order ? e.order.stores?.name ?? "Loja" : e.ride?.kind === "moto" ? "Mototáxi" : e.ride?.description ?? "Encomenda";
    return (
      <motion.div key={e.key} {...TICKET_MOTION} className={`cx-park ${e.level}`}>
        <button type="button" className="cx-park-open" onClick={() => (e.order ? onOpen(e.order.id) : onOpenRide(e.ride!.id))}>
          <strong className="cx-num">#{num}</strong><span className="cx-store">{name}</span>
          <span className="cx-park-when">volta às {hm.format(new Date(reminders[e.key]))}</span>
        </button>
        <button className="btn sm ghost" onClick={() => onRemind(e.key, null)}>Voltar agora</button>
      </motion.div>
    );
  };
  const FOCUS_TEXT: Record<DeskFocus, string> = { tudo: "", late: "só atrasados", risk: "só quase atrasando", loja: "só esperando a loja", sem: "só sem entregador" };

  return (
    <section className="cx-queue" aria-label="Fila da operação">
      <header className="cx-queue-head">
        <div className="cx-svc" role="tablist" aria-label="Serviço">
          {(["tudo", "comida", "encomenda", "moto"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={service === k} className={service === k ? "on" : ""} onClick={() => onService(k)}>
              {k !== "tudo" ? <i className={`svc-dot ${k}`} aria-hidden="true" /> : null}
              <span className="cx-svc-name">{k === "tudo" ? "Tudo" : SERVICE_LABEL[k]}</span>
              {/* Um selo só por aba: o total, vermelho quando tem atrasado (o número de atrasados está na faixa do topo) */}
              <span title={lateOf(k) ? `${plural(lateOf(k), "atrasado", "atrasados")}` : undefined}><Count n={count(k)} tone={lateOf(k) ? "bad" : undefined} /></span>
            </button>
          ))}
        </div>
        {toolbar ? <div className="cx-tools">{toolbar}</div> : null}
      </header>
      {focus !== "tudo" ? (
        <div className="cx-focus">Mostrando {FOCUS_TEXT[focus]} · {plural(shown.length, "pedido", "pedidos")}
          <button type="button" className="btn sm ghost" onClick={onClearFocus}>Mostrar tudo</button></div>
      ) : null}

      {shown.length === 0 && loose.length === 0 ? (
        <div className="cx-empty">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
          <p>{!online ? "Sem conexão: não dá para saber se chegou pedido novo. A fila volta quando a internet voltar."
            : focus !== "tudo" ? "Nada nesse filtro agora." : "Tudo em dia. Os pedidos novos aparecem aqui assim que o cliente paga."}</p>
        </div>
      ) : null}

      {board ? peakBoard() : null}
      {!board && nowCount ? (
        <div className="cx-sec late">
          <h3 className="cx-sec-head"><span>Agir agora</span><Count n={nowCount} tone="bad" /><small>atrasados e avisos, o pior primeiro</small></h3>
          <div className="cx-list"><AnimatePresence initial={false} mode="popLayout">{loose.map(alertRow)}{groupedHot(late)}</AnimatePresence></div>
        </div>
      ) : null}
      {!board && risk.length ? (
        <div className="cx-sec risk">
          <h3 className="cx-sec-head"><span>De olho</span><Count n={risk.length} /><small>perto de passar do prazo</small></h3>
          <div className="cx-list"><AnimatePresence initial={false} mode="popLayout">{risk.map(hot)}</AnimatePresence></div>
        </div>
      ) : null}
      {parked.length ? (
        <div className="cx-sec park">
          <h3 className="cx-sec-head"><span>Lembretes</span><Count n={parked.length} /><small>você pediu para lembrar daqui a pouco</small></h3>
          <div className="cx-list"><AnimatePresence initial={false} mode="popLayout">{parked.map(parkedLine)}</AnimatePresence></div>
        </div>
      ) : null}
      {board && calmList.length ? (
        <div className="cx-calm">
          <strong>No prazo: {plural(calmList.length, "pedido andando normal", "pedidos andando normal")}</strong>
          <span className="cx-calm-bar" aria-hidden="true">
            {calmParts.map((c) => <i key={c.key} className={c.key} style={{ flexGrow: c.n }} />)}
          </span>
          <span className="cx-calm-key">{calmParts.map((c) => <em key={c.key} className={c.key}>{c.n} {c.label}</em>)}</span>
          <button type="button" className="btn sm" aria-expanded={showCalm} onClick={() => setShowCalm((v) => !v)}>{showCalm ? "Esconder lista" : "Ver lista"}</button>
        </div>
      ) : null}
      {calmList.length && (!board || showCalm) ? (
        <div className="cx-sec ok">
          <h3 className="cx-sec-head"><span>No prazo</span><Count n={ok.length} /><small>não precisa de você agora</small></h3>
          <div className="cx-lines"><AnimatePresence initial={false} mode="popLayout">{calmList.map(calm)}</AnimatePresence></div>
        </div>
      ) : null}
    </section>
  );
}

/** Menu "Mais" da linha curta: o que não cabe como botão (cuidar, lembrar, bônus, abrir). */
function RowMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", out);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("mousedown", out); };
  }, [open]);
  return (
    <div className="cx-menu" ref={box}>
      <button type="button" className="btn sm ghost cx-menu-btn" aria-label="Mais ações" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {open ? <div className="cx-menu-pop" role="menu" onClick={() => setOpen(false)}>{children}</div> : null}
    </div>
  );
}

/** Entrega que espera entregador (a central pode passar direto). Motoboy próprio da loja fica de fora. */
function waitsPartner(o: DeskOrder): boolean {
  return o.type === "entrega" && !o.partner_id && !o.own_delivery && ["aceito", "em_preparo", "pronto"].includes(o.status);
}

type Near = { id: string; name: string; meters: number; active: number };
const kmText = (m: number) => (m < 1000 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);

/** "Passar": os 3 entregadores livres mais perto da loja, num toque, sem abrir o pedido. */
function PassNearest({ orderId, busy, onAct }: {
  orderId: string; busy: string | null; onAct: (key: string, fn: () => PromiseLike<{ error: { message: string } | null }>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Near[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", out);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("mousedown", out); };
  }, [open]);
  const toggle = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    setList(null);
    setError(null);
    const { data, error: err } = await getSupabase().rpc("city_nearest_partners", { order_id: orderId });
    if (err) setError(err.message);
    else setList((data ?? []) as unknown as Near[]);
  };
  return (
    <div className="cx-pass" ref={box}>
      <button type="button" className="btn sm" aria-expanded={open} aria-haspopup="true" onClick={() => void toggle()}>Passar</button>
      {open ? (
        <div className="cx-pass-pop" role="group" aria-label="Entregadores livres mais perto da loja">
          <p className="cx-pass-title">Livres mais perto da loja</p>
          {error ? <p className="error">{error}</p>
            : !list ? <p className="cx-pass-empty">Procurando…</p>
            : !list.length ? <p className="cx-pass-empty">Ninguém livre perto agora. Ofereça + R$ 2,00 ou abra o pedido para escolher outro.</p>
            : list.map((p) => (
              <button key={p.id} type="button" className="cx-pass-opt" disabled={busy === orderId}
                onClick={() => { setOpen(false); onAct(orderId, () => getSupabase().rpc("city_assign_partner", { order_id: orderId, partner_id: p.id })); }}>
                <strong>{p.name}</strong>
                <span>{kmText(p.meters)} da loja · {p.active ? plural(p.active, "entrega em andamento", "entregas em andamento") : "sem entrega agora"}</span>
              </button>
            ))}
        </div>
      ) : null}
    </div>
  );
}

/** Lojas com vários atrasos: cozinha cheia num clique (mesma regra de antes). */
export function SlowStores({ slowStores, storesToday, watched, busy, onAct }: {
  slowStores: { store_id: string; store_name: string; late: number }[]; storesToday: StoreToday[]; watched: WatchItem[];
  busy: string | null; onAct: (key: string, fn: () => PromiseLike<{ error: { message: string } | null }>) => void;
}) {
  const slowIds = new Set(slowStores.map((s) => s.store_id));
  const todayOnly = storesToday.filter((s) => !slowIds.has(s.store_id) && s.late >= 2);
  if (!slowStores.length && !todayOnly.length) return null;
  return (
    <section className="cx-card" aria-label="Lojas atrasando">
      <h3 className="cx-card-head"><span>Lojas atrasando</span><Count n={slowStores.length + todayOnly.length} /></h3>
      <ul className="cx-stores">
        {slowStores.map((s) => {
          const today = storesToday.find((t) => t.store_id === s.store_id);
          const busyNow = watched.find((i) => i.store_id === s.store_id)?.busy_extra_minutes ?? 0;
          return (
            <li key={s.store_id} className="now">
              <div><strong>{s.store_name}</strong>
                <span>{plural(s.late, "atrasado agora", "atrasados agora")}{today ? ` · ${today.late} de ${today.ready} hoje` : ""}{busyNow ? ` · cozinha cheia +${busyNow} min` : ""}</span></div>
              {busyNow < 20 ? (
                <button className="btn sm" disabled={busy === s.store_id} title="Aumenta o prazo que o cliente vê nos pedidos novos, por 2 horas"
                  onClick={() => onAct(s.store_id, () => getSupabase().rpc("store_set_busy", { store: s.store_id, extra_minutes: 20, hours: 2 }))}>Cozinha cheia +20 min</button>
              ) : null}
            </li>
          );
        })}
        {todayOnly.map((s) => (
          <li key={s.store_id}><div><strong>{s.store_name}</strong><span>{s.late} de {s.ready} pedidos de hoje passaram do prazo · vale conversar com a loja</span></div></li>
        ))}
      </ul>
    </section>
  );
}

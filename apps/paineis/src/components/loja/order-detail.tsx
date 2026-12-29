"use client";

import { Ico } from "@/components/viz";
import { ORDER_STATUS_LABEL, OTHER_CANCEL_REASON, STORE_CANCEL_REASONS, cancelReasonText, clockBR, formatBRL, storeCourierLine, storePrimaryAction, type AcceptStep } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { RUSH_DONE_TEXT, isChatOpen, canReportMissingItem, canRushOrder, itemExtraLines, deliveryCodeResult, issueTextForStore, scheduleText } from "@app/shared";
import { MissingItemForm } from "./missing-item";
import { TrackLinkButton } from "@/components/pedidos/track-link";
import { StoreOrderChat } from "./order-chat";
import { columnOf, paymentText, styleOf, type StoreOrder } from "./orders-data";
import { useStorePrinters } from "./printers-page";
import { RowMenu } from "@/components/ui";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const STEPS = [
  { label: "Aceito", status: "aceito" },
  { label: "Preparo", status: "em_preparo" },
  { label: "Pronto", status: "pronto" },
  { label: "Em rota", status: "coletado" },
] as const;

// A loja não recebe o telefone do cliente: quem fala com o cliente é a central.
type Customer = { name: string; orders_here: number };

/** Botão principal de cada etapa (mesmos textos do protótipo). */
export const primaryAction = (o: StoreOrder) => storePrimaryAction(o, "Aceitar e imprimir");

/**
 * Botão principal levando em conta o tempo de aceite: passou do tempo, "Aceitar" some e, no pedido do app, vira
 * "Perguntar ao cliente se ainda quer" (decisão de 29/12). Esperando a resposta ou cancelando, não há botão.
 */
export type CardAction = { label: string; short: string; kind: "accept" | "advance" | "complete" | "ask" };
export function actionFor(o: StoreOrder, step: AcceptStep | null | undefined): CardAction | null {
  const a = primaryAction(o);
  if (a?.kind !== "accept" || !step || step.kind === "accept") return a;
  return step.kind === "ask" ? { label: "Perguntar ao cliente se ainda quer", short: "Perguntar", kind: "ask" } : null;
}

export async function runAction(o: StoreOrder, kind: "accept" | "advance" | "ask"): Promise<string | null> {
  const sb = getSupabase();
  if (kind === "ask") {
    const { data, error } = await sb.rpc("store_ask_customer", { order_id: o.id });
    if (error) throw new Error(error.message);
    return data ? clockBR(String(data)) : null;
  }
  const { error } = kind === "accept"
    ? await sb.rpc("store_accept_order", { order_id: o.id })
    : await sb.rpc("store_advance_order", { order_id: o.id });
  if (error) throw new Error(error.message);
  return null;
}

type Mode = "none" | "reject" | "cancel" | "code" | "missing";

/** startMode abre o pedido já no passo certo: "code" para pedir o código, "reject" para recusar. */
export function OrderDetail({ order, onChanged, startMode = "none", countdown, now = 0 }: {
  order: StoreOrder; onChanged: () => void; startMode?: Mode;
  /** "Cancela sozinho em…" do pedido novo, igual ao do cartão */
  countdown?: AcceptStep | null;
  /** Hora atual do quadro (atualiza sozinha); 0 = não mostra a pressa recente. */
  now?: number;
}) {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [mode, setMode] = useState<Mode>(startMode);
  const [text, setText] = useState("");
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printed, setPrinted] = useState(false);
  // Loja com várias impressoras: dá para reimprimir em todas ou só em uma (ex.: só na cozinha)
  const stations = (useStorePrinters(order.store_id) ?? []).filter((p) => p.active);
  const reprint = async (printerId?: string) => {
    const { error: e } = await sb.from("print_jobs").insert({ city_id: order.city_id, store_id: order.store_id, order_id: order.id, reason: "reimpressao", printer_id: printerId ?? null });
    if (e) setError(e.message.startsWith("Este pedido não tem itens") ? e.message : "Não deu para mandar imprimir"); else setPrinted(true);
  };
  const [rushed, setRushed] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(order.id);

  // Trocou de pedido: limpa o que estava digitado
  if (shownFor !== order.id) {
    setShownFor(order.id);
    setMode(startMode);
    setText("");
    setChoice("");
    setError(null);
    setPrinted(false);
    setRushed(null);
    setCustomer(null);
  }

  useEffect(() => {
    let active = true;
    getSupabase().rpc("order_customer", { order_id: order.id }).then(({ data }) => {
      if (active && data) setCustomer(data as unknown as Customer);
    });
    return () => {
      active = false;
    };
  }, [order.id]);

  const rush = async () => {
    setBusy(true);
    const { data, error: err } = await getSupabase().rpc("store_rush_order", { order_id: order.id });
    setBusy(false);
    setError(err ? err.message : null);
    setRushed(err ? null : RUSH_DONE_TEXT[String(data)] ?? "Pressa pedida.");
  };

  // Motoboy não chegou: o servidor confere os minutos combinados e avisa a central com prioridade
  const courierLate = async () => {
    setBusy(true);
    const { error: err } = await getSupabase().rpc("store_courier_late", { order_id: order.id });
    setBusy(false);
    setError(err ? err.message : null);
    setRushed(err ? null : "Central avisada com prioridade. Se preferir não esperar, toque em Problema para cancelar sem taxa.");
  };

  const st = styleOf(order.status);
  const pay = paymentText(order);
  // Pronto para o entregador do app, mas ninguém aceitou ainda: não há a quem entregar
  const noCourierYet = order.status === "pronto" && order.type === "entrega" && !order.own_delivery && !order.courier;
  const action = noCourierYet ? null : actionFor(order, order.status === "enviado_loja" ? countdown : null);
  const launched = order.source !== "app" && order.source !== "reenvio";
  const rushedAt = order.rush_at && now && now - Date.parse(order.rush_at) < 5 * 60_000 ? hm.format(new Date(order.rush_at)) : null;
  const reached = new Set(order.order_events.map((e) => e.status));
  const at = (s: string) => order.order_events.find((e) => e.status === s)?.at;
  const col = columnOf(order.status);
  const cancelNote = [...order.order_events].reverse().find((e) => e.note)?.note;
  const addr = order.address_snapshot;

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError(null);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { setError(e.message); return false; }
    setMode("none");
    setText("");
    setChoice("");
    onChanged();
    return true;
  };

  const primary = async () => {
    if (!action) return;
    // Pedido sem código (regra da cidade): finaliza direto
    if (action.kind === "complete" && order.delivery_code_required) { setMode("code"); return; }
    if (action.kind === "complete") {
      await run(async () => deliveryCodeResult(await getSupabase().rpc("complete_order", { order_id: order.id, code: "" })));
      return;
    }
    setBusy(true);
    setError(null);
    try { await runAction(order, action.kind); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const sb = getSupabase();
  return (
    <section className="detail" aria-label={`Pedido ${order.number}`}>
      <div className="detail-head">
        <div>
          <div className="muted small-up">{order.scheduled_for ? `Agendado para ${scheduleText(order.scheduled_for)}` : `Feito às ${hm.format(new Date(order.created_at))}`}</div>
          <div className="detail-num">#{order.number}</div>
        </div>
        <span className="tag st-tag" style={{ ["--st" as string]: st.fg }}>{col ? st.label : ORDER_STATUS_LABEL[order.status]}</span>
      </div>

      {(() => {
        const c = storeCourierLine(order);
        return c ? <div className={`bcard-courier ${c.tone}`} role="status"><Ico name="moto" size={14} className="ii" />{c.text}</div> : null;
      })()}

      {countdown && order.status === "enviado_loja" ? <div className={`bcard-countdown ${countdown.level}`} role="timer"><Ico name="ampulheta" size={14} className="ii" />{countdown.text}</div> : null}
      {countdown?.kind === "ask" && order.status === "enviado_loja" ? (
        <p className="muted small-up">O cliente recebe no app a pergunta “Você ainda quer?”. Se ele disser Sim, o pedido entra direto em preparo e imprime. Se disser Não ou não responder, cancela e o dinheiro volta para ele.</p>
      ) : null}

      {col && col !== "novos" && (
        <div className="steps">
          {STEPS.filter((s) => order.type === "entrega" || s.status !== "coletado").map((s) => (
            <div key={s.status} className="step">
              <div className="bar" data-on={reached.has(s.status) ? "1" : undefined} />
              <span>{s.label}</span>
              <span className="muted">{at(s.status) ? hm.format(new Date(at(s.status)!)) : ""}</span>
            </div>
          ))}
        </div>
      )}
      {!col && cancelNote ? <div className="tip"><strong>{ORDER_STATUS_LABEL[order.status]}</strong><span>{cancelNote}</span></div> : null}

      <div className="who">
        <div className="avatar">{(customer?.name ?? "?").split(" ").map((w) => w[0]).slice(0, 2).join("")}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong>{customer?.name ?? "…"}</strong>{" "}
          {customer ? <span className="muted small-up">{customer.orders_here <= 1 ? "primeiro pedido aqui" : `${customer.orders_here}º pedido`}</span> : null}
          <div className="muted small-up">
            {order.type === "entrega" && addr
              ? `${addr.street}${addr.number ? `, ${addr.number}` : ""}${addr.complement ? ` (${addr.complement})` : ""} · ${addr.neighborhood ?? ""}${addr.reference ? ` · ${addr.reference}` : ""}`
              : "Retirada no balcão"}
          </div>
          <div className="muted small-up">{!isChatOpen(order.status) ? "Precisa falar com o cliente? Chame a central."
            : launched ? "Pedido lançado por telefone ou WhatsApp." : "Para falar com o cliente, use a conversa aqui embaixo."}</div>
        </div>
      </div>

      <div className="items">
        {order.order_items.map((i) => (
          <div key={i.id} className="item">
            <strong>{i.quantity}×</strong>
            <div className="flex-1">
              <div>{i.product_snapshot?.name}</div>
              {i.options_snapshot?.length ? <div className="muted small-up">{i.options_snapshot.map((o) => o.name).join(", ")}</div> : null}
              {itemExtraLines(i.product_snapshot).map((l) => <div key={l} className="muted small-up">{l}</div>)}
              {i.product_snapshot?.notes ? <div className="obs"><Ico name="lapis" size={14} className="ii" />{i.product_snapshot.notes}</div> : null}
            </div>
            <span>{formatBRL(i.total_cents)}</span>
          </div>
        ))}
        {order.notes ? <div className="obs"><Ico name="lapis" size={14} className="ii" />“{order.notes}”</div> : null}
      </div>

      <div className="totals">
        <div><span>Subtotal</span><span>{formatBRL(order.subtotal_cents)}</span></div>
        {order.type === "entrega" && <div><span>Entrega</span><span>{order.delivery_fee_cents ? formatBRL(order.delivery_fee_cents) : "Grátis"}</span></div>}
        {order.discount_cents > 0 && <div><span>Cupom {order.coupons?.code ?? ""}</span><span>− {formatBRL(order.discount_cents)}</span></div>}
        {order.cashback_used_cents > 0 && <div><span>Saldo do cliente no app</span><span>− {formatBRL(order.cashback_used_cents)}</span></div>}
        <div className="total"><span>Total</span><span>{formatBRL(order.total_cents)}</span></div>
        <div className={`pay ${pay.paid ? "paid" : "due"}`}>{pay.long}</div>
      </div>

      {order.order_issues?.map((i) => <div key={i.id} className="tip"><strong>Item que faltou</strong><span>{issueTextForStore(i)}</span></div>)}
      {col && order.source !== "app" ? <TrackLinkButton orderId={order.id} number={order.number} small /> : null}
      {col ? <StoreOrderChat orderId={order.id} status={order.status} type={order.type} launched={launched} /> : null}
      {error ? <p className="error">{error}</p> : null}
      {rushed ? <p><span className="ok-msg">{rushed}</span></p> : null}

      {mode === "code" && (
        <div className="inline-form">
          <label className="field">Código de entrega (4 números que o cliente tem no app)
            <input value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoFocus aria-label="Código de entrega" />
          </label>
          <div className="row-left">
            <button className="btn" onClick={() => setMode("none")}>Voltar</button>
            <button className="btn primary" disabled={text.length !== 4 || busy}
              onClick={() => run(async () => deliveryCodeResult(await sb.rpc("complete_order", { order_id: order.id, code: text })))}>Confirmar entrega</button>
          </div>
        </div>
      )}
      {(mode === "reject" || mode === "cancel") && (
        <div className="inline-form">
          <label className="field">{mode === "reject" ? "Por que recusar? (o cliente vê)" : "Por que cancelar? (o cliente vê)"}
            <select className="input" value={choice} onChange={(e) => { setChoice(e.target.value); setText(cancelReasonText(e.target.value, "")); }} autoFocus aria-label="Motivo">
              <option value="">Escolha o motivo</option>
              {STORE_CANCEL_REASONS.map((q) => <option key={q} value={q}>{q}</option>)}
            </select>
          </label>
          {choice === OTHER_CANCEL_REASON ? (
            <label className="field">Qual motivo?
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={140} placeholder="Escreva o motivo" aria-label="Outro motivo" />
            </label>
          ) : null}
          {mode === "cancel" && pay.paid ? <p className="muted small-up">O reembolso do cliente vai para a aprovação da cidade.</p> : null}
          <div className="row-left">
            <button className="btn" onClick={() => setMode("none")}>Voltar</button>
            <button className="btn danger" disabled={!text.trim() || busy}
              onClick={() => run(() => mode === "reject"
                ? sb.rpc("store_reject_order", { order_id: order.id, reason: text })
                : sb.rpc("store_cancel_order", { order_id: order.id, reason: text }))}>
              {mode === "reject" ? "Recusar pedido" : "Cancelar pedido"}
            </button>
          </div>
        </div>
      )}

      {mode === "missing" && (
        <MissingItemForm order={order} onBack={() => setMode("none")} onDone={(t) => { setMode("none"); setRushed(t); onChanged(); }} />
      )}

      {mode === "none" && (
        <div className="actions">
          {canReportMissingItem(order) && <button className="btn" onClick={() => setMode("missing")}>Faltou item</button>}
          {order.status === "enviado_loja" && <button className="btn" onClick={() => setMode("reject")}>Recusar</button>}
          {["aceito", "em_preparo", "pronto"].includes(order.status) && <button className="btn" onClick={() => setMode("cancel")}>Cancelar pedido</button>}
          {order.status === "pronto" && order.type === "entrega" && !order.own_delivery && order.courier && !order.courier.atStoreAt && (
            <button className="btn" onClick={() => void courierLate()} disabled={busy || !!rushed}>Motoboy não chegou</button>
          )}
          {canRushOrder(order) && (rushedAt && !rushed
            ? <span className="rush-done small-up">Pressa pedida às {rushedAt}</span>
            : <button className="btn" onClick={() => void rush()} disabled={busy || !!rushed}>Pedir pressa</button>)}
          {col && col !== "novos" && (stations.length > 1 ? (
            <RowMenu label="Imprimir de novo" text={printed ? "Enviado à impressora" : "Imprimir"} items={[
              { label: "Em todas as impressoras", onClick: () => void reprint() },
              ...stations.map((p) => ({ label: `Só ${p.name}`, onClick: () => void reprint(p.id) })),
            ]} />
          ) : (
            <button className="btn" disabled={printed} title="Imprimir de novo" onClick={() => void reprint()}><Ico name="impressora" size={14} className="ii" />{printed ? "Enviado" : "Imprimir"}</button>
          ))}
          {action && <button className="btn primary grow" onClick={primary} disabled={busy}>{action.label}</button>}
          {noCourierYet ? <p className="muted small-up wait-courier">Ainda procurando entregador. Quando um aceitar, aparece aqui o botão para entregar o pedido a ele.</p> : null}
        </div>
      )}
    </section>
  );
}

"use client";
import { elapsedText } from "@app/shared";

// Detalhe completo do pedido (central e loja), inspirado na tela "Visualizar" do painel antigo:
// itens com adicionais, conta (subtotal, entrega, descontos, total), pagamento, cliente,
// loja e entregador com WhatsApp, impressão completa ou só da cozinha e o histórico com quem fez.
import { Ico } from "@/components/viz";
import { HOLDER_LABEL, formatBRL, paymentWithKind, plural } from "@app/shared";
import { useEffect, useState } from "react";
import { PrivatePhone } from "@/components/private-phone";
import { getSupabase } from "@/lib/supabase";
import { OrderBadges } from "./badges";
import { SOURCE_LABEL, dayHm, hm, minutesBetween, payLabel, statusInfo } from "./status";

type Addr = { street?: string | null; number?: string | null; complement?: string | null; reference?: string | null; neighborhood?: string | null } | null;
export type OrderFull = {
  id: string; number: number; status: string; type: "entrega" | "retirada"; source: string; created_at: string; updated_at: string;
  address: Addr; subtotal_cents: number; delivery_fee_cents: number; service_fee_cents: number; discount_cents: number;
  cashback_used_cents: number; total_cents: number; commission_cents: number | null; payment_method: string;
  change_for_cents: number | null; notes: string | null; cancel_reason: string | null; has_drink: boolean; first_order: boolean;
  coupon_code: string | null; launched_by: string | null;
  // lidos à parte da tabela (aba Pagamentos, 23/12)
  card_kind?: string | null; on_delivery_holder?: "loja" | "operacao" | null;
  // Os telefones chegam escondidos ("(62) 9••••-1234"). O número inteiro sai pelo botão Ver número, com registro.
  store: { id: string; name: string; address: string | null; phone: string | null; owner_id: string | null };
  customer: { id: string | null; name: string; phone: string | null; orders_in_city: number } | null;
  partner: { id: string; name: string | null; phone: string | null } | null;
  items: { name: string; notes: string | null; quantity: number; unit_price_cents: number; total_cents: number; options: { name: string; price_cents?: number; group?: string }[]; is_drink: boolean }[];
  payment: { method: string; status: string; gateway: string; gateway_id: string | null; amount_cents: number; invoice_url: string | null;
    refund: { status: string; amount_cents: number; reason: string; at: string } | null } | null;
  events: { status: string; at: string; note: string | null; by: string; by_role: string }[];
};

const PAY_STATUS: Record<string, string> = {
  pendente: "Pendente", confirmado: "Confirmado", falhou: "Falhou", estornado: "Devolvido ao cliente", expirado: "Expirou sem pagar",
};
const REFUND_STATUS: Record<string, string> = {
  aguardando_aprovacao: "Esperando aprovação da cidade", pendente: "Em andamento", feito: "Devolvido", falhou: "Falhou",
};
const ROLE: Record<string, string> = { sistema: "Sistema", cliente: "Cliente", entregador: "Entregador", loja: "Loja", central: "Central" };
const CLOSED = ["entregue", "cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"];

export function addressLine(a: Addr) {
  if (!a) return "Retirada no balcão";
  return `${a.street ?? ""}${a.number ? `, ${a.number}` : ""}${a.complement ? ` (${a.complement})` : ""} · ${a.neighborhood ?? ""}${a.reference ? ` · ${a.reference}` : ""}`;
}

export function useOrderFull(orderId: string, version = 0) {
  const [data, setData] = useState<{ id: string; order: OrderFull | null; error: string | null } | null>(null);
  useEffect(() => {
    let active = true;
    Promise.all([
      getSupabase().rpc("order_full", { order_id: orderId }),
      getSupabase().from("orders").select("card_kind, on_delivery_holder").eq("id", orderId).maybeSingle(),
    ]).then(([{ data: d, error }, { data: extra }]) => {
      const order = d ? ({ ...(d as unknown as OrderFull), ...(extra ?? {}) } as OrderFull) : null;
      if (active) setData({ id: orderId, order, error: error?.message ?? null });
    });
    return () => { active = false; };
  }, [orderId, version]);
  return data?.id === orderId ? data : null;
}

/** Comanda para imprimir no navegador (completa ou só cozinha, sem valores). */
function printOrder(o: OrderFull, kitchen: boolean) {
  const w = window.open("", "_blank", "width=380,height=640");
  if (!w) return;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const items = o.items.map((i) => `
    <div class="it"><b>${i.quantity}x ${esc(i.name)}</b>${kitchen ? "" : `<span>${formatBRL(i.total_cents)}</span>`}</div>
    ${i.options?.length ? `<div class="op">${i.options.map((x) => esc(x.name)).join(", ")}</div>` : ""}
    ${i.notes ? `<div class="op">Obs: ${esc(i.notes)}</div>` : ""}`).join("");
  const money = kitchen ? "" : `
    <hr><div class="it"><span>Subtotal</span><span>${formatBRL(o.subtotal_cents)}</span></div>
    ${o.type === "entrega" ? `<div class="it"><span>Entrega</span><span>${formatBRL(o.delivery_fee_cents)}</span></div>` : ""}
    ${o.discount_cents + o.cashback_used_cents > 0 ? `<div class="it"><span>Descontos</span><span>- ${formatBRL(o.discount_cents + o.cashback_used_cents)}</span></div>` : ""}
    <div class="it big"><span>TOTAL</span><span>${formatBRL(o.total_cents)}</span></div>
    <div>${esc(paymentWithKind(payLabel(o.payment_method), o.card_kind))}${o.change_for_cents ? ` · troco para ${formatBRL(o.change_for_cents)}` : ""}</div>
    <hr><div><b>${esc(o.customer?.name ?? "Cliente")}</b>${o.customer?.phone ? ` · ${esc(o.customer.phone)}` : ""}</div>
    <div>${esc(addressLine(o.address))}</div>`;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Pedido #${o.number}</title><style>
    body{font:13px/1.35 monospace;width:72mm;margin:0 auto;padding:8px}h1{font-size:18px;margin:0 0 4px;text-align:center}
    .it{display:flex;justify-content:space-between;gap:8px}.op{padding-left:12px;font-size:12px}.big{font-size:16px;font-weight:bold}
    hr{border:0;border-top:1px dashed #000}</style></head><body>
    <h1>${esc(o.store.name)}</h1><div style="text-align:center">${kitchen ? "COZINHA · " : ""}Pedido #${o.number} · ${dayHm(o.created_at)}</div>
    <div style="text-align:center"><b>${o.type === "entrega" ? "ENTREGA" : "RETIRADA NO BALCÃO"}</b>${o.has_drink ? " · TEM BEBIDA" : ""}</div><hr>
    ${items}${o.notes ? `<hr><div><b>Obs:</b> ${esc(o.notes)}</div>` : ""}${money}
    <script>window.onload=function(){window.print();setTimeout(function(){window.close()},300)}</script></body></html>`);
  w.document.close();
}

export function OrderFullView({ order: o, mode }: { order: OrderFull; mode: "cidade" | "loja" }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const st = statusInfo(o.status);
  const closed = CLOSED.includes(o.status);
  const events = o.events.filter((e) => e.status !== "criado");
  const lastAt = o.events.length ? o.events[o.events.length - 1]!.at : o.created_at;
  const totalMin = minutesBetween(o.created_at, closed ? lastAt : now);
  const firstName = (o.customer?.name ?? "").split(" ")[0] || "";
  const city = mode === "cidade";
  const discounts = o.discount_cents + o.cashback_used_cents;

  return (
    <>
      <div className="card full-head">
        <div className="row">
          <span className="tag st-tag" style={{ ["--st" as string]: st.fg }}>{st.label}</span>
          <span className="muted small-up">{dayHm(o.created_at)} · {closed ? `atendido em ${elapsedText(totalMin)}` : `há ${elapsedText(totalMin)}`}</span>
        </div>
        <div className="row-left wrap">
          <OrderBadges hasDrink={o.has_drink} firstOrder={o.first_order} source={o.source} refunded={o.payment?.refund?.status === "feito"} />
          <span className="muted small-up">{SOURCE_LABEL[o.source] ?? o.source}{o.launched_by ? ` por ${o.launched_by}` : ""}</span>
        </div>
        {o.cancel_reason ? <p className="error">{o.cancel_reason}</p> : null}
      </div>

      <div className="card people-grid">
        <div>
          <div className="muted small-up">Cliente</div>
          <strong>{o.customer?.name ?? "Cliente"}</strong>
          <PrivatePhone key={`c-${o.id}`} masked={o.customer?.phone} person={city ? o.customer?.id : null} orderId={o.id} whatsappLabel="WhatsApp do cliente"
            text={`Olá ${firstName}, aqui é da central de entregas sobre o seu pedido #${o.number}.`} />
          <div className="muted small-up">{o.customer?.orders_in_city ? `${plural(o.customer.orders_in_city, "pedido entregue", "pedidos entregues")} na cidade` : "Ainda sem pedido entregue"}</div>
          <div className="small-up">{addressLine(o.address)}</div>
        </div>
        {mode === "cidade" ? (
          <div>
            <div className="muted small-up">Loja</div>
            <strong>{o.store.name}</strong>
            {o.store.address ? <div className="muted small-up">{o.store.address}</div> : null}
            <PrivatePhone key={`s-${o.id}`} masked={o.store.phone} person={o.store.owner_id} orderId={o.id} whatsappLabel="Avisar a loja"
              text={`Olá, chegou o pedido #${o.number}. Precisa de ajuda para aceitar pelo painel?`} />
          </div>
        ) : null}
        {o.type === "entrega" ? (
          <div>
            <div className="muted small-up">Entregador</div>
            <strong>{o.partner?.name ?? "Sem entregador ainda"}</strong>
            <PrivatePhone key={`p-${o.id}-${o.partner?.id}`} masked={o.partner?.phone} person={city ? o.partner?.id : null} orderId={o.id} whatsappLabel="WhatsApp do entregador"
              text={`Olá, sobre o pedido #${o.number} (${o.store.name}).`} />
          </div>
        ) : null}
      </div>

      <div className="card">
        <div className="row"><h2>Itens</h2>
          <div className="row-left">
            <button className="btn sm" onClick={() => printOrder(o, false)}>Imprimir completa</button>
            <button className="btn sm" onClick={() => printOrder(o, true)}>Imprimir cozinha</button>
          </div>
        </div>
        <div className="items">
          {o.items.map((i, k) => (
            <div key={k} className="item">
              <strong>{i.quantity}×</strong>
              <div className="flex-1">
                <div>{i.name}{i.is_drink ? <span className="tag badge-drink ml-4">Bebida</span> : null}</div>
                {i.options?.length ? <div className="muted small-up">{optionsText(i)}</div> : null}
                {i.notes ? <div className="obs"><Ico name="lapis" size={14} className="ii" />{i.notes}</div> : null}
              </div>
              <span>{formatBRL(i.total_cents)}</span>
            </div>
          ))}
          {o.notes ? <div className="obs"><Ico name="lapis" size={14} className="ii" />“{o.notes}”</div> : null}
        </div>
        <div className="totals">
          <div><span>Subtotal</span><span>{formatBRL(o.subtotal_cents)}</span></div>
          {o.type === "entrega" ? <div><span>Taxa de entrega</span><span>{o.delivery_fee_cents ? formatBRL(o.delivery_fee_cents) : "Grátis"}</span></div> : null}
          {o.service_fee_cents ? <div><span>Taxa de serviço</span><span>{formatBRL(o.service_fee_cents)}</span></div> : null}
          {o.discount_cents ? <div><span>Cupom {o.coupon_code ?? ""}</span><span>− {formatBRL(o.discount_cents)}</span></div> : null}
          {o.cashback_used_cents ? <div><span>Saldo/cashback usado</span><span>− {formatBRL(o.cashback_used_cents)}</span></div> : null}
          <div className="total"><span>Total</span><span>{formatBRL(o.total_cents)}</span></div>
          {discounts === 0 && !o.coupon_code ? <div className="muted small-up"><span>Sem cupom ou desconto</span></div> : null}
          {mode === "cidade" && o.commission_cents != null ? <div className="muted small-up"><span>Comissão da cidade</span><span>{formatBRL(o.commission_cents)}</span></div> : null}
        </div>
      </div>

      <div className="card">
        <h2>Pagamento</h2>
        <p><strong>{paymentWithKind(payLabel(o.payment_method), o.card_kind)}</strong>{o.payment ? ` · ${PAY_STATUS[o.payment.status] ?? o.payment.status}` : ""}</p>
        {o.on_delivery_holder && o.type === "entrega" && (o.payment_method === "dinheiro_entrega" || o.payment_method === "cartao_entrega")
          ? <p className="muted small-up">{HOLDER_LABEL[o.on_delivery_holder]}</p> : null}
        {o.change_for_cents ? <p>Troco para {formatBRL(o.change_for_cents)}: levar {formatBRL(o.change_for_cents - o.total_cents)}</p> : null}
        {o.payment?.gateway_id ? <p className="muted small-up">Código no {o.payment.gateway === "asaas" ? "Asaas" : o.payment.gateway}: {o.payment.gateway_id}</p> : null}
        {o.payment?.invoice_url ? <a className="linkbtn small-up" href={o.payment.invoice_url} target="_blank" rel="noreferrer">Abrir cobrança</a> : null}
        {o.payment?.refund ? (
          <p className="warn-text">Reembolso de {formatBRL(o.payment.refund.amount_cents)}: {REFUND_STATUS[o.payment.refund.status] ?? o.payment.refund.status} · {o.payment.refund.reason}</p>
        ) : <p className="muted small-up">Nenhum reembolso.</p>}
      </div>

      <div className="card">
        <h2>Histórico</h2>
        <ul className="timeline history">
          {events.map((e, i) => {
            const next = events[i + 1]?.at;
            const stay = minutesBetween(e.at, next ?? (closed ? e.at : now));
            return (
              <li key={i}>
                <span className="muted">{hm(e.at)}</span>{" "}
                <strong>{e.note ?? statusInfo(e.status).label}</strong>
                <span className="muted small-up"> · {ROLE[e.by_role] ?? e.by_role}{e.by_role !== "sistema" ? ` (${e.by.replace(/\s*\(teste\)/i, "")})` : ""}
                  {!next && closed ? "" : ` · ${stay} min ${next ? "neste passo" : "até agora"}`}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

/**
 * Opções do item. Adicional (borda, bacon) aparece com "+R$"; sabor de pizza não é somado (vale o preço
 * do sabor), então aparece só com o preço, sem o "+", para a central não achar que a conta está errada.
 */
function optionsText(i: { unit_price_cents: number; options: { name: string; price_cents?: number; group?: string }[] }) {
  const byGroup = new Map<string, number>();
  for (const x of i.options) byGroup.set(x.group ?? "", (byGroup.get(x.group ?? "") ?? 0) + (x.price_cents ?? 0));
  return i.options.map((x) => {
    if (!x.price_cents) return x.name;
    const notAdded = (byGroup.get(x.group ?? "") ?? 0) > i.unit_price_cents;
    return `${x.name} (${notAdded ? "" : "+"}${formatBRL(x.price_cents)})`;
  }).join(", ");
}

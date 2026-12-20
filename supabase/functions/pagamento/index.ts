// Cria (ou devolve) a cobrança Pix/cartão de um pedido que está aguardando pagamento.
// Chamado pelo app do cliente com o login dele. O pedido só vai para a loja quando o gateway avisa
// (asaas-webhook ou mercadopago-webhook). O gateway é o da cidade do pedido, gravado no pagamento.
import { asaas, cors, db, getUser, hasAsaas, json, now, simulationFor, toReais, todaySP } from "../_shared/asaas.ts";
import { hasMercadoPago, mercadoPago } from "../_shared/mercadopago.ts";

type Payment = {
  id: string; order_id: string; gateway: string; gateway_id: string | null; method: string; amount_cents: number; status: string;
  split: { store_cents?: number; store_wallet?: string | null }; pix_payload: string | null; pix_image: string | null;
  invoice_url: string | null; expires_at: string | null;
};
type Order = { id: string; number: number; status: string; customer_id: string; stores: { name: string } | null };
type Profile = { full_name: string | null; cpf: string | null; phone: string | null; gateway_customer_id: string | null };

const view = (p: Payment, orderStatus: string, extra: Record<string, unknown> = {}) => ({
  order_status: orderStatus, payment_status: p.status, method: p.method, amount_cents: p.amount_cents,
  pix_payload: p.pix_payload, pix_image: p.pix_image, invoice_url: p.invoice_url, expires_at: p.expires_at, ...extra,
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const { order_id, simulate } = await req.json().catch(() => ({}));
    if (typeof order_id !== "string" || !/^[0-9a-f-]{36}$/i.test(order_id)) return json({ error: "Pedido não informado" }, 400);

    const user = await getUser(req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "");
    if (!user) return json({ error: "Faça login primeiro" }, 401);

    const order = await db.one<Order>("orders", `id=eq.${order_id}&select=id,number,status,customer_id,stores(name)`);
    if (!order || order.customer_id !== user.id) return json({ error: "Pedido não encontrado" }, 404);
    let pay = await db.one<Payment>("payments", `order_id=eq.${order.id}&select=*`);
    if (!pay) return json({ error: "Pagamento não encontrado" }, 404);

    if (order.status !== "aguardando_pagamento" || pay.status !== "pendente") return json(view(pay, order.status));

    // ---- Modo de teste local (gateway da cidade sem chave) ----
    const isMp = pay.gateway === "mercado_pago";
    const hasKey = isMp ? hasMercadoPago() : hasAsaas();
    if (!hasKey) {
      if (!simulationFor(hasKey)) return json({ error: "Pagamento online ainda não configurado" }, 503);
      if (!pay.gateway_id) {
        pay = (await db.update<Payment>("payments", `id=eq.${pay.id}`, {
          gateway_id: `sim_${crypto.randomUUID()}`,
          pix_payload: pay.method === "pix_online" ? `00020126SIMULADO-PEDIDO-${order.number}-NAO-PAGUE` : null,
          updated_at: now(),
        }))!;
      }
      if (simulate) {
        await db.rpc("payment_event", { gateway_id: pay.gateway_id, event: "PAYMENT_RECEIVED", amount_cents: pay.amount_cents });
        const o2 = await db.one<{ status: string }>("orders", `id=eq.${order.id}&select=status`);
        const p2 = await db.one<Payment>("payments", `id=eq.${pay.id}&select=*`);
        return json(view(p2!, o2!.status, { simulated: true }));
      }
      return json(view(pay, order.status, { simulated: true }));
    }

    // ---- Mercado Pago ----
    if (isMp) {
      if (!pay.gateway_id) pay = await chargeMercadoPago(pay, order, user);
      return json(view(pay, order.status));
    }

    // ---- Asaas ----
    if (!pay.gateway_id) {
      const prof = await db.one<Profile>("profiles", `id=eq.${user.id}&select=full_name,cpf,phone,gateway_customer_id`);
      let customerId = prof?.gateway_customer_id ?? null;
      if (!customerId) {
        const c = await asaas<{ id: string }>("/customers", {
          method: "POST",
          body: {
            name: prof?.full_name, cpfCnpj: prof?.cpf, externalReference: user.id, notificationDisabled: true,
            mobilePhone: prof?.phone ? prof.phone.replace(/^\+?55/, "") : undefined,
          },
        });
        customerId = c.id;
        await db.update("profiles", `id=eq.${user.id}`, { gateway_customer_id: customerId });
      }

      const split = pay.split?.store_wallet && (pay.split.store_cents ?? 0) > 0
        ? [{ walletId: pay.split.store_wallet, fixedValue: toReais(pay.split.store_cents!) }]
        : undefined;
      const charge = await asaas<{ id: string; invoiceUrl: string }>("/payments", {
        method: "POST",
        body: {
          customer: customerId,
          billingType: pay.method === "pix_online" ? "PIX" : "CREDIT_CARD",
          value: toReais(pay.amount_cents),
          dueDate: todaySP(),
          externalReference: order.id,
          description: `Pedido #${order.number} - ${order.stores?.name ?? "loja"}`,
          split,
        },
      });

      let pix: { payload?: string; encodedImage?: string } = {};
      if (pay.method === "pix_online") pix = await asaas(`/payments/${charge.id}/pixQrCode`);

      pay = (await db.update<Payment>("payments", `id=eq.${pay.id}`, {
        gateway_id: charge.id, invoice_url: charge.invoiceUrl ?? null,
        pix_payload: pix.payload ?? null, pix_image: pix.encodedImage ?? null, updated_at: now(),
      }))!;
    }
    return json(view(pay, order.status));
  } catch (e) {
    console.error("pagamento", e);
    return json({ error: e instanceof Error ? e.message : "Erro no pagamento" }, 500);
  }
});

/** Prazo no formato que o Mercado Pago pede (com fuso). */
const mpDate = (d: Date) => d.toISOString().replace("Z", "+00:00");

/**
 * Cobrança pelo Mercado Pago. Pix: pagamento direto, devolve o copia e cola e o QR Code.
 * Cartão: página de pagamento do Mercado Pago (Checkout Pro), só com cartão, 1 parcela.
 * Sem divisão automática nesta versão: a parte da loja vai no repasse.
 */
async function chargeMercadoPago(pay: Payment, order: Order, user: { id: string; email: string | null }): Promise<Payment> {
  const description = `Pedido #${order.number} - ${order.stores?.name ?? "loja"}`;
  const base = Deno.env.get("SUPABASE_URL") ?? "";
  // O Mercado Pago só aceita endereço público para os avisos
  const notification_url = base.startsWith("https://") ? `${base}/functions/v1/mercadopago-webhook` : undefined;
  // O Mercado Pago não aceita prazo menor que 30 minutos. O pedido continua vencendo em 10 minutos
  // pelo nosso relógio, que cancela a cobrança lá (pagamentos-pendentes).
  const deadline = mpDate(new Date(Date.now() + 31 * 60 * 1000));

  if (pay.method === "pix_online") {
    const prof = await db.one<Profile>("profiles", `id=eq.${user.id}&select=full_name,cpf,phone,gateway_customer_id`);
    // O Mercado Pago exige o e-mail de quem paga. O login do app é por telefone, então pode não existir.
    if (!user.email) throw new Error("Para pagar com Pix pelo Mercado Pago falta o e-mail do cliente no cadastro");
    const cpf = (prof?.cpf ?? "").replace(/\D/g, "");
    const mp = await mercadoPago<{
      id: number;
      point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string } };
    }>("/v1/payments", {
      method: "POST",
      idempotencyKey: pay.id,
      body: {
        transaction_amount: toReais(pay.amount_cents),
        description,
        payment_method_id: "pix",
        external_reference: order.id,
        date_of_expiration: deadline,
        notification_url,
        payer: {
          email: user.email,
          first_name: prof?.full_name ?? undefined,
          identification: cpf ? { type: "CPF", number: cpf } : undefined,
        },
      },
    });
    const tx = mp.point_of_interaction?.transaction_data;
    return (await db.update<Payment>("payments", `id=eq.${pay.id}`, {
      gateway_id: String(mp.id), pix_payload: tx?.qr_code ?? null, pix_image: tx?.qr_code_base64 ?? null, updated_at: now(),
    }))!;
  }

  const pref = await mercadoPago<{ id: string; init_point?: string }>("/checkout/preferences", {
    method: "POST",
    idempotencyKey: pay.id,
    body: {
      items: [{ title: description, quantity: 1, unit_price: toReais(pay.amount_cents), currency_id: "BRL" }],
      external_reference: order.id,
      notification_url,
      payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "bank_transfer" }, { id: "atm" }], installments: 1 },
      expires: true,
      expiration_date_to: deadline,
    },
  });
  return (await db.update<Payment>("payments", `id=eq.${pay.id}`, {
    gateway_id: pref.id, invoice_url: pref.init_point ?? null, updated_at: now(),
  }))!;
}

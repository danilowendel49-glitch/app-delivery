// Recebe os avisos do Mercado Pago (pagamento aprovado, cancelado, devolvido...).
// 1) confere a assinatura do aviso (x-signature) com o segredo cadastrado;
// 2) busca o pagamento direto no Mercado Pago, que é a fonte que vale;
// 3) registra no banco pelo mesmo caminho do Asaas (payment_event).
import { db, json, now, sameSecret, toCents } from "../_shared/asaas.ts";
import { hasMercadoPago, hmacHex, mercadoPago, mercadoPagoEvent, parseSignature, signatureManifest } from "../_shared/mercadopago.ts";

type MpPayment = { id: number; status?: string; external_reference?: string | null; transaction_amount?: number };
type Payment = { id: string; gateway_id: string | null; status: string };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  const secret = Deno.env.get("MERCADOPAGO_WEBHOOK_SECRET");
  if (!secret || !hasMercadoPago()) return json({ error: "Mercado Pago não configurado" }, 503);

  const url = new URL(req.url);
  const body = await req.json().catch(() => null) as { type?: string; data?: { id?: string | number } } | null;
  const dataId = String(url.searchParams.get("data.id") ?? body?.data?.id ?? "");
  const sig = parseSignature(req.headers.get("x-signature"));
  const requestId = req.headers.get("x-request-id") ?? "";
  if (!sig || !dataId || !sameSecret(await hmacHex(secret, signatureManifest(dataId, requestId, sig.ts)), sig.v1)) {
    return json({ error: "Assinatura inválida" }, 401);
  }
  const type = url.searchParams.get("type") ?? body?.type ?? "";
  if (type !== "payment" || !/^\d+$/.test(dataId)) return json({ ok: true, ignored: true });

  try {
    const mp = await mercadoPago<MpPayment>(`/v1/payments/${dataId}`);
    const event = mercadoPagoEvent(mp.status);
    const orderId = mp.external_reference ?? "";
    if (!event || !/^[0-9a-f-]{36}$/i.test(orderId)) return json({ ok: true, ignored: true });

    const pay = await db.one<Payment>("payments", `order_id=eq.${orderId}&gateway=eq.mercado_pago&select=id,gateway_id,status`);
    if (!pay) return json({ ok: true, ignored: true });
    // No cartão a cobrança nasce como "preferência"; o número do pagamento só existe depois que o cliente paga.
    // Guardamos o número aprovado, que é o que serve para devolver o dinheiro depois.
    if (event === "PAYMENT_RECEIVED" && pay.gateway_id !== dataId) {
      if (pay.status === "confirmado") return json({ ok: true, ignored: true }); // outro pagamento do mesmo pedido já valeu
      await db.update("payments", `id=eq.${pay.id}`, { gateway_id: dataId, updated_at: now() });
    } else if (pay.gateway_id !== dataId) {
      return json({ ok: true, ignored: true }); // tentativa antiga do mesmo pedido
    }
    const result = await db.rpc<string>("payment_event", {
      gateway_id: dataId,
      event,
      amount_cents: event === "PAYMENT_RECEIVED" && typeof mp.transaction_amount === "number" ? toCents(mp.transaction_amount) : null,
    });
    return json({ ok: true, result });
  } catch (e) {
    console.error("mercadopago-webhook", e);
    // 500 faz o Mercado Pago tentar de novo depois
    return json({ error: "Falha ao registrar" }, 500);
  }
});

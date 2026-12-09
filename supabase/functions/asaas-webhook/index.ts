// Recebe os avisos do Asaas (pagamento confirmado, vencido, estornado...).
// O Asaas manda o token cadastrado no header "asaas-access-token"; sem ele, nada acontece.
import { db, json, sameSecret, toCents } from "../_shared/asaas.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  if (!sameSecret(req.headers.get("asaas-access-token"), Deno.env.get("ASAAS_WEBHOOK_TOKEN"))) {
    return json({ error: "Token inválido" }, 401);
  }
  const body = await req.json().catch(() => null) as { event?: string; payment?: { id?: string; value?: number } } | null;
  const event = body?.event ?? "";
  const paymentId = body?.payment?.id;
  if (!event.startsWith("PAYMENT_") || !paymentId) return json({ ok: true, ignored: true });

  try {
    const result = await db.rpc<string>("payment_event", {
      gateway_id: paymentId,
      event,
      amount_cents: typeof body?.payment?.value === "number" ? toCents(body.payment.value) : null,
    });
    return json({ ok: true, result });
  } catch (e) {
    console.error("asaas-webhook", e);
    // 500 faz o Asaas tentar de novo depois
    return json({ error: "Falha ao registrar" }, 500);
  }
});

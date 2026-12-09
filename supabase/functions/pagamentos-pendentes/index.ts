// Roda a cada minuto (pg_cron + pg_net): faz os reembolsos pendentes e apaga no Asaas
// as cobranças Pix que venceram, para ninguém pagar um pedido já cancelado.
import { asaas, db, hasAsaas, json, now, sameSecret, toReais } from "../_shared/asaas.ts";

type Refund = { id: string; amount_cents: number; payment_id: string; payments: { gateway_id: string | null } | null };
type Payment = { id: string; gateway_id: string };

Deno.serve(async (req) => {
  if (!sameSecret(req.headers.get("x-cron-secret"), Deno.env.get("CRON_SECRET"))) return json({ error: "Sem permissão" }, 401);
  const done = { refunds: 0, closed: 0, failed: 0 };

  const refunds = await db.select<Refund>("refunds",
    "status=eq.pendente&gateway_id=is.null&select=id,amount_cents,payment_id,payments(gateway_id)&limit=50");
  for (const r of refunds) {
    const gatewayId = r.payments?.gateway_id ?? null;
    try {
      if (!gatewayId || gatewayId.startsWith("sim_")) {
        // Pagamento simulado (teste local): marca como devolvido
        await db.update("refunds", `id=eq.${r.id}`, { status: "feito", gateway_id: gatewayId ?? "sem_gateway", updated_at: now() });
        await db.update("payments", `id=eq.${r.payment_id}`, { status: "estornado", updated_at: now() });
      } else if (hasAsaas()) {
        await asaas(`/payments/${gatewayId}/refund`, { method: "POST", body: { value: toReais(r.amount_cents) } });
        // O aviso PAYMENT_REFUNDED do Asaas marca como "feito"
        await db.update("refunds", `id=eq.${r.id}`, { gateway_id: gatewayId, updated_at: now() });
      } else continue;
      done.refunds++;
    } catch (e) {
      console.error("reembolso", r.id, e);
      await db.update("refunds", `id=eq.${r.id}`, { status: "falhou", updated_at: now() });
      done.failed++;
    }
  }

  const expired = await db.select<Payment>("payments",
    "status=eq.expirado&gateway_closed=is.false&gateway_id=not.is.null&select=id,gateway_id&limit=50");
  for (const p of expired) {
    try {
      if (hasAsaas() && !p.gateway_id.startsWith("sim_")) await asaas(`/payments/${p.gateway_id}`, { method: "DELETE" });
      await db.update("payments", `id=eq.${p.id}`, { gateway_closed: true, updated_at: now() });
      done.closed++;
    } catch (e) {
      console.error("cobrança vencida", p.id, e);
      done.failed++;
    }
  }
  return json(done);
});

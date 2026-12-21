// Roda a cada minuto (pg_cron + pg_net): faz os reembolsos pendentes e fecha no gateway (Asaas ou
// Mercado Pago) as cobranças que venceram, para ninguém pagar um pedido já cancelado.
import { asaas, db, hasAsaas, json, now, sameSecret, toReais } from "../_shared/asaas.ts";
import { hasMercadoPago, mercadoPago } from "../_shared/mercadopago.ts";

type Refund = { id: string; amount_cents: number; payment_id: string; attempts: number; issue_id: string | null; payments: { gateway: string; gateway_id: string | null } | null };
type Payment = { id: string; gateway: string; gateway_id: string };

Deno.serve(async (req) => {
  if (!sameSecret(req.headers.get("x-cron-secret"), Deno.env.get("CRON_SECRET"))) return json({ error: "Sem permissão" }, 401);
  const done = { refunds: 0, closed: 0, failed: 0 };

  const refunds = await db.select<Refund>("refunds",
    "status=eq.pendente&gateway_id=is.null&select=id,amount_cents,payment_id,attempts,issue_id,payments(gateway,gateway_id)&limit=50");
  for (const r of refunds) {
    const gatewayId = r.payments?.gateway_id ?? null;
    try {
      if (!gatewayId || gatewayId.startsWith("sim_")) {
        // Pagamento simulado (teste local): marca como devolvido
        await db.update("refunds", `id=eq.${r.id}`, { status: "feito", gateway_id: gatewayId ?? "sem_gateway", updated_at: now() });
        // Estorno só de um item que faltou não muda o estado do pagamento do pedido
        if (!r.issue_id) await db.update("payments", `id=eq.${r.payment_id}`, { status: "estornado", updated_at: now() });
      } else if (r.payments?.gateway === "mercado_pago") {
        // Só dá para devolver um pagamento de verdade (número); preferência de cartão sem pagamento não tem o que devolver
        if (!hasMercadoPago() || !/^\d+$/.test(gatewayId)) continue;
        await mercadoPago(`/v1/payments/${gatewayId}/refunds`, { method: "POST", idempotencyKey: r.id, body: { amount: toReais(r.amount_cents) } });
        // O Mercado Pago responde na hora; devolução parcial não muda o estado do pagamento lá, então marcamos aqui
        await db.update("refunds", `id=eq.${r.id}`, { status: "feito", gateway_id: gatewayId, updated_at: now() });
        // Estorno só de um item que faltou não muda o estado do pagamento do pedido
        if (!r.issue_id) await db.update("payments", `id=eq.${r.payment_id}`, { status: "estornado", updated_at: now() });
      } else if (hasAsaas()) {
        await asaas(`/payments/${gatewayId}/refund`, { method: "POST", body: { value: toReais(r.amount_cents) } });
        // O aviso PAYMENT_REFUNDED do Asaas marca como "feito"
        await db.update("refunds", `id=eq.${r.id}`, { gateway_id: gatewayId, updated_at: now() });
      } else continue;
      done.refunds++;
    } catch (e) {
      console.error("reembolso", r.id, e);
      // Uma falha de conexão não pode deixar o cliente sem o dinheiro: tenta de novo nas próximas rodadas
      // e só desiste (para a central resolver) depois de 5 tentativas.
      const attempts = (r.attempts ?? 0) + 1;
      await db.update("refunds", `id=eq.${r.id}`, { attempts, status: attempts >= 5 ? "falhou" : "pendente", updated_at: now() });
      done.failed++;
    }
  }

  const expired = await db.select<Payment>("payments",
    "status=eq.expirado&gateway_closed=is.false&gateway_id=not.is.null&select=id,gateway,gateway_id&limit=50");
  for (const p of expired) {
    try {
      if (p.gateway_id.startsWith("sim_")) { /* simulado: nada a fechar */ }
      else if (p.gateway === "mercado_pago") {
        // Pix: cancela o pagamento pendente. Cartão (preferência): a página vence sozinha no prazo.
        if (hasMercadoPago() && /^\d+$/.test(p.gateway_id)) {
          await mercadoPago(`/v1/payments/${p.gateway_id}`, { method: "PUT", body: { status: "cancelled" } });
        }
      } else if (hasAsaas()) await asaas(`/payments/${p.gateway_id}`, { method: "DELETE" });
      await db.update("payments", `id=eq.${p.id}`, { gateway_closed: true, updated_at: now() });
      done.closed++;
    } catch (e) {
      console.error("cobrança vencida", p.id, e);
      done.failed++;
    }
  }
  return json(done);
});

// Copiloto da central (supabase/functions/_shared/copilot-core.ts): o que vai para a IA e o que volta.
import { describe, expect, it } from "vitest";
import {
  authorKind, COPILOT_SCHEMA, type CopilotContext, copilotSystemPrompt, copilotUserText, parseDraft, simulatedDraft,
} from "../../../supabase/functions/_shared/copilot-core";

const ctx: CopilotContext = {
  city_id: "c", city: "Orizona",
  ticket: {
    category: "problema", subject: "Cliente · pedido #1042: Item errado", body: "Veio sem a batata. Meu telefone é (64) 99999-1234.",
    created_at: "2026-12-22T23:00:00Z", reply: null, author_first_name: "Ana", store: null,
  },
  order: {
    number: 1042, status: "entregue", type: "entrega", store: "Rústica (teste)", created_at: "2026-12-22T22:00:00Z", scheduled_for: null,
    total_cents: 4590, payment_method: "pix_online", items: [{ name: "X-Bacon", quantity: 1 }], subtotal_cents: 3990, delivery_fee_cents: 600,
    discount_cents: 0, cashback_earn_cents: 0, cancel_reason: null, store_prep_minutes: 30,
    events: [{ status: "entregue", at: "2026-12-22T22:40:00Z" }], refunds: [], open_tickets: 1,
  },
  chat: [{ role: "user", body: "faltou a batata" }, { role: "assistant", body: "Vou passar para a central." }],
};

describe("copiloto da central", () => {
  it("o texto para a IA leva o chamado, o pedido e a conversa, sem telefone", () => {
    const text = copilotUserText(ctx, new Date("2026-12-23T00:00:00Z"));
    expect(text).toContain("Aberto por: cliente (Ana)");
    expect(text).toContain("Tipo: problema");
    expect(text).toContain("Pedido #1042 em Rústica");
    expect(text).toContain("Pessoa: faltou a batata");
    expect(text).toContain("[telefone]");
    expect(text).not.toContain("99999");
  });
  it("sem pedido e sem conversa, diz isso", () => {
    const text = copilotUserText({ ...ctx, order: null, chat: [] }, new Date());
    expect(text).toContain("não está ligado a um pedido");
    expect(text).not.toContain("conversa_com_a_assistente");
  });
  it("reconhece quem abriu o chamado", () => {
    expect(authorKind("Entregador · Problema na entrega", null)).toBe("entregador");
    expect(authorKind("Cliente · Dúvida", null)).toBe("cliente");
    expect(authorKind("Impressora não imprime", "Burger")).toBe("loja");
  });
  it("a instrução deixa a decisão de dinheiro com a central", () => {
    const p = copilotSystemPrompt("[MARCA]", "Orizona");
    expect(p).toContain("Só a central decide cancelar, devolver dinheiro");
    expect(p).toContain("ela é quem decide");
  });
  it("só aceita rascunho completo e no formato", () => {
    expect(COPILOT_SCHEMA.additionalProperties).toBe(false);
    expect(parseDraft('{"resumo":"Faltou item.","resposta":"Ana, já estamos vendo."}')).toEqual({ resumo: "Faltou item.", resposta: "Ana, já estamos vendo." });
    expect(parseDraft('{"resumo":"","resposta":"x"}')).toBeNull();
    expect(parseDraft("não é json")).toBeNull();
  });
  it("modo simulado: rascunho pelo tipo do chamado, sem prometer devolução", () => {
    const d = simulatedDraft(ctx);
    expect(d.resumo).toContain("pedido #1042");
    expect(d.resposta).toMatch(/^Ana, recebemos/);
    expect(d.resposta).not.toMatch(/devol|reembols|estorn/i);
    expect(simulatedDraft({ ...ctx, ticket: { ...ctx.ticket, category: "sos" } }).resposta).toContain("190");
  });
});

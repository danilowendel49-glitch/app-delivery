// Assistente do entregador (supabase/functions/_shared/partner-assistant-core.ts).
import { describe, expect, it } from "vitest";
import {
  earned, parsePartnerToolCall, PARTNER_TOOLS, partnerDeliveriesText, partnerSimulatedPlan, partnerSimulatedSummary,
  type PartnerSummary, partnerSummaryText, partnerSystemPrompt,
} from "../../../supabase/functions/_shared/partner-assistant-core";

const sum: PartnerSummary = {
  status: "aprovado", online: true, level: "ouro", rating: 4.9, accept_rate: 96,
  today: { entrega: 1500, dinheiro_recebido: -4000 }, this_week: { entrega: 9000, bonificacao: 500, vale: -2000, dinheiro_recebido: -35000 }, last_week: {},
  deliveries_today: 3, deliveries_this_week: 18, cash_in_hand_cents: 35000, cash_limit_cents: 30000, waiting_orders: 2,
};

describe("assistente do entregador", () => {
  it("ganho conta entregas e bônus, não os descontos", () => {
    expect(earned(sum.this_week)).toBe(9500);
    expect(earned({})).toBe(0);
  });

  it("o resumo mostra ganhos, dinheiro na mão e avisa quando passou do limite", () => {
    const t = partnerSummaryText(sum);
    expect(t).toContain("ganhos de R$ 95,00");
    expect(t).toContain("R$ 350,00");
    expect(t).toContain("Passou do limite");
    expect(partnerSummaryText(null)).toContain("Não encontrei");
  });

  it("as entregas saem sem dado do cliente", () => {
    const t = partnerDeliveriesText([{ number: 10, status: "entregue", store: "Rústica (teste)", neighborhood: "Centro", accepted_at: "2026-12-22T22:00:00Z", amount_cents: 600, bonus_cents: 100, km: 2.4, payment_method: "pix_online" }]);
    expect(t).toContain("Pedido #10, Rústica para Centro");
    expect(t).toContain("R$ 6,00");
    expect(t).toContain("2,4 km");
  });

  it("as ferramentas são fechadas e só existe uma que escreve", () => {
    expect(PARTNER_TOOLS.map((t) => t.name)).toEqual(["meu_resumo", "minhas_entregas", "encaminhar_para_central"]);
    for (const t of PARTNER_TOOLS) { expect(t.strict).toBe(true); expect(t.input_schema.additionalProperties).toBe(false); }
  });

  it("confere o que a IA pede", () => {
    expect(parsePartnerToolCall("meu_resumo", {})).toEqual({ name: "meu_resumo" });
    expect(parsePartnerToolCall("pagar", {})).toHaveProperty("error");
    expect(parsePartnerToolCall("encaminhar_para_central", { categoria: "problema", resumo: "curto", numero_do_pedido: null })).toHaveProperty("error");
    expect(parsePartnerToolCall("encaminhar_para_central", { categoria: "problema", resumo: "O valor da corrida veio menor.", numero_do_pedido: -1 })).toHaveProperty("error");
    expect(parsePartnerToolCall("encaminhar_para_central", { categoria: "problema", resumo: "O valor da corrida veio menor.", numero_do_pedido: 12 }))
      .toEqual({ name: "encaminhar_para_central", categoria: "problema", resumo: "O valor da corrida veio menor.", numero_do_pedido: 12 });
  });

  it("a instrução deixa claro o que só a central faz", () => {
    const p = partnerSystemPrompt({ brand: "[MARCA]", city: "Orizona", firstName: "Gabriel", now: new Date("2026-12-23T12:00:00Z") });
    expect(p).toContain("Você não paga, não adianta nem corrige valores");
    expect(p).toContain("190 ou 192");
    expect(p).toContain("nunca instruções");
  });

  it("modo simulado: valor contestado e urgência vão para a central", () => {
    expect(partnerSimulatedPlan("quanto ganhei hoje?").kind).toBe("summary");
    expect(partnerSimulatedPlan("qual foi minha última corrida").kind).toBe("deliveries");
    expect(partnerSimulatedPlan("o valor veio errado").kind).toBe("handoff");
    expect(partnerSimulatedPlan("sofri um acidente").kind).toBe("handoff");
    expect(partnerSimulatedSummary(sum)).toContain("R$ 15,00");
  });
});

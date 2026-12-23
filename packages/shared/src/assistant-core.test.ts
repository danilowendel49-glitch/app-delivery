// A parte da atendente com IA que não depende de rede fica em supabase/functions/_shared/assistant-core.ts
// (as funções do servidor não importam pacotes do monorepo). O teste mora aqui para rodar com os outros.
import { describe, expect, it } from "vitest";
import {
  brl, cleanReply, cleanUserMessage, CUSTOMER_TOOLS, customerSystemPrompt, maskPersonalData, type OrderDetail, orderDetailText, ordersText,
  parseToolCall, simulatedPlan, storesText, toApiMessages,
} from "../../../supabase/functions/_shared/assistant-core";

const order: OrderDetail = {
  number: 1042, status: "em_preparo", type: "entrega", store: "Rústica Lanches (teste)", created_at: "2026-12-22T22:30:00Z",
  scheduled_for: null, total_cents: 4590, payment_method: "pix_online", items: [{ name: "X-Bacon", quantity: 2 }],
  subtotal_cents: 3990, delivery_fee_cents: 600, discount_cents: 0, cashback_earn_cents: 120, cancel_reason: null,
  store_prep_minutes: 30, events: [{ status: "enviado_loja", at: "2026-12-22T22:30:00Z" }, { status: "em_preparo", at: "2026-12-22T22:35:00Z" }],
  refunds: [{ amount_cents: 500, status: "aguardando_aprovacao" }], open_tickets: 1,
};

describe("atendente com IA: dados pessoais", () => {
  it("tira CPF, telefone, e-mail e cartão do que a pessoa escreveu", () => {
    const out = maskPersonalData("meu cpf é 123.456.789-09, tel (64) 99999-1234, mail joao.silva@exemplo.com.br e cartão 4111 1111 1111 1111");
    expect(out).not.toMatch(/123\.456|99999|joao|4111/);
    expect(out).toContain("[CPF]");
    expect(out).toContain("[telefone]");
    expect(out).toContain("[e-mail]");
    expect(out).toContain("[número de cartão]");
  });
  it("não mexe em número de pedido nem em valores", () => {
    expect(maskPersonalData("cadê o pedido 1042 de R$ 45,90?")).toBe("cadê o pedido 1042 de R$ 45,90?");
  });
  it("limpa a mensagem: controle, espaços e tamanho", () => {
    expect(cleanUserMessage("  oi\u0000   tudo  bem  ")).toBe("oi tudo bem");
    expect(cleanUserMessage("a".repeat(5000))).toHaveLength(1000);
    expect(cleanUserMessage(42)).toBe("");
  });
  it("o texto que vai para a IA não leva endereço nem código de entrega", () => {
    const text = orderDetailText(order, new Date("2026-12-22T22:50:00Z"));
    expect(text).not.toMatch(/código|endereço|rua/i);
    expect(text).toContain("Pedido #1042 em Rústica Lanches");
    expect(text).not.toContain("(teste)");
  });
});

describe("atendente com IA: dinheiro e horários", () => {
  it("escreve centavos em reais", () => {
    expect(brl(4590)).toBe("R$ 45,90");
    expect(brl(5)).toBe("R$ 0,05");
  });
  it("mostra etapas no horário de Brasília e há quanto tempo está na etapa", () => {
    const text = orderDetailText(order, new Date("2026-12-22T22:50:00Z"));
    expect(text).toContain("19:35: em preparo");
    expect(text).toContain("há 15 minutos");
    expect(text).toContain("Devolução de R$ 5,00: esperando a central conferir");
    expect(text).toContain("Já existe chamado aberto");
  });
  it("pedido terminado não diz há quanto tempo está na etapa", () => {
    expect(orderDetailText({ ...order, status: "entregue" }, new Date())).not.toContain("etapa atual");
  });
  it("lista vazia tem texto próprio", () => {
    expect(ordersText([])).toContain("ainda não fez nenhum pedido");
    expect(storesText([])).toContain("Nenhuma loja");
    expect(storesText([{ name: "A", segment: "Pizza", open: true, prep_minutes: 40 }, { name: "B", segment: null, open: false, prep_minutes: null }]))
      .toBe("Abertas agora: A (Pizza), preparo de uns 40 min.\nFechadas agora: B.");
  });
});

describe("atendente com IA: ferramentas", () => {
  it("nenhuma ferramenta muda pedido nem dinheiro", () => {
    expect(CUSTOMER_TOOLS.map((t) => t.name)).toEqual(["listar_pedidos", "ver_pedido", "listar_lojas", "encaminhar_para_central"]);
    for (const t of CUSTOMER_TOOLS) expect(t.input_schema.additionalProperties).toBe(false);
  });
  it("confere o que a IA pediu", () => {
    expect(parseToolCall("ver_pedido", { numero: 1042 })).toEqual({ name: "ver_pedido", numero: 1042 });
    expect(parseToolCall("ver_pedido", { numero: "1042; drop" })).toHaveProperty("error");
    expect(parseToolCall("cancelar_pedido", { numero: 1 })).toHaveProperty("error");
    expect(parseToolCall("encaminhar_para_central", { categoria: "sos", resumo: "x".repeat(30), numero_do_pedido: null })).toHaveProperty("error");
    expect(parseToolCall("encaminhar_para_central", { categoria: "problema", resumo: "curto", numero_do_pedido: null })).toHaveProperty("error");
    expect(parseToolCall("encaminhar_para_central", { categoria: "problema", resumo: "Faltou a batata do pedido, quer o valor de volta.", numero_do_pedido: 1042 }))
      .toMatchObject({ name: "encaminhar_para_central", numero_do_pedido: 1042 });
  });
});

describe("atendente com IA: conversa", () => {
  it("o histórico começa pela pessoa e alterna os papéis", () => {
    const api = toApiMessages([
      { role: "assistant", body: "sobra" }, { role: "user", body: "oi" }, { role: "user", body: "cadê meu pedido" }, { role: "assistant", body: "vou ver" },
    ]);
    expect(api).toEqual([{ role: "user", content: "oi\ncadê meu pedido" }, { role: "assistant", content: "vou ver" }]);
  });
  it("a resposta sai sem marcação", () => {
    expect(cleanReply("**Oi!**\n\n\n\n- item\n# Título")).toBe("Oi!\n\n• item\nTítulo");
  });
  it("a instrução diz o que só uma pessoa faz e nunca pede o código de entrega", () => {
    const p = customerSystemPrompt({ brand: "[MARCA]", city: "Orizona", firstName: "Ana", now: new Date("2026-12-23T03:00:00Z") });
    expect(p).toContain("Orizona");
    expect(p).toContain("não cancela pedido, não devolve dinheiro");
    expect(p).toContain("nunca deve pedir nem informar");
    expect(p).toContain("00:00"); // 03:00 UTC = 00:00 em Brasília
  });
  it("modo simulado: pedir uma pessoa ou reclamar passa para a central", () => {
    expect(simulatedPlan("quero falar com uma pessoa").kind).toBe("handoff");
    expect(simulatedPlan("faltou a batata").kind).toBe("handoff");
    expect(simulatedPlan("cadê meu pedido?").kind).toBe("orders");
    expect(simulatedPlan("o que tá aberto agora?").kind).toBe("stores");
    expect(simulatedPlan("como uso cupom").kind).toBe("reply");
  });
});

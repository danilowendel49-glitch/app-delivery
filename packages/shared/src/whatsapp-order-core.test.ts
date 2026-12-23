// A parte do pedido por WhatsApp que não depende de rede fica em supabase/functions/_shared/whatsapp-order-core.ts
// (as funções do servidor não importam pacotes do monorepo). O teste mora aqui para rodar com os outros.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  draftLink, draftText, ORDER_TOOLS, orderSystemPrompt, parseInbound, parseOrderToolCall, productsText, simulatedItems, validSignature, waSignUp,
} from "../../../supabase/functions/_shared/whatsapp-order-core";

const P = "11111111-1111-4111-8111-111111111111";
const S = "22222222-2222-4222-8222-222222222222";
const meta = (messages: unknown[]) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { messages } }] }] });

describe("aviso da Meta", () => {
  it("lê mensagem de texto", () => {
    expect(parseInbound(meta([{ id: "wamid.A", from: "5562900000006", type: "text", text: { body: "quero 2 x-bacon" } }])))
      .toEqual([{ id: "wamid.A", from: "5562900000006", text: "quero 2 x-bacon" }]);
  });
  it("áudio e foto entram sem texto", () => {
    expect(parseInbound(meta([{ id: "wamid.B", from: "5562900000006", type: "audio" }]))[0]!.text).toBeNull();
  });
  it("ignora o que não é mensagem do WhatsApp", () => {
    expect(parseInbound(null)).toEqual([]);
    expect(parseInbound({ object: "page", entry: [] })).toEqual([]);
    expect(parseInbound({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { statuses: [{}] } }] }] })).toEqual([]);
    expect(parseInbound(meta([{ id: "x", from: "não é número", type: "text", text: { body: "oi" } }]))).toEqual([]);
  });
  it("confere a assinatura", async () => {
    const body = JSON.stringify(meta([]));
    const good = `sha256=${createHmac("sha256", "segredo-de-teste").update(body).digest("hex")}`;
    expect(await validSignature(body, good, "segredo-de-teste")).toBe(true);
    expect(await validSignature(body + " ", good, "segredo-de-teste")).toBe(false);
    expect(await validSignature(body, good, "outro")).toBe(false);
    expect(await validSignature(body, null, "segredo-de-teste")).toBe(false);
    expect(await validSignature(body, good, "")).toBe(false);
  });
});

describe("ferramentas", () => {
  it("busca aceita de 1 a 6 palavras", () => {
    expect(parseOrderToolCall("buscar_produtos", { palavras: [" X-Bacon ", "a"] })).toEqual({ name: "buscar_produtos", palavras: ["x-bacon"] });
    expect(parseOrderToolCall("buscar_produtos", { palavras: [] })).toHaveProperty("error");
    expect(parseOrderToolCall("buscar_produtos", {})).toHaveProperty("error");
  });
  it("sacola só com códigos válidos e quantidade de 1 a 20", () => {
    expect(parseOrderToolCall("montar_sacola", { loja_id: S, itens: [{ produto_id: P, quantidade: 2 }] }))
      .toEqual({ name: "montar_sacola", loja_id: S, itens: [{ product_id: P, quantity: 2 }] });
    expect(parseOrderToolCall("montar_sacola", { loja_id: "x", itens: [{ produto_id: P, quantidade: 2 }] })).toHaveProperty("error");
    expect(parseOrderToolCall("montar_sacola", { loja_id: S, itens: [{ produto_id: P, quantidade: 0 }] })).toHaveProperty("error");
    expect(parseOrderToolCall("montar_sacola", { loja_id: S, itens: [{ produto_id: P, quantidade: 2.5 }] })).toHaveProperty("error");
    expect(parseOrderToolCall("montar_sacola", { loja_id: S, itens: [] })).toHaveProperty("error");
  });
  it("não existe ferramenta de pagamento, endereço ou cancelamento", () => {
    expect(ORDER_TOOLS.map((t) => t.name)).toEqual(["buscar_produtos", "montar_sacola"]);
    expect(parseOrderToolCall("fechar_pedido", {})).toHaveProperty("error");
  });
});

describe("textos", () => {
  it("resumo da sacola com valor em reais, pedido mínimo e link", () => {
    const text = draftText({
      draft: P, store: "Rústica Lanches (teste)", open: false, min_order_cents: 3000, subtotal_cents: 2400,
      items: [{ name: "X-Bacon", quantity: 2, total_cents: 2400 }],
    }, "https://app.exemplo.com/app/");
    expect(text).toContain("Sua sacola na Rústica Lanches:");
    expect(text).toContain("2x X-Bacon: R$ 24,00");
    expect(text).toContain("Faltam R$ 6,00 para o pedido mínimo");
    expect(text).toContain("fechada agora");
    expect(text).toContain(`https://app.exemplo.com/app/sacola?rascunho=${P}`);
  });
  it("erro do banco vira a frase do erro, sem link", () => {
    expect(draftText({ error: "Mande de 1 a 20 itens." }, "https://x")).toBe("Mande de 1 a 20 itens.");
  });
  it("lista de produtos traz os códigos só para a IA e avisa da escolha obrigatória", () => {
    const text = productsText([{ product_id: P, name: "Pizza", price_cents: 4990, store_id: S, store: "Container (teste)", open: true, needs_choice: true }]);
    expect(text).toContain("Pizza, R$ 49,90, loja Container (aberta)");
    expect(text).toContain("só dá para montar no app");
    expect(text).toContain(`produto_id=${P}`);
    expect(productsText([])).toContain("Nenhum produto encontrado");
  });
  it("a instrução deixa claro o que a IA não faz e não leva telefone", () => {
    const p = orderSystemPrompt({ brand: "[MARCA]", city: "Orizona", firstName: "Ana", now: new Date("2026-12-23T15:00:00Z") });
    expect(p).toContain("Orizona");
    expect(p).toContain("não fecha pedido, não recebe pagamento, não anota endereço");
    expect(p).not.toMatch(/\d{10,}/);
  });
  it("convite e link", () => {
    expect(waSignUp("https://app.exemplo.com/app/")).toContain("https://app.exemplo.com/app/entrar");
    expect(draftLink("https://a.b", P)).toBe(`https://a.b/sacola?rascunho=${P}`);
  });
});

describe("modo simulado", () => {
  it("entende quantidade e produto", () => {
    expect(simulatedItems("Quero 2 x-bacon e uma coca")).toEqual([{ quantity: 2, words: ["x-bacon"] }, { quantity: 1, words: ["coca"] }]);
    expect(simulatedItems("3x pão de queijo, água")).toEqual([{ quantity: 3, words: ["pao", "queijo"] }, { quantity: 1, words: ["agua"] }]);
  });
  it("cumprimento sem produto não vira busca", () => {
    expect(simulatedItems("oi, boa noite")).toEqual([]);
  });
});

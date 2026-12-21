import { describe, expect, it } from "vitest";
import { canRushOrder, storeColumnOf, storePaymentText, storePrimaryAction } from "./store-orders";

describe("pedidos do lado da loja", () => {
  it("coloca cada situação na coluna certa", () => {
    expect(storeColumnOf("enviado_loja")).toBe("novos");
    expect(storeColumnOf("em_preparo")).toBe("prep");
    expect(storeColumnOf("coletado")).toBe("rota");
    expect(storeColumnOf("cancelado_loja")).toBeNull();
  });
  it("diz se a loja precisa cobrar", () => {
    expect(storePaymentText({ payment_method: "pix_online", total_cents: 5000, change_for_cents: null }).paid).toBe(true);
    const cash = storePaymentText({ payment_method: "dinheiro_entrega", total_cents: 4200, change_for_cents: 5000 });
    expect(cash.paid).toBe(false);
    expect(cash.long).toContain("troco para");
    expect(cash.long).toContain("8,00");
    expect(storePaymentText({ payment_method: "dinheiro_entrega", total_cents: 4200, change_for_cents: null }).long).toContain("sem troco");
  });
  it("botão principal segue a etapa e o tipo do pedido", () => {
    expect(storePrimaryAction({ status: "enviado_loja", type: "entrega" })?.kind).toBe("accept");
    expect(storePrimaryAction({ status: "aceito", type: "entrega" })?.kind).toBe("advance");
    expect(storePrimaryAction({ status: "pronto", type: "entrega" })?.kind).toBe("advance");
    expect(storePrimaryAction({ status: "pronto", type: "retirada" })?.kind).toBe("complete");
    expect(storePrimaryAction({ status: "coletado", type: "entrega" })?.kind).toBe("complete");
    expect(storePrimaryAction({ status: "entregue", type: "entrega" })).toBeNull();
  });
});

describe("motoboy próprio da loja", () => {
  it("a loja marca a saída com o motoboy dela e não pede pressa", () => {
    expect(storePrimaryAction({ status: "pronto", type: "entrega", own_delivery: true })?.label).toBe("Saiu com o motoboy da loja");
    expect(storePrimaryAction({ status: "pronto", type: "entrega" })?.label).toBe("Entreguei ao entregador");
    expect(storePrimaryAction({ status: "coletado", type: "entrega", own_delivery: true })?.kind).toBe("complete");
    expect(canRushOrder({ status: "pronto", type: "entrega", own_delivery: true })).toBe(false);
    expect(canRushOrder({ status: "pronto", type: "entrega" })).toBe(true);
  });
});

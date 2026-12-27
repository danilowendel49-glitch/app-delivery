import { describe, expect, it } from "vitest";
import { canRushOrder, storeColumnOf, storePaymentText, storePrimaryAction, storeCourierLine } from "./store-orders";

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

describe("storeCourierLine", () => {
  const base = { type: "entrega" as const, own_delivery: false };
  it("mostra quem vem buscar e quando chegou", () => {
    expect(storeCourierLine({ ...base, status: "em_preparo", courier: null })).toEqual({ text: "Procurando entregador", tone: "wait" });
    expect(storeCourierLine({ ...base, status: "em_preparo", courier: null, dispatch_started_at: null })?.text).toBe("Entregador é chamado quando ficar pronto");
    expect(storeCourierLine({ ...base, status: "em_preparo", courier: null, dispatch_started_at: "2026-12-23T12:00:00Z" })?.text).toBe("Procurando entregador");
    expect(storeCourierLine({ ...base, status: "pronto", courier: null, dispatch_started_at: null })?.text).toBe("Procurando entregador");
    expect(storeCourierLine({ ...base, status: "pronto", courier: { name: "Carlos", atStoreAt: null } })?.text).toBe("Carlos está indo para a loja");
    expect(storeCourierLine({ ...base, status: "pronto", courier: { name: "Carlos", atStoreAt: "2026-12-23T12:00:00Z" } })).toEqual({ text: "Carlos está na loja", tone: "ok" });
    expect(storeCourierLine({ ...base, status: "coletado", courier: { name: "Carlos", atStoreAt: "x" } })?.text).toBe("Saiu com Carlos");
  });
  it("com o relógio, mostra há quanto tempo o entregador espera no balcão", () => {
    const at = "2026-12-23T12:00:00Z"; const t0 = Date.parse(at);
    const o = { ...base, status: "em_preparo" as const, courier: { name: "Carlos", atStoreAt: at } };
    expect(storeCourierLine(o, t0 + 30_000)).toEqual({ text: "Carlos está na loja", tone: "ok" });
    expect(storeCourierLine(o, t0 + 3 * 60_000)).toEqual({ text: "Carlos espera na loja há 3 min", tone: "ok" });
    expect(storeCourierLine(o, t0 + 7 * 60_000)).toEqual({ text: "Carlos espera na loja há 7 min", tone: "wait" });
    expect(storeCourierLine({ ...o, courier: { name: "Carlos", atStoreAt: "ruim" } }, t0)?.text).toBe("Carlos está na loja");
  });
  it("não aparece em pedido novo, retirada, motoboy da loja ou encerrado", () => {
    expect(storeCourierLine({ ...base, status: "enviado_loja" })).toBeNull();
    expect(storeCourierLine({ ...base, type: "retirada", status: "pronto" })).toBeNull();
    expect(storeCourierLine({ ...base, own_delivery: true, status: "pronto" })).toBeNull();
    expect(storeCourierLine({ ...base, status: "entregue", courier: { name: "Carlos", atStoreAt: "x" } })).toBeNull();
  });
});

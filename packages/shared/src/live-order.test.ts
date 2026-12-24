import { describe, expect, it } from "vitest";
import { liveOrderEta, liveOrderProps, liveOrderShows, type LiveOrderInput } from "./live-order";

// 19:00 em Brasília (UTC-3)
const base: LiveOrderInput = {
  id: "o1", number: 42, status: "enviado_loja", type: "entrega", store_name: "Container",
  created_at: "2026-12-22T22:00:00Z", accepted_at: null, prep_minutes: 30,
};

describe("pedido ao vivo (ilha dinâmica e aviso do Android)", () => {
  it("chegou na loja: etapa 1 de 6, previsão pela hora do pedido", () => {
    const p = liveOrderProps(base);
    expect(p).toMatchObject({ title: "Recebido", step: 1, steps: 6, icon: "bag.fill", eta: "19:40 – 19:50", etaLabel: "Chega entre", done: false });
  });

  it("aceito: a previsão passa a contar do aceite", () => {
    const p = liveOrderProps({ ...base, status: "aceito", accepted_at: "2026-12-22T22:05:00Z" });
    expect(p).toMatchObject({ title: "Preparando", step: 2, eta: "19:45 – 19:55", icon: "flame.fill" });
  });

  it("saiu e chegou na porta", () => {
    expect(liveOrderProps({ ...base, status: "coletado" })).toMatchObject({ title: "Saiu para entrega", step: 4, icon: "scooter" });
    expect(liveOrderProps({ ...base, status: "coletado", partner_at_customer_at: "2026-12-22T22:40:00Z" }))
      .toMatchObject({ title: "Entregador na porta", step: 5, icon: "house.fill" });
  });

  it("pronto e coletado: a previsão anda junto, igual à tela do pedido", () => {
    expect(liveOrderProps({ ...base, status: "pronto", accepted_at: "2026-12-22T22:05:00Z", ready_at: "2026-12-22T22:20:00Z" }).eta).toBe("19:30 – 19:40");
    expect(liveOrderProps({ ...base, status: "coletado", accepted_at: "2026-12-22T22:05:00Z", ready_at: "2026-12-22T22:20:00Z", picked_up_at: "2026-12-22T22:25:00Z" }).eta)
      .toBe("19:30 – 19:40");
  });

  it("entregue: termina sem previsão", () => {
    expect(liveOrderProps({ ...base, status: "entregue" })).toMatchObject({ title: "Entregue", step: 6, eta: "", etaLabel: "", done: true, cancelled: false });
  });

  it("retirada tem 4 etapas e previsão curta", () => {
    const p = liveOrderProps({ ...base, type: "retirada", status: "pronto" });
    expect(p).toMatchObject({ title: "Pronto", step: 3, steps: 4, eta: "19:30 – 19:35", etaLabel: "Retire entre" });
    expect(liveOrderProps({ ...base, type: "retirada", status: "entregue" }).title).toBe("Retirado");
  });

  it("agendado vale a hora marcada", () => {
    expect(liveOrderEta({ ...base, scheduled_for: "2026-12-22T23:30:00Z" })).toBe("20:30");
    expect(liveOrderProps({ ...base, scheduled_for: "2026-12-22T23:30:00Z" }).etaLabel).toBe("Agendado");
  });

  it("cancelado ou recusado: avisa e manda abrir o app", () => {
    expect(liveOrderProps({ ...base, status: "cancelado_loja" })).toMatchObject({ title: "Pedido cancelado", done: true, cancelled: true, step: 0 });
    expect(liveOrderProps({ ...base, status: "recusado" }).title).toBe("Pedido recusado");
  });

  it("não leva endereço, telefone nem código de entrega", () => {
    const keys = Object.keys(liveOrderProps(base)).sort();
    expect(keys).toEqual(["cancelled", "detail", "done", "eta", "etaLabel", "icon", "number", "orderId", "step", "steps", "store", "title"]);
  });

  it("só mostra depois que o pedido chega na loja", () => {
    expect(liveOrderShows("aguardando_pagamento")).toBe(false);
    expect(liveOrderShows("agendado")).toBe(false);
    expect(liveOrderShows("enviado_loja")).toBe(true);
    expect(liveOrderShows("entregue")).toBe(true);
  });
});

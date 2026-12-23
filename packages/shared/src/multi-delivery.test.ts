import { describe, expect, it } from "vitest";
import { collectSummary, collectSummaryText, kmBetween, moveStop, multiStopMapsLink, planRoute, planStops, type BatchOrder } from "./multi-delivery";

const loja = { lat: -17.0, lng: -48.3 };
const perto = { lat: -17.005, lng: -48.3 };
const longe = { lat: -17.04, lng: -48.3 };
const meio = { lat: -17.02, lng: -48.3 };

function o(id: string, over: Partial<BatchOrder> = {}): BatchOrder {
  return {
    id, number: Number(id.replace(/\D/g, "")) || 1, status: "pronto", partner_at_store_at: null, partner_at_customer_at: null,
    store_id: "s1", store_name: "Container", store_address: "Rua A", store_point: loja,
    customer_name: "Cliente", street: "Rua B, 10", neighborhood: "Centro", complement: null, reference: null, dest_point: perto,
    payment_method: "pix_online", total_cents: 3000, change_for_cents: null, partner_amount_cents: 700, ...over,
  };
}

describe("várias entregas de uma vez", () => {
  it("distância em linha reta", () => {
    expect(kmBetween(loja, loja)).toBe(0);
    expect(kmBetween(loja, longe)).toBeCloseTo(4.45, 1);
  });

  it("junta os pedidos da mesma loja numa parada só", () => {
    const plan = planRoute([o("a1"), o("a2", { status: "aceito" }), o("a3", { store_id: "s2", store_name: "Rústica", store_point: meio })], loja);
    expect(plan.pickups.map((p) => p.store_name)).toEqual(["Container", "Rústica"]);
    expect(plan.pickups[0]!.orders).toHaveLength(2);
    // "aceito" a loja ainda nem começou: não dá para pegar
    expect(plan.pickups[0]!.ready.map((x) => x.id)).toEqual(["a1"]);
    expect(plan.pickups[0]!.arrived).toBe(false);
  });

  it("entrega pelo mais perto a partir da última loja", () => {
    const plan = planRoute([o("a1", { dest_point: longe }), o("a2", { dest_point: perto }), o("a3", { dest_point: meio })], loja);
    expect(plan.deliveries.map((x) => x.id)).toEqual(["a2", "a3", "a1"]);
  });

  it("pedido sem localização vai para o fim; entregue e cancelado saem da lista", () => {
    const plan = planRoute([
      o("a1", { dest_point: null }), o("a2", { status: "entregue" }), o("a3", { status: "cancelado_loja" }), o("a4", { dest_point: longe }),
    ], loja);
    expect(plan.deliveries.map((x) => x.id)).toEqual(["a4", "a1"]);
  });

  it("depois de coletar, a loja some das paradas e o cliente fica", () => {
    const plan = planRoute([o("a1", { status: "coletado", partner_at_store_at: "2026-12-22T20:00:00Z" })], loja);
    expect(plan.pickups).toHaveLength(0);
    expect(plan.deliveries).toHaveLength(1);
  });

  it("ordem escolhida pelo entregador vale; pedido novo vai para o fim", () => {
    const orders = [o("a1", { dest_point: longe }), o("a2", { dest_point: perto }), o("a3", { dest_point: meio })];
    expect(planRoute(orders, loja, ["a1", "a3"]).deliveries.map((x) => x.id)).toEqual(["a1", "a3", "a2"]);
    expect(moveStop(["a1", "a2", "a3"], "a3", -1)).toEqual(["a1", "a3", "a2"]);
    expect(moveStop(["a1", "a2", "a3"], "a1", -1)).toEqual(["a1", "a2", "a3"]);
    expect(moveStop(["a1", "a2", "a3"], "x", 1)).toEqual(["a1", "a2", "a3"]);
  });

  it("link do Google Maps com todas as paradas", () => {
    const plan = planRoute([o("a1", { dest_point: perto }), o("a2", { dest_point: null, street: "Rua C" })], loja);
    const link = multiStopMapsLink(planStops(plan, "Orizona - GO"))!;
    expect(link).toContain("destination=Rua%20C");
    expect(link).toContain("waypoints=-17,-48.3%7C-17.005,-48.3");
    expect(multiStopMapsLink([])).toBeNull();
    const many = Array.from({ length: 14 }, (_, i) => ({ point: { lat: i, lng: i }, query: "" }));
    expect(multiStopMapsLink(many)!.split("%7C")).toHaveLength(9);
  });

  it("quanto cobrar e quanto troco levar", () => {
    const s = collectSummary([
      o("a1", { payment_method: "dinheiro_entrega", total_cents: 4490, change_for_cents: 5000 }),
      o("a2", { payment_method: "dinheiro_entrega", total_cents: 2000 }),
      o("a3", { payment_method: "cartao_entrega", total_cents: 3500 }),
      o("a4"),
    ]);
    expect(s).toEqual({ cash_cents: 6490, cash_orders: 2, card_cents: 3500, card_orders: 1, change_cents: 510 });
    expect(collectSummaryText(s)).toBe("Cobrar R$ 64,90 em dinheiro (2 pedidos) e R$ 35,00 na maquininha (1 pedido). Leve R$ 5,10 de troco");
    expect(collectSummaryText(collectSummary([o("a1")]))).toBe("Tudo pago pelo app: não cobre nada");
  });
});

import { describe, expect, it } from "vitest";
import { normalizeContactPhone, rideCollectAt, rideCollectText, rideStatusLabel, rideStep } from "./rides";

const brl = (c: number) => `R$ ${(c / 100).toFixed(2).replace(".", ",")}`;

describe("encomendas", () => {
  it("quem envia paga na coleta; quem pede para buscar paga ao receber", () => {
    expect(rideCollectAt("enviar")).toBe("coleta");
    expect(rideCollectAt("buscar")).toBe("entrega");
  });
  it("texto de cobrança com troco", () => {
    expect(rideCollectText({ mode: "enviar", payment_method: "dinheiro", price_cents: 1050, change_for_cents: 2000 }, brl))
      .toBe("Receber R$ 10,50 em dinheiro na coleta (troco para R$ 20,00: levar R$ 9,50)");
    expect(rideCollectText({ mode: "buscar", payment_method: "pix_direto", price_cents: 900 }, brl)).toBe("Receber R$ 9,00 por Pix na sua chave, na entrega");
    expect(rideCollectText({ mode: "enviar", payment_method: "dinheiro", price_cents: 1050, change_for_cents: 1000 }, brl)).toBe("Receber R$ 10,50 em dinheiro na coleta");
  });
  it("passo do entregador", () => {
    expect(rideStep({ status: "a_caminho", arrived_pickup_at: null, arrived_dropoff_at: null })).toBe(0);
    expect(rideStep({ status: "a_caminho", arrived_pickup_at: "x", arrived_dropoff_at: null })).toBe(1);
    expect(rideStep({ status: "coletado", arrived_pickup_at: "x", arrived_dropoff_at: null })).toBe(2);
    expect(rideStep({ status: "coletado", arrived_pickup_at: "x", arrived_dropoff_at: "y" })).toBe(3);
  });
  it("status em português", () => {
    expect(rideStatusLabel("coletado")).toBe("A caminho da entrega");
    expect(rideStatusLabel("a_caminho", "moto")).toBe("Piloto a caminho");
  });
  it("telefone do contato", () => {
    expect(normalizeContactPhone("(62) 99999-0000")).toBe("62999990000");
    expect(normalizeContactPhone("+55 62 3333-4444")).toBe("6233334444");
    expect(normalizeContactPhone("9999")).toBeNull();
  });
});

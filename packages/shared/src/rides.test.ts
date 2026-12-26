import { describe, expect, it } from "vitest";
import { PACKAGE_CATEGORIES, maskDateBR, packageCategoryTitle, rideChatOpen, rideQuickReplies, normalizeContactPhone, parseDateBR, rideCollectAt, rideCollectText, rideStatusLabel, rideStep, yearsSince } from "./rides";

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

describe("datas do cadastro do mototaxista", () => {
  it("digita e confere a data", () => {
    expect(maskDateBR("12051990")).toBe("12/05/1990");
    expect(parseDateBR("12/05/1990")).toBe("1990-05-12");
    expect(parseDateBR("31/02/1990")).toBeNull();
    expect(parseDateBR("1/5/90")).toBeNull();
  });
  it("conta os anos completos", () => {
    expect(yearsSince("2003-12-25", new Date(2024, 11, 24))).toBe(20);
    expect(yearsSince("2003-12-24", new Date(2024, 11, 24))).toBe(21);
  });
});

describe("encomenda segura (lote 1)", () => {
  it("tipos do item batem com a lista do banco", () => {
    expect(PACKAGE_CATEGORIES.map((c) => c.key)).toEqual(["documento", "comida", "roupa", "eletronico", "remedio", "chave", "presente", "outro"]);
    expect(packageCategoryTitle("eletronico")).toBe("Eletrônico");
    expect(packageCategoryTitle(undefined)).toBe("Outro");
  });
  it("recados prontos mudam para o mototáxi", () => {
    expect(rideQuickReplies("entregador", "moto").join(" ")).toMatch(/capacete/);
    expect(rideQuickReplies("cliente", "encomenda")).toContain("O item já está separado.");
  });
  it("conversa só com entregador e em andamento", () => {
    expect(rideChatOpen({ status: "procurando", partner_id: null })).toBe(false);
    expect(rideChatOpen({ status: "a_caminho", partner_id: "x" })).toBe(true);
    expect(rideChatOpen({ status: "finalizada", partner_id: "x" })).toBe(false);
  });
});

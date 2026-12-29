import { describe, expect, it } from "vitest";
import { PACKAGE_CATEGORIES, rideScheduleDays, rideScheduleLabel, SHARE_MODES, shareNow, tripShareText, whatsappShareLink, maskDateBR, packageCategoryTitle, rideChatOpen, rideQuickReplies, normalizeContactPhone, parseDateBR, rideCollectAt, rideCollectText, rideStatusLabel, rideStep, yearsSince, rideEventText, rideHood, ridePlaceFields } from "./rides";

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
  it("texto de cobrança com taxa de um cancelamento anterior", () => {
    expect(rideCollectText({ mode: "enviar", payment_method: "dinheiro", price_cents: 1050, prior_fee_cents: 300, change_for_cents: 2000 }, brl))
      .toBe("Receber R$ 13,50 em dinheiro na coleta, com R$ 3,00 de taxa de cancelamento (troco para R$ 20,00: levar R$ 6,50)");
    expect(rideCollectText({ mode: "buscar", payment_method: "pix_direto", price_cents: 900, prior_fee_cents: 300 }, brl))
      .toBe("Receber R$ 12,00 por Pix na sua chave, na entrega, com R$ 3,00 de taxa de cancelamento");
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

describe("mototáxi seguro (lote 2)", () => {
  it("só à noite vale das 21h às 5h de Brasília", () => {
    expect(shareNow("noite", new Date("2026-12-26T23:30:00-03:00"))).toBe(true);
    expect(shareNow("noite", new Date("2026-12-27T04:59:00-03:00"))).toBe(true);
    expect(shareNow("noite", new Date("2026-12-27T05:00:00-03:00"))).toBe(false);
    expect(shareNow("noite", new Date("2026-12-26T20:59:00-03:00"))).toBe(false);
    expect(shareNow("sempre", new Date("2026-12-26T12:00:00-03:00"))).toBe(true);
    expect(shareNow("nunca", new Date("2026-12-26T23:00:00-03:00"))).toBe(false);
  });
  it("link do WhatsApp põe o 55 e tira a máscara", () => {
    expect(whatsappShareLink("(62) 99999-0001", "Oi")).toBe("https://wa.me/5562999990001?text=Oi");
    expect(whatsappShareLink("5562999990001", "a b")).toBe("https://wa.me/5562999990001?text=a%20b");
  });
  it("texto do aviso tem piloto, moto e link", () => {
    expect(tripShareText({ pilot: "Gabriel R.", vehicle: "Honda CG", plate: "TST1A11", to: "Vila Nova", link: "https://x/y" }))
      .toBe("Estou num mototáxi pelo [MARCA] com Gabriel R. (Honda CG, TST1A11), indo para Vila Nova. Acompanhe aqui: https://x/y");
    expect(tripShareText({})).toBe("Estou num mototáxi pelo [MARCA].");
  });
  it("três modos de aviso", () => {
    expect(SHARE_MODES.map((m) => m.key)).toEqual(["sempre", "noite", "nunca"]);
  });
});

describe("agendar (lote 3)", () => {
  const now = new Date("2026-12-26T18:10:00-03:00");
  it("primeiro horário é 30 min depois, de meia em meia hora", () => {
    const days = rideScheduleDays(now);
    expect(days[0]!.label).toBe("Hoje");
    expect(days[0]!.slots[0]!.label).toBe("19:00");
    expect(days[0]!.slots.at(-1)!.label).toBe("23:30");
    expect(days[1]!.label).toBe("Amanhã");
    expect(days[1]!.slots[0]).toEqual({ iso: "2026-12-27T08:00:00.000Z", label: "05:00" });
  });
  it("vai até 7 dias", () => {
    const days = rideScheduleDays(now);
    const last = days.at(-1)!;
    expect(last.key).toBe("2027-01-02");
    expect(last.slots.at(-1)!.label).toBe("18:00");
    expect(days.length).toBe(8);
  });
  it("depois das 23h hoje já não aparece", () => {
    expect(rideScheduleDays(new Date("2026-12-26T23:10:00-03:00"))[0]!.label).toBe("Amanhã");
  });
  it("texto do horário", () => {
    expect(rideScheduleLabel("2026-12-26T21:30:00.000Z", now)).toBe("Hoje, 18:30");
    expect(rideScheduleLabel("2026-12-27T11:00:00.000Z", now)).toBe("Amanhã, 08:00");
    expect(rideScheduleLabel("2026-12-29T10:30:00.000Z", now)).toBe("ter 29/12, 07:30");
  });
});

describe("textos da corrida para o cliente", () => {
  it("avisa que o piloto ou o entregador chegou", () => {
    expect(rideStatusLabel("a_caminho", "moto", true)).toBe("O piloto chegou");
    expect(rideStatusLabel("a_caminho", "encomenda", true)).toBe("Entregador na coleta");
    expect(rideStatusLabel("a_caminho", "moto")).toBe("Piloto a caminho");
  });
  it("não mostra o texto da central na linha do tempo", () => {
    expect(rideEventText({ status: "em_viagem", note: "EMERGÊNCIA (passageiro)" }, "moto")).toBe("Você pediu ajuda à central");
    expect(rideEventText({ status: "cancelada", note: "Cancelada: Cliente desistiu" }, "moto")).toBe("Você cancelou");
    expect(rideEventText({ status: "a_caminho", note: null }, "moto")).toBe("Piloto a caminho");
  });
});

describe("lugar marcado na hora", () => {
  it("rua escrita vira rua; nome vira nome do lugar", () => {
    expect(ridePlaceFields("Rua 15,  200", "Rua 15")).toEqual({ street: "Rua 15, 200", label: null });
    expect(ridePlaceFields("Goiás 40", "Goiás")).toEqual({ street: "Goiás 40", label: null });
    expect(ridePlaceFields("Rodoviária", "Av. Goiás")).toEqual({ street: "Av. Goiás", label: "Rodoviária" });
    expect(ridePlaceFields("Goiânia Shopping", null)).toEqual({ street: "Goiânia Shopping", label: null });
  });
  it("só o pino", () => {
    expect(ridePlaceFields(null, "Rua 3")).toEqual({ street: "Rua 3", label: null });
    expect(ridePlaceFields("  ", null)).toEqual({ street: "Ponto marcado no mapa", label: null });
    expect(rideHood(null)).toBe("Fora dos bairros");
    expect(rideHood("Centro")).toBe("Centro");
  });
});

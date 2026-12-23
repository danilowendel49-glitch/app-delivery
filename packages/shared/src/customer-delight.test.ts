import { describe, expect, it } from "vitest";
import { greetingFor, hourInSaoPaulo, pickSurprise, yearReviewSeason, yearReviewShareText, yearReviewSlides, type YearReview } from "./customer-delight";

describe("saudação do Início", () => {
  it("muda com a hora e usa só o primeiro nome", () => {
    expect(greetingFor(8, "Marina Souza").hello).toBe("Bom dia, Marina");
    expect(greetingFor(11, null).hello).toBe("Bom dia");
    expect(greetingFor(13, "Zé").hello).toBe("Boa tarde, Zé");
    expect(greetingFor(16).hello).toBe("Boa tarde");
    expect(greetingFor(20, " ").hello).toBe("Boa noite");
    expect(greetingFor(2).line).toMatch(/madrugada/);
  });
  it("usa a hora de Brasília, não a do celular", () => {
    expect(hourInSaoPaulo(new Date("2026-12-23T02:45:00Z"))).toBe(23);
    expect(hourInSaoPaulo(new Date("2026-12-23T03:10:00Z"))).toBe(0);
  });
});

describe("não sei o que pedir", () => {
  const items = [
    { id: "a", price_cents: 1500, store_id: "s1" },
    { id: "b", price_cents: 3000, store_id: "s1" },
    { id: "c", price_cents: 8000, store_id: "s2" },
    { id: "d", price_cents: 0, store_id: "s2" },
  ];
  it("só sorteia o que cabe no bolso e tem preço", () => {
    expect(pickSurprise(items, 2000, new Set(), () => 0.99)?.id).toBe("a");
    expect(pickSurprise(items, 3500, new Set(), () => 0.99)?.id).toBe("b");
    expect(pickSurprise(items, null, new Set(), () => 0.99)?.id).toBe("c");
  });
  it("não repete o que a pessoa já recusou e avisa quando acaba", () => {
    expect(pickSurprise(items, 3500, new Set(["b"]), () => 0.99)?.id).toBe("a");
    expect(pickSurprise(items, 3500, new Set(["a", "b"]))).toBeNull();
    expect(pickSurprise([], null, new Set())).toBeNull();
  });
});

describe("retrospectiva do ano", () => {
  const full: YearReview = {
    year: 2026, orders: 71, stores: 7, items: 213, spent_cents: 536060, saved_cents: 4550,
    top_store: { name: "Burger da Praça (teste)", cover_url: "/c.jpg", logo_url: null, orders: 21 },
    top_item: { name: "Cheeseburger", quantity: 35 }, top_weekday: 0, top_period: "noite", top_month: 10, top_percent: 4,
  };
  it("conta o ano em telas, com número e frase certos", () => {
    const slides = yearReviewSlides(full, "[MARCA]", "Orizona");
    expect(slides.map((x) => x.key)).toEqual(["abertura", "pedidos", "loja", "prato", "horario", "economia", "posicao", "resumo"]);
    expect(slides[1]).toMatchObject({ big: "71", countTo: 71 });
    expect(slides[1]!.text).toBe("pedidos, em 7 lojas diferentes. Foram 213 itens na sua porta.");
    expect(slides[2]).toMatchObject({ big: "Burger da Praça", photo: "/c.jpg" });
    expect(slides[4]!.text).toBe("Você pede mais no domingo à noite, e outubro foi o mês em que você mais pediu.");
    expect(slides[5]!.big).toBe("R$ 45,50");
    expect(slides[6]).toMatchObject({ eyebrow: "Em Orizona", big: "Top 4%" });
  });
  it("pula o que não tem o que contar", () => {
    const one: YearReview = { year: 2026, orders: 1, stores: 1, items: 1, saved_cents: 0, top_item: { name: "Pizza", quantity: 1 }, top_weekday: 2, top_period: "tarde", top_percent: 80,
      top_store: { name: "Pizzaria", cover_url: null, logo_url: "/l.png", orders: 1 } };
    const slides = yearReviewSlides(one, "[MARCA]");
    expect(slides.map((x) => x.key)).toEqual(["abertura", "pedidos", "loja", "horario", "resumo"]);
    expect(slides[1]!.text).toBe("pedido, em 1 loja diferente. Foram 1 item na sua porta.");
    expect(slides[2]).toMatchObject({ photo: "/l.png", text: 'Você pediu 1 vez lá. Já pode pedir "o de sempre".' });
    expect(slides[3]!.text).toBe("Você pede mais na terça-feira à tarde.");
    expect(yearReviewSlides({ year: 2026, orders: 0 }, "[MARCA]")).toEqual([]);
  });
  it("texto de compartilhar não leva dinheiro", () => {
    const text = yearReviewShareText(full, "[MARCA]");
    expect(text).toBe("Meu 2026 no [MARCA]: 71 pedidos, loja do ano: Burger da Praça, o que mais pedi: Cheeseburger.");
    expect(text).not.toMatch(/R\$/);
  });
  it("só aparece no Início em dezembro e janeiro", () => {
    expect(yearReviewSeason(new Date("2026-12-23T02:45:00Z"))).toBe(2026);
    expect(yearReviewSeason(new Date("2027-01-10T12:00:00Z"))).toBe(2026);
    expect(yearReviewSeason(new Date("2027-01-01T01:00:00Z"))).toBe(2026); // ainda 31/12 22h em Brasília
    expect(yearReviewSeason(new Date("2026-06-10T12:00:00Z"))).toBeNull();
  });
});

import { pickBagSuggestions } from "./customer-delight";

describe("sugestões da sacola", () => {
  const menu = [{ id: "agua", priceCents: 300 }, { id: "refri", priceCents: 600 }, { id: "batata", priceCents: 900 }, { id: "combo", priceCents: 3000 }, { id: "x", priceCents: 1200 }];
  it("faltando valor, primeiro o que já resolve, do mais barato ao mais caro", () => {
    expect(pickBagSuggestions(menu, new Set(["x"]), 800).map((p) => p.id)).toEqual(["batata", "combo", "refri", "agua"]);
  });
  it("com o mínimo atingido, os mais baratos primeiro, sem repetir a sacola", () => {
    expect(pickBagSuggestions(menu, new Set(["agua"]), 0, 2).map((p) => p.id)).toEqual(["refri", "batata"]);
  });
});

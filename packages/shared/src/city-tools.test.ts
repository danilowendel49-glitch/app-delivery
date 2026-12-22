import { describe, expect, it } from "vitest";
import {
  compareStoresForApp, holidayNotice, MESSAGE_TEMPLATES, moveItem, storeShareLink, unknownVariables, visibleColumns, whatsappGroupLink,
} from "./city-tools";

describe("textos prontos de notificação", () => {
  const all = Object.values(MESSAGE_TEMPLATES).flat();
  it("são 60, sem repetir, até 500 caracteres", () => {
    expect(all).toHaveLength(60);
    expect(new Set(all).size).toBe(60);
    for (const t of all) expect(t.length).toBeLessThanOrEqual(500);
  });
  it("só usam variáveis que o envio conhece, e {loja} só no carrinho", () => {
    for (const t of all) expect(unknownVariables(t)).toEqual([]);
    for (const [trigger, list] of Object.entries(MESSAGE_TEMPLATES)) {
      if (trigger !== "carrinho") for (const t of list) expect(t).not.toContain("{loja}");
    }
  });
  it("acha variável desconhecida", () => {
    expect(unknownVariables("Oi {nome}, use {codigo}")).toEqual(["{codigo}"]);
  });
});

describe("feriado no app do cliente", () => {
  it("liberado não mostra nada", () => {
    expect(holidayNotice({ name: "Natal", block: "liberado" })).toBeNull();
    expect(holidayNotice(null)).toBeNull();
  });
  it("sem entregador do app: só a loja sem motoboy próprio fica em retirada", () => {
    const h = { name: "Natal", block: "entregador_app" };
    expect(holidayNotice(h, false)).toContain("só atende para retirar");
    expect(holidayNotice(h, true)).toBeNull();
  });
  it("sem motoboy da loja: o contrário", () => {
    const h = { name: "Natal", block: "entregador_loja" };
    expect(holidayNotice(h, true)).toContain("só atende para retirar");
    expect(holidayNotice(h, false)).toBeNull();
  });
  it("todos: nenhuma entrega", () => {
    expect(holidayNotice({ name: "Natal", block: "todos" }, true)).toContain("sem entregas na cidade");
  });
});

describe("kanban e ordem das lojas", () => {
  const cols = [{ key: "novos" }, { key: "prep" }, { key: "pronto" }, { key: "rota" }, { key: "feito" }];
  it("esconde só as colunas permitidas", () => {
    expect(visibleColumns(cols, ["rota", "novos", "prep"]).map((c) => c.key)).toEqual(["novos", "prep", "pronto", "feito"]);
    expect(visibleColumns(cols, null)).toHaveLength(5);
  });
  it("abertas primeiro, depois a posição da cidade, depois o nome", () => {
    const list = [
      { name: "Zeca", open: true, position: null },
      { name: "Ana", open: true, position: null },
      { name: "Bela", open: true, position: 2 },
      { name: "Casa", open: false, position: 1 },
      { name: "Duda", open: true, position: 1 },
    ];
    expect([...list].sort(compareStoresForApp).map((s) => s.name)).toEqual(["Duda", "Bela", "Ana", "Zeca", "Casa"]);
  });
  it("move para cima e para baixo sem sair da lista", () => {
    expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
});

describe("links", () => {
  it("monta o link da loja", () => {
    expect(storeShareLink("https://x.app/app/", "123")).toBe("https://x.app/app/loja/123");
  });
  it("aceita só grupo do WhatsApp", () => {
    expect(whatsappGroupLink("chat.whatsapp.com/AbC123")).toBe("https://chat.whatsapp.com/AbC123");
    expect(whatsappGroupLink("https://evil.com/AbC")).toBeNull();
    expect(whatsappGroupLink("http://chat.whatsapp.com/AbC")).toBeNull();
    expect(whatsappGroupLink("")).toBeNull();
  });
});

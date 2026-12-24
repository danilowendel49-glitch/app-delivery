import { describe, expect, it } from "vitest";
import { buildJobTicket, buildKitchenTicket, buildReceipt, encodeText, itemsForJob, twoColumns, wrap, type ReceiptOrder } from "./escpos";

const order: ReceiptOrder = {
  number: 1002, storeName: "Burger da Praça", createdAt: "2026-12-09T22:30:00Z", type: "entrega",
  paymentMethod: "dinheiro_entrega", subtotalCents: 3790, deliveryFeeCents: 700, discountCents: 0, totalCents: 4490,
  changeForCents: 5000, notes: "Mandar sachê de ketchup", customerName: "Karoline Souza", customerPhone: "(62) 90000-0006",
  address: { street: "Rua 5, Qd. 12", number: "30", neighborhood: "Campo Formoso", reference: "portão azul" },
  items: [{ quantity: 1, name: "Combo clássico", totalCents: 3790, options: ["Suco natural"], notes: "sem cebola" }],
};
const asText = (b: Uint8Array) => Array.from(b, (c) => (c >= 0x20 && c < 0x7f) || c === 0x0a ? String.fromCharCode(c) : "·").join("");

describe("comanda ESC/POS", () => {
  it("acentos vão pela tabela da impressora", () => {
    expect(encodeText("ção", "cp850")).toEqual([0x87, 0xc6, 0x6f]);
    expect(encodeText("ção", "cp860")).toEqual([0x87, 0x84, 0x6f]);
    expect(encodeText("ção", "ascii")).toEqual([...Buffer.from("cao")]);
    expect(encodeText("😀", "cp850")).toEqual([0x3f]);
  });
  it("nenhuma linha passa da largura do papel", () => {
    for (const width of [32, 48] as const) {
      const text = asText(buildReceipt({ ...order, items: [{ ...order.items[0]!, name: "X-Tudo duplo com bacon, ovo, cheddar e calabresa acebolada" }] }, { width }));
      for (const l of text.split("\n")) // eslint-disable-next-line no-control-regex
      expect(l.replace(/^[·@!E\x00-\x1f]*/, "").length).toBeLessThanOrEqual(width + 6);
    }
    for (const l of twoColumns("2x Pizza grande meio a meio calabresa", "R$ 75,80", 32)) expect(l.length).toBeLessThanOrEqual(32);
    expect(wrap("uma frase comprida para quebrar", 10).every((l) => l.length <= 10)).toBe(true);
  });
  it("mostra o que cobrar e o troco", () => {
    const text = asText(buildReceipt(order));
    expect(text).toContain("PEDIDO #1002");
    expect(text).toContain("COBRAR R$ 44,90 EM DINHEIRO");
    expect(text).toContain("Troco para R$ 50,00 (R$ 5,10)");
    expect(text).toContain("OBS: sem cebola");
    expect(asText(buildReceipt({ ...order, paymentMethod: "pix_online" }))).toContain("NAO COBRAR DO CLIENTE");
  });
  it("começa inicializando, escolhe a tabela e termina cortando o papel", () => {
    const b = buildReceipt(order, { codePage: "cp860" });
    expect(Array.from(b.slice(0, 5))).toEqual([0x1b, 0x40, 0x1b, 0x74, 3]);
    expect(Array.from(b.slice(-4))).toEqual([0x1d, 0x56, 66, 0]);
    expect(Array.from(buildReceipt(order, { cut: false }).slice(-4))).not.toEqual([0x1d, 0x56, 66, 0]);
  });
});

describe("várias impressoras", () => {
  const items = [
    { id: "a", quantity: 1, name: "Pizza calabresa", totalCents: 4990, options: ["Borda de catupiry"], notes: "bem assada" },
    { id: "b", quantity: 2, name: "Coca 2 L", totalCents: 2400, options: [] },
  ];
  const full = { ...order, items };
  it("cada impressora recebe só os seus itens", () => {
    expect(itemsForJob(items, null).map((i) => i.id)).toEqual(["a", "b"]);
    expect(itemsForJob(items, ["b"]).map((i) => i.id)).toEqual(["b"]);
    expect(itemsForJob(items, [])).toEqual([]);
  });
  it("comanda da cozinha não mostra preço, pagamento nem endereço", () => {
    const text = asText(buildJobTicket({ ...full, items: itemsForJob(items, ["a"]) },
      { reason: "aceito", itemIds: ["a"], copies: 1, station: { name: "Cozinha", mode: "producao" } }, { width: 48 }));
    expect(text).toContain("COZINHA");
    expect(text).toContain("#1002");
    expect(text).toContain("1x Pizza calabresa");
    expect(text).toContain("OBS: bem assada");
    expect(text).toContain("Karoline");
    expect(text).not.toContain("Coca");
    expect(text).not.toContain("R$");
    expect(text).not.toContain("Campo Formoso");
    expect(text).not.toContain("COBRAR");
    expect(text).not.toContain("?");
  });
  it("caixa recebe a comanda inteira de sempre", () => {
    const text = asText(buildJobTicket(full, { reason: "aceito", itemIds: null, copies: 1, station: { name: "Caixa", mode: "completa" } }));
    expect(text).toContain("COBRAR R$ 44,90 EM DINHEIRO");
    expect(text).toContain("Coca 2 L");
  });
  it("vias repetem a comanda inteira", () => {
    const one = buildJobTicket(full, { reason: "aceito", itemIds: null, copies: 1, station: null });
    const two = buildJobTicket(full, { reason: "aceito", itemIds: null, copies: 2, station: null });
    expect(two.length).toBe(one.length * 2);
    expect(buildJobTicket(full, { reason: "aceito", itemIds: null, copies: 9, station: null }).length).toBe(one.length * 3);
  });
  it("cancelado avisa para não preparar", () => {
    const text = asText(buildJobTicket({ ...full, items: itemsForJob(items, ["a"]) },
      { reason: "cancelado", itemIds: ["a"], copies: 1, station: { name: "Cozinha", mode: "producao" } }, { codePage: "ascii" }));
    expect(text).toContain("CANCELADO");
    expect(text).toContain("NAO PREPARAR");
    expect(text).toContain("1x Pizza calabresa");
  });
  it("2ª via aparece na comanda da cozinha", () => {
    const text = asText(buildJobTicket(full, { reason: "reimpressao", itemIds: null, copies: 1, station: { name: "Bar", mode: "producao" } }));
    expect(text).toContain("2");
    expect(text).toContain("via");
  });
  it("nada da cozinha passa da largura do papel", () => {
    for (const width of [32, 48] as const) {
      const text = asText(buildKitchenTicket({ ...full, items: [{ ...items[0]!, name: "Pizza grande meio a meio calabresa e quatro queijos com borda" }] }, "Cozinha", { width }));
      for (const l of text.split("\n")) // eslint-disable-next-line no-control-regex
        expect(l.replace(/^[·@!E\x00-\x1f]*/, "").length).toBeLessThanOrEqual(width + 6);
    }
  });
});

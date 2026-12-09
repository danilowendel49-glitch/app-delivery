import { describe, expect, it } from "vitest";
import { buildReceipt, encodeText, twoColumns, wrap, type ReceiptOrder } from "./escpos";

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

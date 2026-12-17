import { describe, expect, it } from "vitest";
import { centsToCsv, toCSV } from "./csv";
import { whatsappLink } from "./phone";

describe("toCSV", () => {
  it("usa ponto e vírgula, BOM e quebra de linha do Windows", () => {
    const csv = toCSV([{ n: 1, nome: "Ana" }], [
      { header: "Pedido", value: (r) => r.n },
      { header: "Cliente", value: (r) => r.nome },
    ]);
    expect(csv).toBe("\uFEFFPedido;Cliente\r\n1;Ana\r\n");
  });
  it("protege texto com ; aspas e quebra de linha", () => {
    const csv = toCSV([{ obs: 'sem "cebola"; bem passado\nobrigado' }], [{ header: "Obs", value: (r) => r.obs }]);
    expect(csv).toContain('"sem ""cebola""; bem passado\nobrigado"');
  });
  it("vazio para nulo", () => {
    expect(toCSV([{ a: null }], [{ header: "A", value: (r) => r.a }])).toBe("\uFEFFA\r\n\r\n");
  });
});

describe("centsToCsv", () => {
  it("centavos inteiros viram reais com vírgula", () => {
    expect(centsToCsv(4590)).toBe("45,90");
    expect(centsToCsv(5)).toBe("0,05");
    expect(centsToCsv(0)).toBe("0,00");
  });
});

describe("whatsappLink", () => {
  it("monta o link com a mensagem", () => {
    expect(whatsappLink("5562999991111", "Olá, tudo bem?")).toBe("https://wa.me/5562999991111?text=Ol%C3%A1%2C%20tudo%20bem%3F");
    expect(whatsappLink("(62) 99999-1111")).toBe("https://wa.me/5562999991111");
  });
  it("nulo quando o telefone não serve", () => {
    expect(whatsappLink(null)).toBeNull();
    expect(whatsappLink("123")).toBeNull();
  });
});

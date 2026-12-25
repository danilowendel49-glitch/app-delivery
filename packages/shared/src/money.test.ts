import { describe, expect, it } from "vitest";
import { formatBRL, parseBRL, parseBRLOrNull, percentOf } from "./money";

describe("dinheiro em centavos", () => {
  it("formata em reais", () => {
    expect(formatBRL(3490)).toBe("R$ 34,90");
    expect(formatBRL(0)).toBe("R$ 0,00");
    expect(formatBRL(-0)).toBe("R$ 0,00");
    expect(formatBRL(123450)).toBe("R$ 1.234,50");
  });

  it("lê valores digitados", () => {
    expect(parseBRL("34,90")).toBe(3490);
    expect(parseBRL("R$ 1.234,5")).toBe(123450);
    expect(parseBRL("5")).toBe(500);
    expect(parseBRL("7.50")).toBe(750);
  });

  it("recusa valores inválidos", () => {
    expect(() => parseBRL("abc")).toThrow();
    expect(() => formatBRL(10.5)).toThrow();
  });

  it("calcula percentual sem erro de arredondamento", () => {
    expect(percentOf(3490, 800)).toBe(279); // 8% de R$ 34,90 = R$ 2,792
    expect(percentOf(10000, 800)).toBe(800);
    expect(percentOf(1, 500)).toBe(0);
  });
});

describe("parseBRLOrNull", () => {
  it("devolve null enquanto o valor ainda está sendo digitado, sem dar erro", () => {
    expect(parseBRLOrNull("80,")).toBeNull();
    expect(parseBRLOrNull("abc")).toBeNull();
  });
  it("converte igual ao parseBRL quando o valor está completo", () => {
    expect(parseBRLOrNull("80,00")).toBe(8000);
    expect(parseBRLOrNull("1.234,5")).toBe(123450);
  });
});

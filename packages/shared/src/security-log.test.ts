import { describe, expect, it } from "vitest";
import { couponChangeLines, couponFieldText } from "./security-log";

const nbsp = (s: string) => s.replace(/\u00a0/g, " ");

describe("registro de mudança de cupom", () => {
  it("mostra o desconto em reais ou em porcentagem conforme o tipo", () => {
    expect(nbsp(couponFieldText("value", 500, "valor"))).toBe("R$ 5,00");
    expect(couponFieldText("value", 1000, "percentual")).toBe("10%");
    expect(couponFieldText("store_share_bp", 5000, "valor")).toBe("50%");
  });

  it("explica campo vazio", () => {
    expect(couponFieldText("usage_limit", null, "valor")).toBe("sem limite");
    expect(couponFieldText("valid_to", null, "valor")).toBe("sem data");
    expect(couponFieldText("active", false, "valor")).toBe("desligado");
  });

  it("escreve uma frase por campo alterado", () => {
    const lines = couponChangeLines({ value: { from: 500, to: 1000 }, usage_limit: { from: null, to: 50 }, active: { from: true, to: false } }, "valor").map(nbsp);
    expect(lines).toEqual(["Desconto: de R$ 5,00 para R$ 10,00", "Limite de usos: de sem limite para 50", "Cupom: de ligado para desligado"]);
  });

  it("quando o tipo muda, o valor antigo é lido com o tipo antigo", () => {
    const lines = couponChangeLines({ type: { from: "valor", to: "percentual" }, value: { from: 500, to: 1000 } }, "percentual").map(nbsp);
    expect(lines).toEqual(["Tipo: de valor em reais para porcentagem", "Desconto: de R$ 5,00 para 10%"]);
  });

  it("não mostra campos internos, mas avisa de regras alteradas", () => {
    expect(couponChangeLines({ rules: { from: {}, to: { min_order_cents: 2000 } }, city_id: { from: "a", to: "b" } }, "valor")).toEqual(["Regras de uso alteradas"]);
    expect(couponChangeLines(null, "valor")).toEqual([]);
  });
});

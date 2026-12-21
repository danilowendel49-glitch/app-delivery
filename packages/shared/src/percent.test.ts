import { describe, expect, it } from "vitest";
import { bpToInput, formatBp, parsePercentBp } from "./percent";

describe("percentual em pontos-base", () => {
  it("lê o que a pessoa digita", () => {
    expect(parsePercentBp("8")).toBe(800);
    expect(parsePercentBp("8,5")).toBe(850);
    expect(parsePercentBp(" 8.25% ")).toBe(825);
    expect(parsePercentBp("0")).toBe(0);
    expect(parsePercentBp("100")).toBe(10000);
  });
  it("vazio é null e inválido é undefined", () => {
    expect(parsePercentBp("")).toBeNull();
    expect(parsePercentBp("abc")).toBeUndefined();
    expect(parsePercentBp("8,555")).toBeUndefined();
    expect(parsePercentBp("101")).toBeUndefined();
    expect(parsePercentBp("21", 2000)).toBeUndefined();
  });
  it("escreve de volta sem zeros sobrando", () => {
    expect(bpToInput(800)).toBe("8");
    expect(bpToInput(850)).toBe("8,5");
    expect(bpToInput(825)).toBe("8,25");
    expect(bpToInput(5)).toBe("0,05");
    expect(formatBp(1000)).toBe("10%");
  });
});

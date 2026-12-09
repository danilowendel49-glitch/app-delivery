import { describe, expect, it } from "vitest";
import { formatPhoneBR, maskPhoneBR, normalizePhoneBR } from "./phone";

describe("telefone para login", () => {
  it("aceita os jeitos comuns de digitar", () => {
    expect(normalizePhoneBR("(62) 99999-1234")).toBe("+5562999991234");
    expect(normalizePhoneBR("62999991234")).toBe("+5562999991234");
    expect(normalizePhoneBR("+55 62 99999-1234")).toBe("+5562999991234");
    expect(normalizePhoneBR("062 99999 1234")).toBe("+5562999991234");
    expect(normalizePhoneBR("(62) 3333-4444")).toBe("+556233334444");
  });

  it("recusa o que não é telefone", () => {
    expect(normalizePhoneBR("99999-1234")).toBeNull();
    expect(normalizePhoneBR("abc")).toBeNull();
    expect(normalizePhoneBR("(62) 89999-1234")).toBeNull();
  });

  it("mostra bonito e mascarado", () => {
    expect(formatPhoneBR("+5562999991234")).toBe("(62) 99999-1234");
    expect(maskPhoneBR("+5562999991234")).toBe("(62) 9****-1234");
  });
});

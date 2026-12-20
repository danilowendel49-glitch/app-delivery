import { describe, expect, it } from "vitest";
import { CITY_CANCEL_REASONS, OTHER_CANCEL_REASON, STORE_CANCEL_REASONS, cancelReasonText } from "./cancel-reasons";

describe("motivos de cancelamento", () => {
  it("as duas listas terminam em Outro motivo e não repetem itens", () => {
    for (const list of [STORE_CANCEL_REASONS, CITY_CANCEL_REASONS]) {
      expect(list[list.length - 1]).toBe(OTHER_CANCEL_REASON);
      expect(new Set(list).size).toBe(list.length);
    }
  });
  it("usa o motivo da lista, ou o texto escrito em Outro motivo", () => {
    expect(cancelReasonText("Produto em falta", "ignorado")).toBe("Produto em falta");
    expect(cancelReasonText(OTHER_CANCEL_REASON, "  choveu muito ")).toBe("choveu muito");
    expect(cancelReasonText(OTHER_CANCEL_REASON, "  ")).toBe("");
    expect(cancelReasonText("", "")).toBe("");
  });
});

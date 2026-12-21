import { describe, expect, it } from "vitest";
import { demoAccountsFor } from "./demo";

describe("contas da demonstração", () => {
  it("o app empresarial tem entrada de loja além dos entregadores", () => {
    const labels = demoAccountsFor("parceiro").map((a) => a.label);
    expect(labels).toContain("Loja");
    expect(labels).toContain("Entregador");
  });
  it("cada app lista uma conta só uma vez", () => {
    for (const app of ["cliente", "parceiro", "paineis"] as const) {
      const emails = demoAccountsFor(app).map((a) => a.email);
      expect(new Set(emails).size).toBe(emails.length);
    }
  });
});

import { describe, expect, it } from "vitest";
import { isValidEmail } from "./email";

describe("e-mail do cliente", () => {
  it("aceita endereço comum", () => {
    expect(isValidEmail("cliente@exemplo.com.br")).toBe(true);
    expect(isValidEmail("  cliente@exemplo.com ")).toBe(true);
  });
  it("recusa o que não é e-mail", () => {
    for (const v of ["", "cliente", "cliente@", "@exemplo.com", "cliente@exemplo", "a b@exemplo.com", "a@b@c.com"]) {
      expect(isValidEmail(v)).toBe(false);
    }
  });
});

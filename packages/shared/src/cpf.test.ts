import { describe, expect, it } from "vitest";
import { isValidCPF, maskCPF } from "./cpf";

describe("CPF", () => {
  it("aceita CPF válido com ou sem máscara", () => {
    expect(isValidCPF("123.456.789-09")).toBe(true);
    expect(isValidCPF("52998224725")).toBe(true);
  });
  it("recusa dígito errado, tamanho errado e números repetidos", () => {
    expect(isValidCPF("123.456.789-00")).toBe(false);
    expect(isValidCPF("1234567890")).toBe(false);
    expect(isValidCPF("111.111.111-11")).toBe(false);
  });
  it("mascara enquanto digita", () => {
    expect(maskCPF("123")).toBe("123");
    expect(maskCPF("1234")).toBe("123.4");
    expect(maskCPF("1234567")).toBe("123.456.7");
    expect(maskCPF("12345678909")).toBe("123.456.789-09");
    expect(maskCPF("123456789099999")).toBe("123.456.789-09");
  });
});

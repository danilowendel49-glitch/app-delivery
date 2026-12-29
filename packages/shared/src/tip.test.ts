import { describe, expect, it } from "vitest";
import { crc16, normalizeTipKey, tipAmountOk, tipKeyLabel, tipKeyType, tipPixCode } from "./tip";

describe("chave Pix de gorjeta", () => {
  it("limpa cada tipo de chave", () => {
    expect(normalizeTipKey("celular", "(62) 99999-1234")).toBe("+5562999991234");
    expect(normalizeTipKey("email", " Joao@Exemplo.com ")).toBe("joao@exemplo.com");
    expect(normalizeTipKey("cpf", "529.982.247-25")).toBe("52998224725");
    expect(normalizeTipKey("aleatoria", "123E4567-E89B-12D3-A456-426614174000")).toBe("123e4567-e89b-12d3-a456-426614174000");
  });
  it("recusa chave que não vale para o tipo", () => {
    expect(normalizeTipKey("cpf", "111.111.111-11")).toBeNull();
    expect(normalizeTipKey("celular", "1234")).toBeNull();
    expect(normalizeTipKey("email", "sem arroba")).toBeNull();
    expect(normalizeTipKey("aleatoria", "abc")).toBeNull();
  });
  it("reconhece o tipo da chave salva", () => {
    expect(tipKeyType("+5562999991234")).toBe("celular");
    expect(tipKeyType("joao@exemplo.com")).toBe("email");
    expect(tipKeyType("52998224725")).toBe("cpf");
    expect(tipKeyType("123e4567-e89b-12d3-a456-426614174000")).toBe("aleatoria");
    expect(tipKeyLabel("joao@exemplo.com")).toBe("E-mail: joao@exemplo.com");
    expect(tipKeyLabel("+5562900000008")).toBe("Celular: (62) 90000-0008");
  });
});

describe("Pix copia e cola da gorjeta", () => {
  it("calcula o CRC16 do padrão", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
  it("monta o código com chave, valor, nome e cidade", () => {
    const code = tipPixCode({ key: "123e4567-e89b-12d3-a456-426614174000", amountCents: 500, name: "João", city: "Leopoldo de Bulhões" });
    expect(code.startsWith("000201" + "2658" + "0014br.gov.bcb.pix" + "0136123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(code).toContain("52040000" + "5303986" + "54045.00" + "5802BR" + "5904JOAO" + "6015LEOPOLDO DE BUL");
    expect(code).toContain("62070503***6304");
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });
  it("escreve centavos com duas casas", () => {
    expect(tipPixCode({ key: "joao@exemplo.com", amountCents: 1005, name: "", city: "" })).toContain("540510.05");
    expect(tipPixCode({ key: "joao@exemplo.com", amountCents: 1005, name: "", city: "" })).toContain("5910ENTREGADOR6006BRASIL");
  });
  it("só aceita valor dentro do limite", () => {
    expect(tipAmountOk(100)).toBe(true);
    expect(tipAmountOk(99)).toBe(false);
    expect(tipAmountOk(20001)).toBe(false);
    expect(tipAmountOk(150.5)).toBe(false);
    expect(() => tipPixCode({ key: "k", amountCents: 50, name: "a", city: "b" })).toThrow();
  });
});

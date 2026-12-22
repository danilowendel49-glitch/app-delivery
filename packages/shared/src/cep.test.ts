import { describe, expect, it, vi } from "vitest";
import { cleanCep, formatCep, lookupCep, matchNeighborhood, parseBrasilApi, parseViaCep, sameCity } from "./cep";

const hoods = [{ id: "1", name: "Centro" }, { id: "2", name: "Setor Campo Formoso" }, { id: "3", name: "Jardim Primavera" }];

describe("CEP", () => {
  it("limpa e formata", () => {
    expect(cleanCep("75.275-000")).toBe("75275000");
    expect(cleanCep("7527")).toBeNull();
    expect(formatCep("75275000")).toBe("75275-000");
    expect(formatCep("752")).toBe("752");
  });
  it("acha o bairro mesmo com Setor, Jardim e acento diferentes", () => {
    expect(matchNeighborhood("Campo Formoso", hoods)?.id).toBe("2");
    expect(matchNeighborhood("Jd. Primavera", hoods)?.id).toBe("3");
    expect(matchNeighborhood("CENTRO", hoods)?.id).toBe("1");
    expect(matchNeighborhood("Vila Nova", hoods)).toBeNull();
    expect(matchNeighborhood("", hoods)).toBeNull();
  });
  it("confere a cidade sem acento", () => {
    expect(sameCity("Leopoldo de Bulhoes", "Leopoldo de Bulhões")).toBe(true);
    expect(sameCity("Goiânia", "Orizona")).toBe(false);
  });
  it("lê as duas respostas", () => {
    expect(parseViaCep({ erro: true })).toBeNull();
    expect(parseViaCep({ cep: "75275-000", logradouro: "", bairro: "", localidade: "Orizona", uf: "GO" })?.city).toBe("Orizona");
    expect(parseBrasilApi({ cep: "75275000", street: "Rua A", neighborhood: "Centro", city: "Orizona", state: "GO" })?.street).toBe("Rua A");
  });
  it("usa a BrasilAPI quando o ViaCEP cai", async () => {
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new Error("fora"))
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ cep: "75275000", street: "", neighborhood: "Centro", city: "Orizona", state: "GO" }) });
    expect((await lookupCep("75275-000", fetcher as unknown as typeof fetch))?.neighborhood).toBe("Centro");
  });
  it("CEP que não existe devolve null; os dois fora lança erro", async () => {
    const notFound = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ erro: true }) });
    expect(await lookupCep("00000000", notFound as unknown as typeof fetch)).toBeNull();
    const down = vi.fn().mockRejectedValue(new Error("fora"));
    await expect(lookupCep("75275000", down as unknown as typeof fetch)).rejects.toThrow("Não deu para consultar o CEP agora");
  });
});

import { CUSTOMER_FAQ, customerHelpSubject } from "./order-help";
describe("Precisa de ajuda", () => {
  it("perguntas rápidas com resposta", () => {
    expect(CUSTOMER_FAQ.length).toBeGreaterThanOrEqual(5);
    for (const f of CUSTOMER_FAQ) expect(f.a.length).toBeGreaterThan(20);
  });
  it("assunto do chamado cabe nas 120 letras da central", () => {
    expect(customerHelpSubject("problema", "/checkout")).toBe("Cliente · Tive um problema (tela /checkout)");
    expect(customerHelpSubject("duvida", "/" + "x".repeat(200)).length).toBeLessThanOrEqual(120);
  });
});

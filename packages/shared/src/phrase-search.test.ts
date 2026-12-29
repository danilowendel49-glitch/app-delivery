import { describe, expect, it } from "vitest";
import { hasPhrase, parsePhrase, didYouMean } from "./phrase-search";

describe("busca por frase", () => {
  it("palavra simples continua funcionando", () => {
    const q = parsePhrase("Pizza");
    expect(q.all).toEqual(["pizza"]);
    expect(q.any).toEqual([]);
    expect(q.maxCents).toBeNull();
  });

  it("entende o preço máximo de vários jeitos", () => {
    expect(parsePhrase("algo doce até 20 reais").maxCents).toBe(2000);
    expect(parsePhrase("lanche por R$ 15,50").maxCents).toBe(1550);
    expect(parsePhrase("pizza 40 reais").maxCents).toBe(4000);
    expect(parsePhrase("menos de 12").maxCents).toBe(1200);
    expect(parsePhrase("coca 2 litros").maxCents).toBeNull();
  });

  it("entende o tipo de comida e tira as palavras vazias", () => {
    const q = parsePhrase("Quero algo doce até 20 reais");
    expect(q.all).toEqual([]);
    expect(q.any).toContain("acai");
    expect(q.understood).toEqual(["doces", "até R$ 20,00"]);
  });

  it("barato ordena pelo preço e não vira palavra de busca", () => {
    const q = parsePhrase("hambúrguer barato");
    expect(q.cheapFirst).toBe(true);
    expect(q.all).toEqual([]);
    expect(q.any).toContain("burger");
  });

  it("tira acento e plural", () => {
    expect(parsePhrase("Açaí").all).toEqual(["acai"]);
    expect(parsePhrase("pizzas de calabresa").all).toEqual(["pizza", "calabresa"]);
  });

  it("frase só com palavras vazias não busca", () => {
    expect(hasPhrase(parsePhrase("quero algo para comer"))).toBe(false);
    expect(hasPhrase(parsePhrase("até 30 reais"))).toBe(true);
  });
});

describe("você quis dizer", () => {
  const words = ["Pizza", "Lanche", "Açaí", "Hambúrguer"];
  it("sugere a palavra parecida quando falta ou sobra letra", () => {
    expect(didYouMean("piza", words)).toBe("Pizza");
    expect(didYouMean("asai", words)).toBe("Açaí");
    expect(didYouMean("hamburgue", words)).toBe("Hambúrguer");
  });
  it("não sugere quando a palavra está certa, é curta ou não parece com nada", () => {
    expect(didYouMean("pizza", words)).toBeNull();
    expect(didYouMean("pi", words)).toBeNull();
    expect(didYouMean("furadeira", words)).toBeNull();
  });
});

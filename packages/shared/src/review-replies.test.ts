import { describe, expect, it } from "vitest";
import { isLowRating, suggestedReplies } from "./review-replies";

describe("respostas prontas das avaliações", () => {
  it("nota 1 e 2 é nota baixa; 3 em diante não", () => {
    expect([1, 2, 3, 4, 5].map(isLowRating)).toEqual([true, true, false, false, false]);
    expect(isLowRating(null)).toBe(false);
  });
  it("nota baixa recebe pedido de desculpas e nota alta recebe agradecimento", () => {
    expect(suggestedReplies(1)[0]).toMatch(/Sentimos muito/);
    expect(suggestedReplies(5).every((t) => /obrigad/i.test(t))).toBe(true);
    expect(suggestedReplies(3)).toEqual(suggestedReplies(null));
  });
  it("nenhuma resposta pronta promete desconto, cupom ou devolução", () => {
    for (const n of [1, 2, 3, 4, 5]) for (const t of suggestedReplies(n)) expect(t).not.toMatch(/desconto|cupom|devolv|reembols|grátis/i);
  });
});

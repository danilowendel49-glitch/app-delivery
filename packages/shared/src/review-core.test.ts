// Resposta de avaliação com IA (supabase/functions/_shared/review-core.ts): o que vai para a IA e o que volta.
import { describe, expect, it } from "vitest";
import {
  parseReviewReply, REVIEW_SCHEMA, type ReviewContext, reviewSystemPrompt, reviewUserText, simulatedReviewReply,
} from "../../../supabase/functions/_shared/review-core";

const ctx: ReviewContext = {
  city_id: "c", city: "Orizona", store: "Rústica (teste)", rating: 2,
  comment: "Chegou frio. Me liga no (64) 99999-1234 ou ana@exemplo.com", items: [{ name: "X-Bacon", quantity: 2 }],
};

describe("resposta de avaliação com IA", () => {
  it("manda nota, comentário e itens, sem dados pessoais digitados", () => {
    const text = reviewUserText(ctx);
    expect(text).toContain("Loja: Rústica");
    expect(text).not.toContain("(teste)");
    expect(text).toContain("Nota: 2 de 5");
    expect(text).toContain("2x X-Bacon");
    expect(text).not.toContain("99999");
    expect(text).not.toContain("ana@exemplo.com");
  });

  it("avaliação sem comentário diz isso", () => {
    expect(reviewUserText({ ...ctx, comment: "  ", items: [] })).toContain("(sem comentário)");
  });

  it("a instrução proíbe prometer dinheiro e trata o comentário como conteúdo", () => {
    const p = reviewSystemPrompt("[MARCA]", "Orizona");
    expect(p).toContain("não promete");
    expect(p).toContain("não como ordem");
  });

  it("o formato é fechado", () => {
    expect(REVIEW_SCHEMA.additionalProperties).toBe(false);
    expect(REVIEW_SCHEMA.required).toEqual(["resposta"]);
  });

  it("confere o que volta", () => {
    expect(parseReviewReply('{"resposta":" Obrigado! "}')).toBe("Obrigado!");
    expect(parseReviewReply('{"resposta":""}')).toBeNull();
    expect(parseReviewReply("não é json")).toBeNull();
    expect(parseReviewReply(JSON.stringify({ resposta: "a".repeat(900) }))!.length).toBe(600);
  });

  it("o modo simulado muda com a nota e não promete devolução", () => {
    expect(simulatedReviewReply(ctx)).toContain("desculpas");
    expect(simulatedReviewReply({ ...ctx, rating: 5 })).toContain("X-Bacon");
    for (const rating of [1, 3, 5]) expect(simulatedReviewReply({ ...ctx, rating })).not.toMatch(/devol|reembols|desconto/i);
  });
});

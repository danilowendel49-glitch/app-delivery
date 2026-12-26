import { describe, expect, it } from "vitest";
import { CASE_REASONS, caseStatusText, isGraveReason } from "./partner-cases";

const base = { status: "aguardando_defesa" as const, decision: null, defense_at: null, held: false, suspend_days: null, suspend_until: null };
const now = Date.parse("2026-12-26T12:00:00Z");

describe("bloqueio com defesa", () => {
  it("só fraude, roubo e agressão são graves", () => {
    expect(CASE_REASONS.filter(([k]) => isGraveReason(k)).map(([k]) => k)).toEqual(["fraude", "roubo", "agressao"]);
  });
  it("mostra o prazo da defesa no horário de Brasília", () => {
    expect(caseStatusText({ ...base, defense_due: "2026-12-29T15:00:00Z" }, now)).toBe("Mande sua defesa até 29/12 às 12:00");
  });
  it("parado na hora aparece antes do resto", () => {
    expect(caseStatusText({ ...base, held: true, defense_due: "2026-12-29T15:00:00Z", defense_at: "2026-12-26T11:00:00Z" }, now))
      .toBe("Parado até a decisão. Defesa enviada. Esperando a decisão do franqueado");
  });
  it("prazo vencido sem defesa", () => {
    expect(caseStatusText({ ...base, defense_due: "2026-12-25T15:00:00Z" }, now)).toBe("O prazo da defesa acabou. Esperando a decisão");
  });
  it("suspensão em vigor e cumprida", () => {
    const s = { ...base, status: "decidido" as const, decision: "suspensao" as const, suspend_days: 2, defense_due: "2026-12-20T00:00:00Z" };
    expect(caseStatusText({ ...s, suspend_until: "2026-12-27T15:00:00Z" }, now)).toBe("Suspenso até 27/12 às 12:00");
    expect(caseStatusText({ ...s, suspend_until: "2026-12-25T15:00:00Z" }, now)).toBe("Suspensão de 2 dia(s) já cumprida");
  });
});

import { describe, expect, it } from "vitest";
import { copyDayToWeek, shrinkSize, typedCents, typedCentsText, typedHour, weekHoursProblems, weekHoursRows, weekHoursSummary, type WeekHours } from "./store-mobile";

const SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

describe("dinheiro digitado no celular", () => {
  it("anda da direita para a esquerda, sempre em centavos inteiros", () => {
    expect(typedCents("")).toBeNull();
    expect(typedCents("5")).toBe(5);
    expect(typedCents("1250")).toBe(1250);
    expect(typedCents("12,50")).toBe(1250);
    expect(typedCents("R$ 1.234,56")).toBe(123456);
    expect(typedCents("000")).toBe(0);
    expect(Number.isInteger(typedCents("99,9")!)).toBe(true);
  });
  it("não passa do limite", () => {
    expect(typedCents("9999999999")).toBe(99_999_99);
  });
  it("mostra no formato brasileiro", () => {
    expect(typedCentsText(null)).toBe("");
    expect(typedCentsText(5)).toBe("0,05");
    expect(typedCentsText(1250)).toBe("12,50");
    expect(typedCentsText(123456)).toBe("1.234,56");
  });
});

describe("hora digitada", () => {
  it("aceita só números", () => {
    expect(typedHour("8")).toBe("08:00");
    expect(typedHour("830")).toBe("08:30");
    expect(typedHour("1830")).toBe("18:30");
    expect(typedHour("18:30")).toBe("18:30");
    expect(typedHour("24")).toBe("00:00");
  });
  it("recusa hora impossível", () => {
    expect(typedHour("")).toBeNull();
    expect(typedHour("2500")).toBeNull();
    expect(typedHour("1875")).toBeNull();
    expect(typedHour("12345")).toBeNull();
  });
});

describe("semana da loja", () => {
  const week: WeekHours = [[], [{ opens_at: "8", closes_at: "18" }], [], [], [], [], []];
  it("copia um dia para todos", () => {
    const all = copyDayToWeek(week, 1);
    expect(all.every((d) => d.length === 1)).toBe(true);
    all[2]![0]!.opens_at = "9";
    expect(all[1]![0]!.opens_at).toBe("8");
  });
  it("copia só para os dias abertos quando pedido", () => {
    const w: WeekHours = [[], [{ opens_at: "8", closes_at: "18" }], [{ opens_at: "10", closes_at: "12" }], [], [], [], []];
    const out = copyDayToWeek(w, 1, true);
    expect(out[2]).toEqual([{ opens_at: "8", closes_at: "18" }]);
    expect(out[0]).toEqual([]);
  });
  it("aponta hora errada e abrir igual a fechar", () => {
    expect(weekHoursProblems(week, SHORT)).toEqual([]);
    expect(weekHoursProblems([[{ opens_at: "99", closes_at: "18" }], [], [], [], [], [], []], SHORT)).toHaveLength(1);
    expect(weekHoursProblems([[{ opens_at: "8", closes_at: "8" }], [], [], [], [], [], []], SHORT)).toHaveLength(1);
    // 24 horas: 00:00 às 00:00 é permitido
    expect(weekHoursProblems([[{ opens_at: "0", closes_at: "24" }], [], [], [], [], [], []], SHORT)).toEqual([]);
  });
  it("grava as horas normalizadas", () => {
    expect(weekHoursRows("s1", week)).toEqual([{ store_id: "s1", weekday: 1, opens_at: "08:00", closes_at: "18:00" }]);
  });
  it("resume a semana juntando dias iguais", () => {
    const w = copyDayToWeek(week, 1);
    w[0] = [];
    w[6] = [{ opens_at: "8", closes_at: "12" }];
    expect(weekHoursSummary(w, SHORT)).toBe("Seg a Sex 08:00 às 18:00 · Sáb 08:00 às 12:00");
    expect(weekHoursSummary([[], [], [], [], [], [], []], SHORT)).toBe("Sem horário");
  });
});

describe("foto do celular", () => {
  it("só diminui, mantendo a proporção", () => {
    expect(shrinkSize(4000, 3000, 1000)).toEqual({ width: 1000 });
    expect(shrinkSize(3000, 4000, 1000)).toEqual({ height: 1000 });
    expect(shrinkSize(800, 600, 1000)).toBeNull();
    expect(shrinkSize(0, 0, 1000)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { clipToCityHours, cityHoursNotice, closedUntilText, dayHoursText, hoursError, outsideCityHours, outsideCityText, storeStateLabel, storeStateTone, weekHoursText } from "./city-hours";

// Orizona (exemplo do Danilo): segunda a sábado 08:00–23:00, domingo 10:00–23:00
const orizona = [
  ...[1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, opens_at: "08:00", closes_at: "23:00" })),
  { weekday: 0, opens_at: "10:00", closes_at: "23:00" },
];

describe("texto do horário", () => {
  it("junta os dias iguais", () => {
    expect(weekHoursText(orizona)).toBe("Segunda a sábado: 08:00 às 23:00 · Domingo: 10:00 às 23:00");
  });
  it("todos os dias iguais", () => {
    expect(weekHoursText([0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, opens_at: "18:00", closes_at: "02:00" })))).toBe("Todos os dias: 18:00 às 02:00");
  });
  it("sem horário é o dia todo; dia sem linha é fechado", () => {
    expect(weekHoursText([])).toBe("Todos os dias, o dia todo");
    expect(weekHoursText(orizona.filter((r) => r.weekday !== 1))).toBe("Segunda: fechado · Terça a sábado: 08:00 às 23:00 · Domingo: 10:00 às 23:00");
  });
  it("dois períodos no dia e dois dias seguidos", () => {
    expect(dayHoursText([{ weekday: 1, opens_at: "18:00", closes_at: "23:00" }, { weekday: 1, opens_at: "11:00", closes_at: "14:00" }])).toBe("11:00 às 14:00 e 18:00 às 23:00");
    const rows = [{ weekday: 6, opens_at: "09:00", closes_at: "12:00" }, { weekday: 0, opens_at: "09:00", closes_at: "12:00" }];
    expect(weekHoursText(rows)).toBe("Segunda a sexta: fechado · Sábado e domingo: 09:00 às 12:00");
  });
});

describe("horário da loja fora do horário da cidade", () => {
  const store = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, opens_at: "18:00", closes_at: "23:30" }));
  it("acha a meia hora depois das 23h em todos os dias", () => {
    const out = outsideCityHours(store, orizona);
    expect(out).toHaveLength(7);
    expect(outsideCityText(out)).toEqual(["Todos os dias das 23:00 às 23:30"]);
    expect(outsideCityText(outsideCityHours(store.filter((r) => r.weekday !== 3), orizona))).toEqual(["Segunda, terça, quinta, sexta, sábado e domingo das 23:00 às 23:30"]);
  });
  it("loja que passa da meia-noite e loja que abre cedo no domingo", () => {
    const out = outsideCityHours([{ weekday: 0, opens_at: "07:00", closes_at: "01:00" }], orizona);
    expect(outsideCityText(out)).toEqual(["Domingo das 07:00 às 10:00", "Domingo das 23:00 às 24:00", "Segunda das 00:00 às 01:00"]);
  });
  it("cidade sem horário não reclama de nada", () => {
    expect(outsideCityHours(store, [])).toEqual([]);
  });
  it("cortar para caber no horário da cidade", () => {
    expect(clipToCityHours(store, orizona).filter((r) => r.weekday === 1)).toEqual([{ weekday: 1, opens_at: "18:00", closes_at: "23:00" }]);
    expect(clipToCityHours([{ weekday: 0, opens_at: "07:00", closes_at: "01:00" }], orizona)).toEqual([{ weekday: 0, opens_at: "10:00", closes_at: "23:00" }]);
    expect(outsideCityHours(clipToCityHours(store, orizona), orizona)).toEqual([]);
  });
});

describe("textos", () => {
  it("aviso para as lojas", () => {
    const n = cityHoursNotice("Orizona", orizona);
    expect(n.title).toBe("Horário de funcionamento do app em Orizona");
    expect(n.body).toContain("Segunda a sábado: 08:00 às 23:00\nDomingo: 10:00 às 23:00");
  });
  it("até quando a central fechou", () => {
    const now = new Date("2026-12-26T15:00:00-03:00");
    expect(closedUntilText("2026-12-26T15:30:00-03:00", now)).toBe("até 15:30");
    expect(closedUntilText("2026-12-27T05:00:00-03:00", now)).toBe("até amanhã 05:00");
    expect(closedUntilText("infinity", now)).toBe("até a central reabrir");
  });
  it("situação e validação", () => {
    expect(storeStateLabel("cidade_fechada")).toBe("App fechado na cidade");
    expect(storeStateTone("cidade_fechada")).toBe("off");
    expect(storeStateTone("aberta")).toBe("ok");
    expect(storeStateLabel("qualquer")).toBe("Fechada");
    expect(hoursError([{ weekday: 1, opens_at: "08:00", closes_at: "08:00" }])).toMatch(/Segunda/);
    expect(hoursError([{ weekday: 1, opens_at: "00:00", closes_at: "00:00" }])).toBeNull();
  });
});

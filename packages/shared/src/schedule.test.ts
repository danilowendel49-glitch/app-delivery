import { describe, expect, it } from "vitest";
import { scheduleDays, scheduleLeadMinutes, scheduleReleaseMinutes, scheduleText, storeArrivedAt, storeOpenAt } from "./schedule";

const everyDay = (opens_at: string, closes_at: string) => Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens_at, closes_at }));
// Segunda, 21/12/2026, 15:00 em Goiás (18:00 UTC)
const now = Date.parse("2026-12-21T18:00:00Z");

describe("pedido agendado", () => {
  it("desconta preparo e, na entrega, o caminho", () => {
    expect(scheduleReleaseMinutes(25, "retirada")).toBe(25);
    expect(scheduleReleaseMinutes(25, "entrega")).toBe(40);
    expect(scheduleLeadMinutes(25, "entrega")).toBe(50);
    expect(scheduleLeadMinutes(5, "retirada")).toBe(30);
  });

  it("sabe quando a loja atende, inclusive virando a noite", () => {
    const night = [{ weekday: 5, opens_at: "18:00:00", closes_at: "02:00:00" }];
    expect(storeOpenAt(night, 5, 19 * 60)).toBe(true);
    expect(storeOpenAt(night, 6, 60)).toBe(true);
    expect(storeOpenAt(night, 6, 3 * 60)).toBe(false);
    expect(storeOpenAt(night, 5, 60)).toBe(false);
  });

  it("oferece horários de meia em meia hora dentro do horário da loja", () => {
    const days = scheduleDays(everyDay("18:00:00", "23:30:00"), 25, "entrega", now);
    expect(days[0]!.label).toBe("Hoje");
    expect(days[0]!.slots[0]!.label).toBe("18:00");
    expect(days[0]!.slots.at(-1)?.label).toBe("23:00");
    expect(days[0]!.slots[0]!.iso).toBe("2026-12-21T21:00:00.000Z");
    expect(days[1]!.label).toBe("Amanhã");
    expect(days[2]!.label).toBe("qua. 23/12");
  });

  it("respeita a antecedência mínima e o limite de 7 dias", () => {
    // 15:00 agora, antecedência de 50 minutos: o primeiro horário de hoje é 16:00
    const days = scheduleDays(everyDay("10:00:00", "22:00:00"), 25, "entrega", now);
    expect(days[0]!.slots[0]!.label).toBe("16:00");
    const last = days.at(-1)!;
    expect(last.key).toBe("2026-12-28");
    expect(last.slots.at(-1)?.label).toBe("15:00");
  });

  it("loja sem horário cadastrado não tem o que agendar", () => {
    expect(scheduleDays([], 25, "entrega", now)).toEqual([]);
  });

  it("escreve o horário do jeito que a pessoa fala", () => {
    expect(scheduleText("2026-12-21T22:30:00Z", now)).toBe("hoje às 19:30");
    expect(scheduleText("2026-12-22T15:00:00Z", now)).toBe("amanhã às 12:00");
    expect(scheduleText("2026-12-26T15:00:00Z", now)).toBe("sáb. 26/12 às 12:00");
  });

  it("conta a espera da loja a partir da chegada do pedido", () => {
    const o = { created_at: "2026-12-19T10:00:00Z", order_events: [{ status: "agendado", at: "2026-12-19T10:00:00Z" }, { status: "enviado_loja", at: "2026-12-21T14:20:00Z" }] };
    expect(storeArrivedAt(o)).toBe("2026-12-21T14:20:00Z");
    expect(storeArrivedAt({ created_at: "2026-12-19T10:00:00Z" })).toBe("2026-12-19T10:00:00Z");
  });
});

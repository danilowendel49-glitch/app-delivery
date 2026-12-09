import { describe, expect, it } from "vitest";
import { isCategoryAvailable, isStoreOpenNow, localClock, nextOpeningText } from "./hours";

// 2026-12-09 é quarta-feira (3). 22:00Z = 19:00 em Brasília.
const quarta19h = new Date("2026-12-09T22:00:00Z");
const quinta01h = new Date("2026-12-10T04:00:00Z"); // quinta 01:00 em Brasília
const noite = [{ weekday: 3, opens_at: "18:00:00", closes_at: "23:30:00" }];
const madrugada = [{ weekday: 3, opens_at: "18:00", closes_at: "02:00" }];

describe("horário da loja", () => {
  it("usa o fuso de Brasília", () => {
    expect(localClock(quarta19h)).toEqual({ weekday: 3, minute: 19 * 60 });
  });
  it("aberta dentro do horário e com o botão ligado", () => {
    expect(isStoreOpenNow(noite, true, quarta19h)).toBe(true);
    expect(isStoreOpenNow(noite, false, quarta19h)).toBe(false);
    expect(isStoreOpenNow(noite, true, new Date("2026-12-09T15:00:00Z"))).toBe(false);
  });
  it("horário que passa da meia-noite vale na madrugada seguinte", () => {
    expect(isStoreOpenNow(madrugada, true, quinta01h)).toBe(true);
    expect(isStoreOpenNow(noite, true, quinta01h)).toBe(false);
  });
  it("categoria de café da manhã só de manhã", () => {
    expect(isCategoryAvailable("06:00", "11:00", new Date("2026-12-09T11:00:00Z"))).toBe(true); // 08:00
    expect(isCategoryAvailable("06:00", "11:00", quarta19h)).toBe(false);
    expect(isCategoryAvailable(null, null, quarta19h)).toBe(true);
  });
  it("diz quando abre", () => {
    expect(nextOpeningText(noite, new Date("2026-12-09T15:00:00Z"))).toBe("abre às 18:00");
  });
});

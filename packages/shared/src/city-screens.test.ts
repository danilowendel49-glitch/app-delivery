import { describe, expect, it } from "vitest";
import { CITY_SCREENS, cityPathAllowed, cityScreenAllowed, cityScreensText, couponDefaultValidTo } from "./city-screens";

describe("telas da cidade por pessoa", () => {
  it("lista vazia libera tudo; com lista, só o que está nela", () => {
    expect(cityScreenAllowed([], "caixa")).toBe(true);
    expect(cityScreenAllowed(null, "caixa")).toBe(true);
    expect(cityScreenAllowed(["central", "mapa"], "mapa")).toBe(true);
    expect(cityScreenAllowed(["central", "mapa"], "caixa")).toBe(false);
  });
  it("Central e Pedidos ficam sempre abertos; as outras seguem a lista", () => {
    const p = ["central", "caixa"];
    expect(cityPathAllowed(p, "/cidade")).toBe(true);
    expect(cityPathAllowed(p, "/cidade/pedidos")).toBe(true);
    expect(cityPathAllowed(p, "/cidade/caixa")).toBe(true);
    expect(cityPathAllowed(p, "/cidade/repasses")).toBe(false);
    expect(cityPathAllowed(p, "/cidade/repasses/2026-12")).toBe(false);
    expect(cityPathAllowed([], "/cidade/repasses")).toBe(true);
  });
  it("escreve as telas em português", () => {
    expect(cityScreensText([])).toBe("Todas as telas");
    expect(cityScreensText(["central"])).toBe("Central e Pedidos");
    expect(cityScreensText(["central", "caixa", "mapa"])).toBe("Central, Pedidos, Mapa e Caixa");
  });
  it("tem as 19 telas do banco, sem repetir", () => {
    expect(new Set(CITY_SCREENS.map((s) => s.key)).size).toBe(19);
  });
  it("calcula a validade padrão do cupom no fim do dia de Brasília", () => {
    expect(couponDefaultValidTo(30, new Date("2026-12-22T15:00:00Z"))).toBe("2027-01-22T02:59:00.000Z");
    expect(couponDefaultValidTo(null)).toBeNull();
  });
});

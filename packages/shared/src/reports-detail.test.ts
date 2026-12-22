import { describe, expect, it } from "vitest";
import { changeText, hourMatrix, monthLabel, percentChange, reportFileName, usedHours } from "./reports-detail";

describe("relatórios detalhados", () => {
  it("rótulo do mês", () => {
    expect(monthLabel("2026-03-01")).toBe("mar/26");
    expect(monthLabel("2025-12-01")).toBe("dez/25");
  });
  it("variação contra o período anterior", () => {
    expect(percentChange(100, 112)).toBe(12);
    expect(percentChange(0, 5)).toBeNull();
    expect(percentChange(0, 0)).toBe(0);
    expect(changeText(200, 190)).toBe("−5%");
    expect(changeText(0, 3)).toBe("novo");
    expect(changeText(10, 10)).toBe("igual");
  });
  it("monta a grade de dia e hora e ignora valores fora", () => {
    const { grid, max } = hourMatrix([{ weekday: 5, hour: 20, orders: 3 }, { weekday: 5, hour: 20, orders: 2 }, { weekday: 9, hour: 1, orders: 7 }]);
    expect(grid[5]![20]).toBe(5);
    expect(max).toBe(5);
    expect(usedHours(grid)).toEqual([20]);
  });
  it("nome de arquivo sem acento nem espaço", () => {
    expect(reportFileName(["relatório", "Leopoldo de Bulhões", "2026-12-01", "a", "2026-12-22"])).toBe("relatorio-leopoldo-de-bulhoes-2026-12-01-a-2026-12-22");
  });
});

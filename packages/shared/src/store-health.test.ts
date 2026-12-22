import { describe, expect, it } from "vitest";
import { firstStepsList, storeHealthLevel, storeHealthLines, type StoreHealth } from "./store-health";

const base: StoreHealth = {
  days: 30, orders: 40, score: 92, cancel_pct: 0, cancelled: 0, late_pct: 0, prep_min: 18, prep_goal_min: 25,
  accept_min: 1, issues: 0, issue_pct: 0, rating: 4.8, reviews: 12,
};

describe("saúde da loja", () => {
  it("dá a faixa da nota", () => {
    expect(storeHealthLevel(null)).toBeNull();
    expect(storeHealthLevel(90)?.tone).toBe("ok");
    expect(storeHealthLevel(70)?.tone).toBe("warn");
    expect(storeHealthLevel(40)?.tone).toBe("bad");
  });
  it("mostra primeiro o que está pior", () => {
    const lines = storeHealthLines({ ...base, cancel_pct: 12, late_pct: 15 });
    expect(lines[0]!.key).toBe("cancel");
    expect(lines[0]!.tone).toBe("bad");
    expect(lines[1]!.key).toBe("late");
    expect(lines[1]!.tip).toContain("18 min");
  });
  it("loja em dia fica toda verde e usa vírgula", () => {
    const lines = storeHealthLines({ ...base, cancel_pct: 1.5 });
    expect(lines.every((l) => l.tone === "ok")).toBe(true);
    expect(lines.find((l) => l.key === "cancel")!.value).toBe("1,5%");
  });
});

describe("primeiros passos", () => {
  it("marca o que falta e conta os produtos", () => {
    const list = firstStepsList({ logo: true, cover: false, hours: true, products: 4, photos: 0, pix_key: false, printed: false, first_order: false });
    expect(list.filter((s) => s.done).map((s) => s.key)).toEqual(["logo", "hours"]);
    expect(list.find((s) => s.key === "products")!.label).toContain("4 de 10");
  });
});

import { describe, expect, it } from "vitest";
import { prepStartedAt, prepState } from "./store-prep";

const t0 = Date.parse("2026-12-21T20:00:00Z");
const at = (min: number) => new Date(t0 + min * 60_000).toISOString();

describe("tempo de preparo", () => {
  it("começa no aceite, ou no em_preparo se não houver aceite", () => {
    expect(prepStartedAt({ order_events: [{ status: "enviado_loja", at: at(-2) }, { status: "aceito", at: at(0) }] })).toBe(at(0));
    expect(prepStartedAt({ order_events: [{ status: "em_preparo", at: at(1) }] })).toBe(at(1));
    expect(prepStartedAt({ order_events: [] })).toBeNull();
  });
  it("conta os minutos contra o tempo da loja", () => {
    const s = prepState("em_preparo", at(0), 20, t0 + 12 * 60_000 + 30_000)!;
    expect(s).toMatchObject({ minutes: 12, target: 20, late: false, text: "12 de 20 min" });
    expect(s.ratio).toBeCloseTo(0.6);
  });
  it("avisa atraso depois do tempo combinado", () => {
    expect(prepState("aceito", at(0), 20, t0 + 26 * 60_000)).toMatchObject({ late: true, ratio: 1, text: "Atrasado 6 min" });
    expect(prepState("aceito", at(0), 20, t0 + 20 * 60_000)!.late).toBe(false);
  });
  it("só vale para pedido em preparo", () => {
    expect(prepState("pronto", at(0), 20, t0)).toBeNull();
    expect(prepState("enviado_loja", at(0), 20, t0)).toBeNull();
    expect(prepState("aceito", null, 20, t0)).toBeNull();
  });
  it("tempo zero da loja não quebra a conta", () => {
    expect(prepState("aceito", at(0), 0, t0)!.target).toBe(1);
    expect(prepState("aceito", at(0), 20, t0)!.text).toBe("Começou agora · 20 min");
  });
});

describe("tempo decorrido curto", () => {
  it("minutos, horas e dias", async () => {
    const { elapsedText } = await import("./store-prep");
    expect(elapsedText(8)).toBe("8 min");
    expect(elapsedText(60)).toBe("1h");
    expect(elapsedText(195)).toBe("3h15");
    expect(elapsedText(1440)).toBe("1 dia");
    expect(elapsedText(13038)).toBe("9 dias");
    expect(elapsedText(-3)).toBe("0 min");
  });
});

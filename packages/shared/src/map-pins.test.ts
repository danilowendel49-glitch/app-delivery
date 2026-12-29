import { describe, expect, it } from "vitest";
import { placePinLabels, spreadPins } from "./map-pins";

describe("lojas perto uma da outra no mapa", () => {
  it("não mexe em quem já está longe", () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    expect(spreadPins(pts, 36)).toEqual(pts);
  });
  it("separa 30 lojas no mesmo endereço, sem uma tampar a outra", () => {
    const out = spreadPins(Array.from({ length: 30 }, () => ({ x: 50, y: 50 })), 36);
    expect(out[0]).toEqual({ x: 50, y: 50 });
    for (let i = 0; i < out.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(out[i]!.x - out[j]!.x, out[i]!.y - out[j]!.y)).toBeGreaterThanOrEqual(35.9);
  });
  it("nome troca de lado quando à direita tem outra loja ou a borda", () => {
    const size = { w: 500, h: 300 };
    expect(placePinLabels([{ x: 200, y: 100, width: 80 }], [], size)).toEqual(["right"]);
    expect(placePinLabels([{ x: 480, y: 100, width: 80 }], [], size)).toEqual(["left"]);
    expect(placePinLabels([{ x: 200, y: 100, width: 80 }, { x: 240, y: 100, width: 80 }], [], size)).toEqual(["left", "right"]);
    expect(placePinLabels([{ x: 200, y: 100, width: 80 }], [{ x: 240, y: 100 }, { x: 160, y: 100 }], size)).toEqual(["below"]);
  });
  it("sem espaço em lado nenhum, fica sem nome", () => {
    expect(placePinLabels([{ x: 20, y: 20, width: 200 }], [], { w: 40, h: 40 })).toEqual([null]);
  });
});

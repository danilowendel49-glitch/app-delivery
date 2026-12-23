import { describe, expect, it } from "vitest";
import { realtimeTopic } from "./realtime";

describe("realtimeTopic", () => {
  it("nunca repete o nome, mesmo com a mesma base", () => {
    const names = new Set(Array.from({ length: 200 }, () => realtimeTopic("pedidos-ativos-u1")));
    expect(names.size).toBe(200);
  });
  it("mantém a base no começo do nome", () => {
    expect(realtimeTopic("loja-42").startsWith("loja-42-")).toBe(true);
  });
});

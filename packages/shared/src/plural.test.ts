import { describe, expect, it } from "vitest";
import { plural } from "./plural";

describe("plural", () => {
  it("usa o singular só para 1", () => {
    expect(plural(1, "pedido", "pedidos")).toBe("1 pedido");
    expect(plural(0, "pedido", "pedidos")).toBe("0 pedidos");
    expect(plural(2, "entregador online", "entregadores online")).toBe("2 entregadores online");
  });
  it("separa milhar como no Brasil", () => {
    expect(plural(1200, "pedido", "pedidos")).toBe("1.200 pedidos");
  });
});

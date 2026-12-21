import { describe, expect, it } from "vitest";
import { isStoreOwner, storeScreensFor, storeScreensText } from "./store-screens";

const S = "loja-1";
describe("telas liberadas da loja", () => {
  it("o dono usa todas", () => {
    expect(storeScreensFor([{ role: "loja_dono", store_id: S, permissions: [] }], S)).toHaveLength(7);
    expect(isStoreOwner([{ role: "loja_dono", store_id: S }], S)).toBe(true);
  });
  it("o funcionário só as liberadas, na ordem do menu", () => {
    expect(storeScreensFor([{ role: "loja_funcionario", store_id: S, permissions: ["repasses", "pedidos", "cofre"] }], S)).toEqual(["pedidos", "repasses"]);
    expect(isStoreOwner([{ role: "loja_funcionario", store_id: S }], S)).toBe(false);
  });
  it("papel de outra loja não conta", () => {
    expect(storeScreensFor([{ role: "loja_dono", store_id: "outra" }, { role: "loja_funcionario", store_id: S, permissions: null }], S)).toEqual([]);
  });
  it("resume as telas em texto", () => {
    expect(storeScreensText(["cardapio", "pedidos"])).toBe("Pedidos, Cardápio");
    expect(storeScreensText([])).toBe("Nenhuma tela");
    expect(storeScreensText(["pedidos", "cardapio", "numeros", "cupons", "avaliacoes", "repasses", "dados"])).toBe("Todas as telas");
  });
});

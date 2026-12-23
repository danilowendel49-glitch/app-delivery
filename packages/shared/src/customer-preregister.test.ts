import { describe, expect, it } from "vitest";
import { preregisterMessage, preregisterWhatsappLink } from "./customer-preregister";

describe("pré-cadastro do cliente pela central", () => {
  const msg = preregisterMessage({ name: "  Maria  da Silva ", phone: "62977771234", appUrl: "https://exemplo.com/app", cityName: "Orizona" });

  it("chama pelo nome digitado e mostra o celular formatado", () => {
    expect(msg).toContain("Olá, Maria da Silva!");
    expect(msg).toContain("(62) 97777-1234");
    expect(msg).toContain("de Orizona");
  });

  it("explica que não tem senha e que o aceite dos termos é dele", () => {
    expect(msg).toContain("não precisa de senha");
    expect(msg).toContain("aceite os termos");
    expect(msg).not.toMatch(/senha:/i);
  });

  it("monta o link do WhatsApp só com número válido", () => {
    expect(preregisterWhatsappLink("(62) 97777-1234", "oi")).toBe("https://wa.me/5562977771234?text=oi");
    expect(preregisterWhatsappLink("1234", "oi")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { chatChannelsFor, isChatOpen, storeQuickReplies, unreadCount } from "./order-chat";

describe("chat do pedido", () => {
  it("cada um vê só as conversas dele", () => {
    expect(chatChannelsFor("cliente", false)).toEqual([{ channel: "loja_cliente", with: "Loja" }]);
    expect(chatChannelsFor("cliente", true).map((c) => c.with)).toEqual(["Loja", "Entregador"]);
    expect(chatChannelsFor("loja", true).map((c) => c.channel)).toEqual(["loja_cliente", "loja_entregador"]);
    expect(chatChannelsFor("entregador", true).map((c) => c.channel)).toEqual(["entregador_cliente", "loja_entregador"]);
    expect(chatChannelsFor("entregador", false)).toEqual([]);
  });
  it("fecha quando o pedido termina", () => {
    expect(isChatOpen("em_preparo")).toBe(true);
    expect(isChatOpen("coletado")).toBe(true);
    expect(isChatOpen("entregue")).toBe(false);
    expect(isChatOpen("cancelado_loja")).toBe(false);
  });
  it("não lidas: só as da outra ponta, depois da última olhada", () => {
    const msgs = [
      { sender_role: "cliente" as const, created_at: "2026-12-21T16:00:00Z" },
      { sender_role: "loja" as const, created_at: "2026-12-21T16:01:00Z" },
      { sender_role: "cliente" as const, created_at: "2026-12-21T16:02:00Z" },
    ];
    expect(unreadCount(msgs, "loja", null)).toBe(2);
    expect(unreadCount(msgs, "loja", "2026-12-21T16:01:30Z")).toBe(1);
    expect(unreadCount(msgs, "cliente", null)).toBe(1);
  });
});

describe("storeQuickReplies", () => {
  it("não oferece 'está pronto' para pedido que acabou de chegar", () => {
    const r = storeQuickReplies("loja_cliente", "enviado_loja");
    expect(r.some((t) => t.includes("pronto"))).toBe(false);
    expect(r.length).toBeGreaterThan(0);
  });
  it("muda o texto do pronto para retirada", () => {
    expect(storeQuickReplies("loja_cliente", "pronto", "retirada")[0]).toContain("vir buscar");
    expect(storeQuickReplies("loja_cliente", "pronto", "entrega")[0]).toContain("entregador");
  });
  it("com o entregador não usa frases para o cliente", () => {
    for (const t of storeQuickReplies("loja_entregador", "em_preparo")) expect(t).not.toContain("Seu pedido");
  });
  it("pedido encerrado não tem resposta pronta", () => {
    expect(storeQuickReplies("loja_cliente", "entregue")).toEqual([]);
  });
});

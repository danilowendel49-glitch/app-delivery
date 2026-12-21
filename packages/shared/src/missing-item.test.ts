import { describe, expect, it } from "vitest";
import { canReportMissingItem, issueTextForCustomer, issueTextForStore, missingOptionText, openMissingItems, type OrderIssue } from "./missing-item";

const issue = (over: Partial<OrderIssue>): OrderIssue => ({
  id: "i1", resolution: "estorno", item_ids: ["a"], items: [{ id: "a", name: "Batata", quantity: 1, total_cents: 3490 }],
  amount_cents: 3490, refund_cents: 3490, store_charge_cents: 3490, resend_order_id: null, created_at: "2026-12-21T12:00:00Z", ...over,
});
const order = { status: "entregue" as const, type: "entrega" as const, source: "app", order_items: [{ id: "a" }, { id: "b" }] };

describe("item que faltou", () => {
  it("só aparece depois que o pedido saiu da loja", () => {
    expect(canReportMissingItem(order)).toBe(true);
    expect(canReportMissingItem({ ...order, status: "coletado" })).toBe(true);
    expect(canReportMissingItem({ ...order, status: "pronto" })).toBe(false);
    expect(canReportMissingItem({ ...order, source: "reenvio" })).toBe(false);
  });
  it("item já resolvido sai da lista", () => {
    expect(openMissingItems({ ...order, order_issues: [issue({})] }).map((i) => i.id)).toEqual(["b"]);
    expect(canReportMissingItem({ ...order, order_issues: [issue({ item_ids: ["a", "b"] })] })).toBe(false);
  });
  it("explica cada saída para a loja", () => {
    expect(missingOptionText("estorno", { type: "entrega", payment_method: "pix_online" }, 3490)).toContain("R$ 34,90 voltam para o cliente");
    expect(missingOptionText("estorno", { type: "entrega", payment_method: "dinheiro_entrega" }, 3490)).toContain("direto a ele");
    expect(missingOptionText("reenvio", { type: "retirada", payment_method: "pix_online" }, 3490)).toContain("não tem reenvio");
  });
  it("resume para a loja e para o cliente", () => {
    expect(issueTextForStore(issue({}))).toBe("Faltou 1× Batata. R$ 34,90 devolvidos ao cliente, por conta da loja.");
    expect(issueTextForCustomer(issue({ refund_cents: 0, store_charge_cents: 0 }))).toBe("Faltou 1× Batata. A loja vai devolver R$ 34,90 direto para você.");
    expect(issueTextForCustomer(issue({ resolution: "reenvio", refund_cents: 0, store_charge_cents: 700 }))).toContain("mandando de novo");
  });
});

// Comanda do pedido em ESC/POS, igual à do app de impressora do computador.
// A loja não recebe o telefone do cliente, então ele não sai na comanda.
import { buildReceipt, itemExtraLines } from "@app/shared";
import { loadSavedPrinter, printBytes, type SavedPrinter } from "./printer";
import { STORE_ORDER_SELECT, type StoreOrder } from "./store";
import { supabase } from "./supabase";

export function storeOrderReceipt(o: StoreOrder, storeName: string, customerName: string, p: Pick<SavedPrinter, "width" | "codePage">, reprint = false): Uint8Array {
  return buildReceipt({
    number: o.number, storeName, createdAt: o.created_at, type: o.type, paymentMethod: o.payment_method,
    subtotalCents: o.subtotal_cents, deliveryFeeCents: o.delivery_fee_cents, discountCents: o.discount_cents + o.cashback_used_cents, totalCents: o.total_cents,
    changeForCents: o.change_for_cents, notes: o.notes, customerName, customerPhone: null, address: o.address_snapshot, reprint,
    items: o.order_items.map((i) => ({
      quantity: i.quantity, name: i.product_snapshot?.name ?? "Item", totalCents: i.total_cents,
      options: [...(i.options_snapshot ?? []).map((x) => x.name), ...itemExtraLines(i.product_snapshot)], notes: i.product_snapshot?.notes ?? null,
    })),
  }, { width: p.width, codePage: p.codePage });
}

/** Comanda de teste, para conferir acentos e largura do papel. */
export function testReceipt(storeName: string, p: Pick<SavedPrinter, "width" | "codePage">): Uint8Array {
  return buildReceipt({
    number: 0, storeName, createdAt: new Date().toISOString(), type: "retirada", paymentMethod: "pix_online",
    subtotalCents: 0, deliveryFeeCents: 0, discountCents: 0, totalCents: 0, changeForCents: null,
    notes: "Teste de impressão: ç ã õ é ê ó á", customerName: "Teste", customerPhone: null, address: null, items: [],
  }, { width: p.width, codePage: p.codePage });
}

/** Busca o pedido e imprime na impressora salva. `onlyAuto`: só se a loja ligou "imprimir sozinho ao aceitar". */
export async function printStoreOrder(orderId: string, storeName: string, opts: { onlyAuto?: boolean; reprint?: boolean } = {}): Promise<"impresso" | "sem_impressora"> {
  const p = await loadSavedPrinter();
  if (!p || (opts.onlyAuto && !p.autoPrint)) return "sem_impressora";
  const [{ data, error }, { data: cust }] = await Promise.all([
    supabase.from("orders").select(STORE_ORDER_SELECT).eq("id", orderId).single(),
    supabase.rpc("order_customer", { order_id: orderId }),
  ]);
  if (error || !data) throw new Error("Não achei o pedido para imprimir.");
  const name = (cust as { name?: string } | null)?.name ?? "Cliente";
  await printBytes(p, storeOrderReceipt(data as unknown as StoreOrder, storeName, name, p, opts.reprint));
  return "impresso";
}

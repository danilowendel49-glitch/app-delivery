// Comanda do pedido em ESC/POS, igual à do app de impressora do computador.
// A loja não recebe o telefone do cliente, então ele não sai na comanda.
import { buildJobTicket, buildReceipt, itemExtraLines, itemsForJob, type PrintJobInfo } from "@app/shared";
import { loadSavedPrinter, printBytes, type SavedPrinter } from "./printer";
import { STORE_ORDER_SELECT, type StoreOrder } from "./store";
import { supabase } from "./supabase";

export function storeOrderReceipt(o: StoreOrder, storeName: string, customerName: string, p: Pick<SavedPrinter, "width" | "codePage">, reprint = false,
  job: PrintJobInfo = { reason: reprint ? "reimpressao" : "aceito", itemIds: null, copies: 1, station: null }): Uint8Array {
  return buildJobTicket({
    number: o.number, storeName, createdAt: o.created_at, type: o.type, paymentMethod: o.payment_method,
    subtotalCents: o.subtotal_cents, deliveryFeeCents: o.delivery_fee_cents, discountCents: o.discount_cents + o.cashback_used_cents, totalCents: o.total_cents,
    changeForCents: o.change_for_cents, notes: o.notes, customerName, customerPhone: null, address: o.address_snapshot, reprint,
    items: itemsForJob(o.order_items, job.itemIds).map((i) => ({
      quantity: i.quantity, name: i.product_snapshot?.name ?? "Item", totalCents: i.total_cents,
      options: [...(i.options_snapshot ?? []).map((x) => x.name), ...itemExtraLines(i.product_snapshot)], notes: i.product_snapshot?.notes ?? null,
    })),
  }, job, { width: p.width, codePage: p.codePage });
}

/** Comanda de teste, para conferir acentos e largura do papel. */
export function testReceipt(storeName: string, p: Pick<SavedPrinter, "width" | "codePage" | "station">): Uint8Array {
  if (p.station) {
    return buildJobTicket({
      number: 0, storeName, createdAt: new Date().toISOString(), type: "retirada", paymentMethod: "pix_online",
      subtotalCents: 0, deliveryFeeCents: 0, discountCents: 0, totalCents: 0, changeForCents: null,
      notes: "Teste de impressão: ç ã õ é ê ó á", customerName: "Teste", customerPhone: null, address: null,
      items: [{ quantity: 1, name: "Item de teste", totalCents: 0, options: [] }],
    }, { reason: "aceito", itemIds: null, copies: 1, station: p.station }, { width: p.width, codePage: p.codePage });
  }
  return buildReceipt({
    number: 0, storeName, createdAt: new Date().toISOString(), type: "retirada", paymentMethod: "pix_online",
    subtotalCents: 0, deliveryFeeCents: 0, discountCents: 0, totalCents: 0, changeForCents: null,
    notes: "Teste de impressão: ç ã õ é ê ó á", customerName: "Teste", customerPhone: null, address: null, items: [],
  }, { width: p.width, codePage: p.codePage });
}

type StationJob = { id: string; reason: PrintJobInfo["reason"]; item_ids: string[] | null; copies: number; printed_at: string | null };

/** Trabalho da fila desta impressora para o pedido (o banco divide o pedido entre as impressoras da loja). */
async function stationJob(orderId: string, stationId: string): Promise<StationJob | null> {
  for (let tryNo = 0; tryNo < 3; tryNo++) {
    const { data } = await supabase.from("print_jobs").select("id, reason, item_ids, copies, printed_at")
      .eq("order_id", orderId).eq("printer_id", stationId).order("created_at", { ascending: false }).limit(1);
    if (data?.[0]) return data[0] as StationJob;
    await new Promise((r) => setTimeout(r, 700));
  }
  return null;
}

/** Busca o pedido e imprime na impressora salva. `onlyAuto`: só se a loja ligou "imprimir sozinho ao aceitar". */
export async function printStoreOrder(orderId: string, storeName: string, opts: { onlyAuto?: boolean; reprint?: boolean } = {}): Promise<"impresso" | "sem_impressora" | "nada_aqui"> {
  const p = await loadSavedPrinter();
  if (!p || (opts.onlyAuto && !p.autoPrint)) return "sem_impressora";
  const [{ data, error }, { data: cust }] = await Promise.all([
    supabase.from("orders").select(STORE_ORDER_SELECT).eq("id", orderId).single(),
    supabase.rpc("order_customer", { order_id: orderId }),
  ]);
  if (error || !data) throw new Error("Não achei o pedido para imprimir.");
  const name = (cust as { name?: string } | null)?.name ?? "Cliente";
  const order = data as unknown as StoreOrder;
  if (!p.station) {
    await printBytes(p, storeOrderReceipt(order, storeName, name, p, opts.reprint));
    return "impresso";
  }
  // Este celular é uma das impressoras da loja (ex.: Cozinha): sai só o que é dela
  const job = await stationJob(orderId, p.station.id);
  if (!job) return "nada_aqui"; // nenhum item deste pedido vai para esta impressora
  if (opts.onlyAuto && job.printed_at) return "impresso"; // outro aparelho desta impressora já imprimiu
  const reprint = opts.reprint || Boolean(job.printed_at);
  await printBytes(p, storeOrderReceipt(order, storeName, name, p, reprint, {
    reason: reprint ? "reimpressao" : job.reason, itemIds: job.item_ids, copies: reprint ? 1 : job.copies, station: p.station,
  }));
  if (!job.printed_at) await supabase.from("print_jobs").update({ printed_at: new Date().toISOString(), printer: `celular:${p.name}` }).eq("id", job.id);
  void supabase.rpc("printer_heartbeat", { printer_ids: [p.station.id] });
  return "impresso";
}

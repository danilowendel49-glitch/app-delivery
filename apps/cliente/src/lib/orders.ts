import type { OrderStatus, PaymentMethod } from "@app/shared";
import type { Cart } from "./cart";
import { supabase } from "./supabase";

export type QuoteItem = {
  product_id: string; name: string; quantity: number; unit_price_cents: number; total_cents: number;
  options: { group: string; name: string; price_cents: number }[]; notes: string | null;
};
export type Quote = {
  items: QuoteItem[];
  subtotal_cents: number;
  delivery_fee_cents: number;
  free_by_store: boolean;
  neighborhood: string | null;
  discount_cents: number;
  service_fee_cents: number;
  cashback_balance_cents: number;
  cashback_usable_cents: number;
  cashback_used_cents: number;
  cashback_earn_cents: number;
  total_cents: number;
  coupon: { code?: string; discount_cents: number } | null;
  coupon_error: string | null;
  errors: string[];
};

/** O que vai para o servidor: só ids e quantidades. O preço é sempre calculado lá. */
export const cartToItems = (cart: NonNullable<Cart>) =>
  cart.items.map((i) => ({ product_id: i.productId, quantity: i.quantity, selection: i.selection, notes: i.notes || null, ...(i.grams ? { grams: i.grams } : {}) }));

// address pode ser null (retirada); o tipo gerado não sabe disso.
export async function fetchQuote(cart: NonNullable<Cart>, type: "entrega" | "retirada", address: string | null, coupon: string | null,
  useCashback = false, scheduledFor: string | null = null) {
  const { data, error } = await supabase.rpc("quote_order", {
    store: cart.storeId, type, address: address as string, items: cartToItems(cart), coupon: coupon ?? undefined, use_cashback: useCashback,
    scheduled_for: scheduledFor ?? undefined,
  });
  if (error) throw new Error(friendly(error.message));
  return data as unknown as Quote;
}

export type PlaceArgs = {
  cart: NonNullable<Cart>; type: "entrega" | "retirada"; address: string | null; method: PaymentMethod;
  coupon: string | null; changeForCents: number | null; notes: string; clientKey: string; fullName?: string; cpf?: string;
  useCashback?: boolean; scheduledFor?: string | null;
  /** Maquininha na entrega: crédito, débito ou Pix na maquininha */
  cardKind?: string | null;
};

export async function placeOrder(a: PlaceArgs) {
  const { data, error } = await supabase.rpc("place_order", {
    store: a.cart.storeId, type: a.type, address: a.address as string, items: cartToItems(a.cart),
    payment_method: a.method, coupon: a.coupon ?? undefined, change_for_cents: a.changeForCents ?? undefined,
    notes: a.notes || undefined, client_key: a.clientKey, full_name: a.fullName || undefined, cpf: a.cpf || undefined,
    use_cashback: a.useCashback ?? false, scheduled_for: a.scheduledFor ?? undefined,
  });
  if (error) throw new Error(friendly(error.message));
  const r = data as unknown as { order_id: string; number: number; status: OrderStatus; needs_payment: boolean };
  // A forma da maquininha é só informação para o entregador e a central: se falhar, o pedido segue
  if (a.method === "cartao_entrega" && a.cardKind) {
    await supabase.rpc("set_order_card_kind", { order_id: r.order_id, kind: a.cardKind }).then(() => undefined, () => undefined);
  }
  return r;
}

export type PaymentInfo = {
  order_status: OrderStatus; payment_status: string; method: PaymentMethod; amount_cents: number;
  pix_payload: string | null; pix_image: string | null; invoice_url: string | null; expires_at: string | null;
  simulated?: boolean; error?: string;
};

/** Pede (ou recupera) a cobrança Pix/cartão. simulate: só no teste local, sem chave do Asaas. */
export async function getPayment(orderId: string, simulate = false): Promise<PaymentInfo> {
  const { data, error } = await supabase.functions.invoke("pagamento", { body: { order_id: orderId, simulate } });
  if (error) {
    const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(body?.error ?? "Não deu para gerar o pagamento agora. Tente de novo.");
  }
  return data as PaymentInfo;
}

export async function cancelOrder(orderId: string) {
  const { error } = await supabase.rpc("cancel_my_order", { order_id: orderId });
  if (error) throw new Error(friendly(error.message));
}

/** Mensagens do banco já vêm em português; erros de rede viram um aviso simples. */
function friendly(message: string) {
  if (/fetch|network|Failed to/i.test(message)) return "Sem conexão. Confira a internet e tente de novo.";
  return message;
}

/** Id para não criar pedido em dobro se a pessoa tocar duas vezes no botão. */
export function newClientKey() {
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
}

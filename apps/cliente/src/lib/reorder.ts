import { formatGrams } from "@app/shared";
import type { CartItem } from "./cart";
import { supabase } from "./supabase";

type Reorder = {
  store: { id: string; name: string; city_id: string; open: boolean };
  items: { product_id: string; name: string; photo_url: string | null; quantity: number; selection: Record<string, string[]>; options_text: string; unit_cents: number; notes: string | null; grams?: number }[];
  missing: string[];
};

type Add = (store: { id: string; name: string; cityId: string }, item: Omit<CartItem, "key">) => "ok" | "other_store";

/**
 * Pedir de novo: monta a sacola com o cardápio e o preço de hoje.
 * Devolve "ok" (com o aviso do que ficou de fora) ou a frase do problema.
 */
export async function reorderToCart(orderId: string, cart: { storeId: string; storeName: string; items: unknown[] } | null, add: Add):
  Promise<{ ok: true; notice: string | null } | { ok: false; notice: string }> {
  const { data, error } = await supabase.rpc("reorder_items", { order_id: orderId });
  if (error) return { ok: false, notice: error.message };
  const r = data as unknown as Reorder;
  if (r.items.length === 0) return { ok: false, notice: "Os itens deste pedido não estão mais disponíveis no cardápio." };
  if (cart && cart.items.length && cart.storeId !== r.store.id) {
    return { ok: false, notice: `Sua sacola tem itens de ${cart.storeName}. Esvazie a sacola para pedir de novo aqui.` };
  }
  r.items.forEach((i) => {
    add({ id: r.store.id, name: r.store.name, cityId: r.store.city_id }, {
      productId: i.product_id, name: i.name, photoUrl: i.photo_url, quantity: i.quantity,
      selection: i.selection, optionsText: [i.grams ? formatGrams(i.grams) : null, i.options_text].filter(Boolean).join(" · "), unitCents: i.unit_cents, notes: i.notes ?? "",
      ...(i.grams ? { grams: i.grams } : {}),
    });
  });
  const parts = [
    r.missing.length ? `Ficou de fora porque mudou no cardápio: ${r.missing.join(", ")}.` : null,
    r.store.open ? null : "A loja está fechada agora. Sua sacola fica guardada, ou agende o pedido no pagamento.",
  ].filter(Boolean);
  return { ok: true, notice: parts.length ? parts.join(" ") : null };
}

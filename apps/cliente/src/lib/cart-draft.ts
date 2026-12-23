import type { CartItem } from "./cart";
import { supabase } from "./supabase";

type Draft = {
  store: { id: string; name: string; city_id: string; open: boolean };
  items: { product_id: string; name: string; photo_url: string | null; quantity: number; unit_cents: number }[];
  missing: number;
};
type Add = (store: { id: string; name: string; cityId: string }, item: Omit<CartItem, "key">, replace?: boolean) => "ok" | "other_store";

/**
 * Sacola montada pela assistente no WhatsApp: o link traz só o número do rascunho.
 * O banco confere que é do próprio cliente e devolve os itens com o cardápio e o preço de agora.
 */
export async function draftToCart(draftId: string, clear: () => void, add: Add): Promise<{ ok: boolean; notice: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(draftId)) return { ok: false, notice: "Este link não é válido." };
  const { data, error } = await supabase.rpc("cart_draft", { draft: draftId });
  if (error) return { ok: false, notice: error.message };
  const d = data as unknown as Draft;
  if (d.items.length === 0) return { ok: false, notice: "Os itens desta sacola não estão mais disponíveis no cardápio." };
  clear();
  d.items.forEach((i) => {
    add({ id: d.store.id, name: d.store.name, cityId: d.store.city_id }, {
      productId: i.product_id, name: i.name, photoUrl: i.photo_url, quantity: i.quantity, selection: {}, optionsText: "", unitCents: i.unit_cents, notes: "",
    }, true);
  });
  return {
    ok: true,
    notice: [
      "Sacola montada pelo WhatsApp. Confira os itens antes de continuar.",
      d.missing > 0 ? "Algum item ficou de fora porque mudou no cardápio." : null,
      d.store.open ? null : "A loja está fechada agora. Sua sacola fica guardada, ou agende o pedido no pagamento.",
    ].filter(Boolean).join(" "),
  };
}

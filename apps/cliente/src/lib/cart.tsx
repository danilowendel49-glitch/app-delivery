import type { Selection } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useCity } from "./city";
import { useSession } from "./session";
import { supabase } from "./supabase";

export type CartItem = {
  key: string;
  productId: string;
  name: string;
  photoUrl: string | null;
  quantity: number;
  selection: Selection;
  /** "Coca-Cola lata · Bacon extra" */
  optionsText: string;
  unitCents: number;
  notes: string;
  /** Venda por peso: gramas de cada unidade deste item. */
  grams?: number;
};

export type Cart = { storeId: string; storeName: string; cityId: string; items: CartItem[] } | null;

type CartState = {
  cart: Cart;
  count: number;
  subtotalCents: number;
  /** Adiciona; se a sacola for de outra loja, devolve "other_store" sem mexer. */
  add: (store: { id: string; name: string; cityId: string }, item: Omit<CartItem, "key">, replace?: boolean) => "ok" | "other_store";
  setQuantity: (key: string, quantity: number) => void;
  remove: (key: string) => void;
  clear: () => void;
};

const STORAGE_KEY = "sacola:v1";
const CartContext = createContext<CartState | null>(null);
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function CartProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const { city } = useCity();
  const [rawCart, setCart] = useState<Cart>(null);
  // Sacola de outra cidade não vale (o cliente viajou)
  const cart = rawCart && city && rawCart.cityId !== city.id ? null : rawCart;
  const [loaded, setLoaded] = useState(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSyncedStore = useRef<string | null>(null);

  // Abre a sacola guardada no aparelho
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => raw && setCart(JSON.parse(raw) as Cart))
      .finally(() => setLoaded(true));
  }, []);

  // Guarda no aparelho e, com calma, no banco (para o lembrete de carrinho abandonado)
  useEffect(() => {
    if (!loaded) return;
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    if (!session) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(async () => {
      const uid = session.user.id;
      if (lastSyncedStore.current && lastSyncedStore.current !== cart?.storeId) {
        await supabase.from("carts").delete().eq("profile_id", uid).eq("store_id", lastSyncedStore.current);
      }
      if (cart && cart.items.length) {
        await supabase.from("carts").upsert(
          { profile_id: uid, store_id: cart.storeId, city_id: cart.cityId, items: cart.items, updated_at: new Date().toISOString() },
          { onConflict: "profile_id,store_id" },
        );
        lastSyncedStore.current = cart.storeId;
      } else {
        lastSyncedStore.current = null;
      }
    }, 2000);
  }, [cart, loaded, session]);

  const add = useCallback<CartState["add"]>((store, item, replace = false) => {
    if (cart && cart.storeId !== store.id && cart.items.length && !replace) return "other_store";
    setCart((cur) => {
      const valid = cur && cur.cityId === store.cityId ? cur : null;
      const base = valid && valid.storeId === store.id ? valid : { storeId: store.id, storeName: store.name, cityId: store.cityId, items: [] };
      // O mesmo produto, com as mesmas escolhas e a mesma observação, soma na linha que já existe (2× em vez de duas linhas)
      const same = base.items.find((i) => i.productId === item.productId && i.unitCents === item.unitCents && i.notes === item.notes
        && i.grams === item.grams && JSON.stringify(i.selection) === JSON.stringify(item.selection));
      if (same) return { ...base, items: base.items.map((i) => (i === same ? { ...i, quantity: i.quantity + item.quantity } : i)) };
      return { ...base, items: [...base.items, { ...item, key: newKey() }] };
    });
    return "ok";
  }, [cart]);

  const setQuantity = useCallback((key: string, quantity: number) => {
    setCart((cur) => {
      if (!cur) return cur;
      const items = quantity <= 0 ? cur.items.filter((i) => i.key !== key) : cur.items.map((i) => (i.key === key ? { ...i, quantity } : i));
      return items.length ? { ...cur, items } : null;
    });
  }, []);

  const remove = useCallback((key: string) => setQuantity(key, 0), [setQuantity]);
  const clear = useCallback(() => setCart(null), []);

  const count = cart?.items.reduce((a, i) => a + i.quantity, 0) ?? 0;
  const subtotalCents = cart?.items.reduce((a, i) => a + i.unitCents * i.quantity, 0) ?? 0;

  return <CartContext.Provider value={{ cart, count, subtotalCents, add, setQuantity, remove, clear }}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart fora do CartProvider");
  return ctx;
}

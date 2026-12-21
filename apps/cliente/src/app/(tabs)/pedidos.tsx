import { ORDER_STATUS_LABEL, formatBRL, isActive, scheduleText, type OrderStatus } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { T } from "../../components/ui";
import { useCart, type CartItem } from "../../lib/cart";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Reorder = {
  store: { id: string; name: string; city_id: string; open: boolean };
  items: { product_id: string; name: string; photo_url: string | null; quantity: number; selection: Record<string, string[]>; options_text: string; unit_cents: number; notes: string | null }[];
  missing: string[];
};
type Row = { id: string; number: number; status: OrderStatus; total_cents: number; created_at: string; scheduled_for: string | null; stores: { name: string } | null };
const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/** Meus pedidos: em andamento primeiro. Tocar abre o acompanhamento ao vivo. */
export default function Pedidos() {
  const { session } = useSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);
  const { cart, add } = useCart();

  /** Monta a sacola com o cardápio de hoje e leva o cliente para conferir antes de pagar. */
  const again = async (row: Row) => {
    setBusy(row.id);
    setNotice(null);
    const { data, error } = await supabase.rpc("reorder_items", { order_id: row.id });
    setBusy(null);
    if (error) return setNotice({ id: row.id, text: error.message });
    const r = data as unknown as Reorder;
    if (r.items.length === 0) return setNotice({ id: row.id, text: "Os itens deste pedido não estão mais disponíveis no cardápio." });
    if (cart && cart.items.length && cart.storeId !== r.store.id) {
      return setNotice({ id: row.id, text: `Sua sacola tem itens de ${cart.storeName}. Esvazie a sacola para pedir de novo aqui.` });
    }
    r.items.forEach((i) => {
      const item: Omit<CartItem, "key"> = { productId: i.product_id, name: i.name, photoUrl: i.photo_url, quantity: i.quantity,
        selection: i.selection, optionsText: i.options_text, unitCents: i.unit_cents, notes: i.notes ?? "" };
      add({ id: r.store.id, name: r.store.name, cityId: r.store.city_id }, item);
    });
    if (r.missing.length) setNotice({ id: row.id, text: `Ficou de fora porque mudou no cardápio: ${r.missing.join(", ")}.` });
    router.push("/sacola");
  };

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let active = true;
      supabase.from("orders").select("id, number, status, total_cents, created_at, scheduled_for, stores(name)")
        .eq("customer_id", session.user.id).order("created_at", { ascending: false }).limit(30)
        .then(({ data }) => {
          if (!active) return;
          const list = (data as Row[] | null) ?? [];
          setRows([...list.filter((r) => isActive(r.status)), ...list.filter((r) => !isActive(r.status))]);
        });
      return () => {
        active = false;
      };
    }, [session]),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top"]}>
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListHeaderComponent={<T v="h1">Pedidos</T>}
        ListEmptyComponent={<T v="muted">{rows ? "Você ainda não fez pedidos." : "Carregando…"}</T>}
        renderItem={({ item }) => (
          <Pressable style={s.card} onPress={() => router.push({ pathname: "/pedido/[id]", params: { id: item.id } })}
            accessibilityRole="button" accessibilityLabel={`Pedido ${item.number}, ${item.stores?.name}`}>
            <View style={s.top}>
            <View style={{ flex: 1 }}>
              <T v="title">{item.stores?.name}</T>
              <T v="small">#{item.number} · {dateFmt.format(new Date(item.created_at))}</T>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <T v="price">{formatBRL(item.total_cents)}</T>
              <T v={isActive(item.status) ? "accent" : "small"} style={{ fontSize: 12 }}>{item.status === "agendado" && item.scheduled_for ? `Agendado para ${scheduleText(item.scheduled_for)}` : ORDER_STATUS_LABEL[item.status]}</T>
            </View>
            </View>
            {!isActive(item.status) ? (
              <View style={s.again}>
                <Pressable onPress={() => void again(item)} disabled={busy === item.id} style={s.againBtn}
                  accessibilityRole="button" accessibilityLabel={`Pedir de novo o pedido ${item.number}`}>
                  <T v="accent" style={{ fontSize: 13 }}>{busy === item.id ? "Montando a sacola…" : "Pedir de novo"}</T>
                </Pressable>
                {notice?.id === item.id ? <T v="small" style={{ flex: 1 }}>{notice.text}</T> : null}
              </View>
            ) : null}
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({ card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 10 },
  top: { flexDirection: "row", gap: 8 },
  again: { flexDirection: "row", alignItems: "center", gap: 10 },
  againBtn: { borderWidth: 1, borderColor: theme.accent, borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: "center" },
});

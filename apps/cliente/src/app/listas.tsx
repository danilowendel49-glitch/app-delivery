// Listas da casa: as compras de sempre do cliente nesta cidade. Um toque monta a sacola com o preço de hoje.
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RemindPicker, remindText } from "../components/home-list";
import { Button, Icon, Loading, LoginPrompt, ScreenHeader, T } from "../components/ui";
import { useCart } from "../lib/cart";
import { useCity } from "../lib/city";
import { reorderToCart } from "../lib/reorder";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";

type HomeList = {
  id: string; name: string; order_id: string; store_id: string; store_name: string; store_ok: boolean;
  remind_every_days: number | null; next_remind_at: string | null; items: { name: string; quantity: number }[];
};
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

export default function Listas() {
  const { session } = useSession();
  const { city } = useCity();
  const { cart, add } = useCart();
  const [lists, setLists] = useState<HomeList[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);
  const cityId = city?.id;

  const load = useCallback(() => {
    if (!session || !cityId) return;
    void supabase.rpc("my_home_lists", { city: cityId }).then(({ data }) => setLists((data as unknown as HomeList[] | null) ?? []));
  }, [session, cityId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const order = async (l: HomeList) => {
    setBusy(l.id);
    setNotice(null);
    const r = await reorderToCart(l.order_id, cart, add);
    setBusy(null);
    if (!r.ok) return setNotice({ id: l.id, text: r.notice });
    void supabase.rpc("home_list_used", { list: l.id });
    router.push({ pathname: "/sacola", params: r.notice ? { aviso: r.notice } : {} });
  };
  const remind = async (l: HomeList, days: number) => {
    setBusy(l.id);
    const { error } = await supabase.rpc("set_home_list_reminder", { list: l.id, remind_days: days });
    setBusy(null);
    if (error) return setNotice({ id: l.id, text: error.message });
    setEditing(null);
    load();
  };
  const remove = async (l: HomeList) => {
    setBusy(l.id);
    await supabase.rpc("delete_home_list", { list: l.id });
    setBusy(null);
    load();
  };

  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <ScreenHeader title="Listas da casa" subtitle={city ? `Suas compras de sempre em ${city.name}` : undefined} fallback="/perfil" />
      {!session ? (
        <View style={{ padding: 16 }}>
          <LoginPrompt icon="bookmark-outline" title="Suas compras de sempre" text="Entre com seu celular para guardar o que você sempre pede e repor com um toque." next="/listas" />
        </View>
      ) : lists === null ? <Loading /> : (
        <ScrollView contentContainerStyle={s.content}>
          {lists.length === 0 ? (
            <View style={s.empty}>
              <View style={s.emptyIcon}><Icon name="bookmark-outline" size={28} color={theme.accent} /></View>
              <T v="h2" style={{ textAlign: "center" }}>Nenhuma lista ainda</T>
              <T v="muted" style={{ textAlign: "center" }}>Abra um pedido já entregue e toque em “Guardar como lista da casa”. Serve para água, gás, a compra do mês ou o lanche de toda sexta.</T>
              <Button label="Ver meus pedidos" onPress={() => router.push("/pedidos")} style={{ alignSelf: "stretch" }} />
            </View>
          ) : lists.map((l) => (
            <View key={l.id} style={s.card}>
              <View style={s.row}>
                <View style={s.badge}><Icon name="bookmark" size={18} color={theme.accent} /></View>
                <View style={{ flex: 1 }}>
                  <T v="title" style={{ fontSize: font.base }} lines={1}>{l.name}</T>
                  <T v="small" lines={1}>{l.store_name}</T>
                </View>
                <Pressable onPress={() => void remove(l)} disabled={busy === l.id} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Apagar a lista ${l.name}`}>
                  <Icon name="trash-outline" size={20} color={theme.muted} />
                </Pressable>
              </View>
              <T v="body" lines={2}>{l.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</T>
              <Pressable style={s.remind} onPress={() => setEditing(editing === l.id ? null : l.id)} accessibilityRole="button">
                <Icon name={l.remind_every_days ? "notifications" : "notifications-off-outline"} size={16} color={l.remind_every_days ? theme.accent : theme.muted} />
                <T v="small" style={{ flex: 1 }}>
                  {l.remind_every_days && l.next_remind_at ? `${remindText(l.remind_every_days)} · próximo lembrete em ${day(l.next_remind_at)}` : "Sem lembrete. Toque para ligar."}
                </T>
                <Icon name={editing === l.id ? "chevron-up" : "chevron-down"} size={16} color={theme.muted} />
              </Pressable>
              {editing === l.id ? <RemindPicker value={l.remind_every_days ?? 0} onChange={(d) => void remind(l, d)} disabled={busy === l.id} /> : null}
              {notice?.id === l.id ? <T v="accent">{notice.text}</T> : null}
              {l.store_ok
                ? <Button label={busy === l.id ? "Montando…" : "Pedir agora"} onPress={() => void order(l)} disabled={busy === l.id} />
                : <T v="small">Esta loja não está atendendo pelo app agora.</T>}
            </View>
          ))}
          {lists.length > 0 ? <T v="small" style={{ textAlign: "center" }}>Na hora de pedir vale o cardápio e o preço do dia.</T> : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  badge: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  remind: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.soft, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 44 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 40, paddingHorizontal: 12 },
  emptyIcon: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
});

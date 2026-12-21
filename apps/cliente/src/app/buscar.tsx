import { formatBRL } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, T } from "../components/ui";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Hit = { kind: "loja" | "produto"; id: string; title: string; subtitle: string; storeId: string };

/** Busca lojas e produtos da cidade atual. */
export default function Buscar() {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      const like = `%${term.replace(/[%_]/g, "")}%`;
      const [st, pr] = await Promise.all([
        supabase.from("stores").select("id, name, address").eq("status", "ativa").ilike("name", like).limit(10),
        supabase.from("products").select("id, name, price_cents, store_id, stores!inner(name, status)")
          .eq("stores.status", "ativa").ilike("name", like).limit(30),
      ]);
      if (!active) return;
      setHits([
        ...(st.data ?? []).map((x) => ({ kind: "loja" as const, id: x.id, title: x.name, subtitle: x.address ?? "Loja", storeId: x.id })),
        ...(pr.data ?? []).map((x) => ({ kind: "produto" as const, id: x.id, title: x.name, subtitle: `${x.stores.name} · ${formatBRL(x.price_cents)}`, storeId: x.store_id })),
      ]);
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q]);

  const visible = q.trim().length >= 2 ? hits : null;

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <View style={s.top}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} style={s.back}>
        <Icon name="arrow-back" />
      </Pressable>
      <View style={s.searchBox}>
        <Icon name="search-outline" color={theme.muted} />
        <TextInput style={s.input} value={q} onChangeText={setQ} placeholder="Buscar lojas e produtos" placeholderTextColor={theme.muted} autoFocus returnKeyType="search" />
      </View>
      </View>
      <FlatList
        data={visible ?? []}
        keyExtractor={(h) => `${h.kind}-${h.id}`}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        ListEmptyComponent={<T v="muted">{visible ? "Nada encontrado na sua cidade." : "Digite pelo menos 2 letras."}</T>}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(item.kind === "loja" ? { pathname: "/loja/[id]", params: { id: item.id } } : { pathname: "/produto/[id]", params: { id: item.id } })} style={s.row} accessibilityRole="link">
              <Icon name={item.kind === "loja" ? "storefront-outline" : "fast-food-outline"} color={theme.accent} />
              <View style={{ flex: 1 }}>
                <T v="title" lines={1}>{item.title}</T>
                <T v="small" lines={1}>{item.subtitle}</T>
              </View>
            </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  top: { flexDirection: "row", alignItems: "center", gap: 8, margin: 16, marginBottom: 0 },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  searchBox: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface, borderRadius: 14, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border },
  input: { flex: 1, height: 48, fontFamily: "PlusJakartaSans_400Regular", fontSize: 16, color: theme.text },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: 14, padding: 14 },
});

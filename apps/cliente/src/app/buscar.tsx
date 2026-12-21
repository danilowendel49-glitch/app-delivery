import { formatBRL } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Image } from "expo-image";
import { FlatList, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, T } from "../components/ui";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Hit = { kind: "loja" | "produto"; id: string; title: string; subtitle: string; storeId: string; photo: string | null };

const SUGGESTIONS = ["Pizza", "Lanche", "Açaí", "Combo", "Batata", "Suco"];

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
        supabase.from("stores").select("id, name, address, logo_url").eq("status", "ativa").ilike("name", like).limit(10),
        supabase.from("products").select("id, name, price_cents, photo_url, store_id, stores!inner(name, status)")
          .eq("stores.status", "ativa").ilike("name", like).limit(30),
      ]);
      if (!active) return;
      setHits([
        ...(st.data ?? []).map((x) => ({ kind: "loja" as const, id: x.id, title: x.name, subtitle: x.address ?? "Loja", storeId: x.id, photo: x.logo_url })),
        ...(pr.data ?? []).map((x) => ({ kind: "produto" as const, id: x.id, title: x.name, subtitle: `${x.stores.name} · ${formatBRL(x.price_cents)}`, storeId: x.store_id, photo: x.photo_url })),
      ]);
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q]);

  const visible = q.trim().length >= 2 ? hits : null;
  const [focused, setFocused] = useState(true);

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <View style={s.top}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} style={s.back}>
        <Icon name="arrow-back" />
      </Pressable>
      <View style={[s.searchBox, focused && s.searchOn]}>
        <Icon name="search-outline" color={focused ? theme.accent : theme.muted} />
        <TextInput style={s.input} value={q} onChangeText={setQ} placeholder="Buscar lojas e produtos" placeholderTextColor={theme.muted} autoFocus returnKeyType="search"
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} accessibilityLabel="Buscar lojas e produtos" />
        {q ? <Pressable onPress={() => setQ("")} hitSlop={10} accessibilityLabel="Limpar busca"><Icon name="close-circle" color={theme.muted} size={20} /></Pressable> : null}
      </View>
      </View>
      <FlatList
        data={visible ?? []}
        keyExtractor={(h) => `${h.kind}-${h.id}`}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        ListEmptyComponent={visible ? (
          <View style={s.empty}>
            <Icon name="sad-outline" size={40} color={theme.muted} />
            <T v="title">{`Nada com “${q.trim()}” na sua cidade`}</T>
            <T v="muted">Tente outra palavra, como pizza ou lanche.</T>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <T v="title">Buscas populares</T>
            <View style={s.chips}>
              {SUGGESTIONS.map((w) => (
                <Pressable key={w} onPress={() => setQ(w)} style={s.chip} accessibilityRole="button">
                  <Icon name="trending-up" size={16} color={theme.accent} />
                  <T v="title" style={{ fontSize: 14 }}>{w}</T>
                </Pressable>
              ))}
            </View>
          </View>
        )}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(item.kind === "loja" ? { pathname: "/loja/[id]", params: { id: item.id } } : { pathname: "/produto/[id]", params: { id: item.id } })} style={s.row} accessibilityRole="link">
              {item.photo ? <Image source={item.photo} style={[s.thumb, item.kind === "loja" && s.thumbLogo]} contentFit="cover" />
                : <View style={[s.thumb, s.thumbEmpty]}><Icon name={item.kind === "loja" ? "storefront-outline" : "fast-food-outline"} color={theme.accent} /></View>}
              <View style={{ flex: 1 }}>
                <T v="title" lines={1}>{item.title}</T>
                <T v="small" lines={1}>{item.subtitle}</T>
              </View>
              <Icon name="chevron-forward" size={18} color={theme.muted} />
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
  searchOn: { borderColor: theme.accent, borderWidth: 2 },
  // No navegador o campo ganhava uma segunda borda quadrada por dentro ao clicar
  input: { flex: 1, height: 46, fontFamily: "PlusJakartaSans_400Regular", fontSize: 16, color: theme.text, ...(Platform.OS === "web" ? { outlineStyle: "none" } as object : null) },
  thumb: { width: 52, height: 52, borderRadius: 12 },
  thumbLogo: { borderWidth: 1, borderColor: theme.border },
  thumbEmpty: { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", gap: 6, paddingVertical: 40 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.surface, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: theme.border },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: 16, padding: 10 },
});

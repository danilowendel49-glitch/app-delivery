import { didYouMean, formatBRL, hasPhrase, parsePhrase } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Image } from "../components/photo";
import { FlatList, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, T } from "../components/ui";
import { useCity } from "../lib/city";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

type Hit = { kind: "loja" | "produto"; id: string; title: string; subtitle: string; storeId: string; photo: string | null };

const SUGGESTIONS = ["Pizza", "Lanche", "Açaí", "Combo", "Batata", "Suco"];
// Palavras que o app reconhece quando a pessoa erra uma letra ("piza", "asai")
const KNOWN = [...SUGGESTIONS, "Hambúrguer", "Sanduíche", "Cerveja", "Refrigerante", "Sorvete", "Marmita", "Pastel", "Esfiha", "Porção", "Sushi", "Farmácia", "Mercado", "Água", "Doce", "Bolo", "Café"];
// Exemplos de frase: o cliente pode escrever do jeito que fala
const PHRASES = ["Algo doce até 20 reais", "Lanche barato", "Bebida gelada", "Para dividir com a família"];

/** Busca lojas e produtos da cidade atual. Aceita palavra ("pizza") ou frase ("algo doce até 20 reais"). */
export default function Buscar() {
  const { city } = useCity();
  const cityId = city?.id ?? null;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [understood, setUnderstood] = useState<string[]>([]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      const like = `%${term.replace(/[%_]/g, "")}%`;
      const phrase = parsePhrase(term);
      let stores = supabase.from("stores").select("id, name, address, logo_url").eq("status", "ativa").ilike("name", like).limit(10);
      if (cityId) stores = stores.eq("city_id", cityId);
      const [st, pr] = await Promise.all([
        stores,
        cityId && hasPhrase(phrase)
          ? supabase.rpc("search_products", { p_city: cityId, p_all: phrase.all, p_any: phrase.any, p_max_cents: phrase.maxCents ?? undefined, p_cheap_first: phrase.cheapFirst })
          : Promise.resolve({ data: [] }),
      ]);
      if (!active) return;
      setUnderstood(phrase.understood);
      setHits([
        ...(st.data ?? []).map((x) => ({ kind: "loja" as const, id: x.id, title: x.name, subtitle: x.address ?? "Loja", storeId: x.id, photo: x.logo_url })),
        ...(pr.data ?? []).map((x) => ({ kind: "produto" as const, id: x.id, title: x.name, subtitle: x.price_cents > 0 ? `${x.store_name} · ${formatBRL(x.price_cents)}` : `${x.store_name} · monte do seu jeito`, storeId: x.store_id, photo: x.photo_url })),
      ]);
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, cityId]);

  const visible = q.trim().length >= 2 ? hits : null;
  const meant = visible?.length === 0 ? didYouMean(q, KNOWN) : null;
  const [focused, setFocused] = useState(true);

  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <View style={s.top}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} style={s.back}>
        <Icon name="arrow-back" />
      </Pressable>
      <View style={[s.searchBox, focused && s.searchOn]}>
        <Icon name="search-outline" color={focused ? theme.accent : theme.muted} />
        <TextInput style={s.input} value={q} onChangeText={setQ} placeholder="Busque pizza, lanche, açaí…" placeholderTextColor={theme.muted} autoFocus returnKeyType="search"
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} accessibilityLabel="Buscar lojas e produtos" />
        {q ? <Pressable onPress={() => setQ("")} hitSlop={10} accessibilityLabel="Limpar busca"><Icon name="close-circle" color={theme.muted} size={20} /></Pressable> : null}
      </View>
      </View>
      <FlatList
        data={visible ?? []}
        keyExtractor={(h) => `${h.kind}-${h.id}`}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        ListHeaderComponent={visible && understood.length ? (
          <View style={s.understood} accessibilityLabel={`Entendi: ${understood.join(", ")}`}>
            <Icon name="sparkles" size={14} color={theme.accent} />
            <T v="small" style={{ flex: 1 }}>Entendi: {understood.join(" · ")}</T>
          </View>
        ) : undefined}
        ListEmptyComponent={visible ? (
          <View style={s.empty}>
            <Icon name="sad-outline" size={40} color={theme.muted} />
            <T v="title" style={{ textAlign: "center" }}>{`Nada com “${q.trim()}” na sua cidade`}</T>
            {meant ? (
              <Pressable onPress={() => setQ(meant)} style={s.meant} accessibilityRole="button">
                <Icon name="search" size={16} color={theme.accent} />
                <T v="title">Você quis dizer {meant}?</T>
              </Pressable>
            ) : null}
            <T v="muted" style={{ textAlign: "center" }}>{parsePhrase(q).maxCents !== null ? "Tente outra palavra, como pizza ou lanche, ou aumente o valor." : "Tente outra palavra, como pizza ou lanche."}</T>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <T v="title">Buscas populares</T>
            <View style={s.chips}>
              {SUGGESTIONS.map((w) => (
                <Pressable key={w} onPress={() => setQ(w)} style={s.chip} accessibilityRole="button">
                  <Icon name="trending-up" size={16} color={theme.accent} />
                  <T v="title" style={{ fontSize: font.md }}>{w}</T>
                </Pressable>
              ))}
            </View>
            <T v="title">Ou escreva do seu jeito</T>
            <View style={{ gap: 8 }}>
              {PHRASES.map((w) => (
                <Pressable key={w} onPress={() => setQ(w)} style={s.phrase} accessibilityRole="button">
                  <Icon name="sparkles" size={16} color={theme.accent} />
                  <T v="body" style={{ flex: 1 }}>{w}</T>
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
  searchBox: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface, borderRadius: radius.md, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border },
  searchOn: { borderColor: theme.accent, borderWidth: 2 },
  // No navegador o campo ganhava uma segunda borda quadrada por dentro ao clicar
  input: { flex: 1, height: 46, fontFamily: fonts.regular, fontSize: font.base, color: theme.text, ...(Platform.OS === "web" ? { outlineStyle: "none" } as object : null) },
  thumb: { width: 52, height: 52, borderRadius: radius.md },
  thumbLogo: { borderWidth: 1, borderColor: theme.border },
  thumbEmpty: { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", gap: 6, paddingVertical: 40 },
  meant: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: theme.tintStrong, marginVertical: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.surface, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: theme.border },
  phrase: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: theme.border },
  understood: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.tintStrong, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 10 },
});

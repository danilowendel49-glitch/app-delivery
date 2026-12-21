// Cardápio no celular: pausar e voltar um produto com um toque ("esgotado hoje" volta sozinho amanhã).
// O cadastro completo (fotos, preços, opções, combos) continua no painel da loja, no computador.
import { endOfTodayISO, formatBRL, isProductSoldOut } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Chip, ErrorText, Header, Icon, Loading, T } from "../../components/ui";
import { useStore } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Category = { id: string; name: string; position: number; active: boolean };
type Product = { id: string; name: string; price_cents: number; active: boolean; category_id: string | null; sold_out_until: string | null; stock: number | null; position: number; photo_url: string | null };

export default function StoreMenu() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const [onlyOff, setOnlyOff] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId) return;
    const [c, p] = await Promise.all([
      supabase.from("menu_categories").select("id, name, position, active").eq("store_id", storeId).order("position"),
      supabase.from("products").select("id, name, price_cents, active, category_id, sold_out_until, stock, position, photo_url").eq("store_id", storeId).order("position"),
    ]);
    if (c.error || p.error) { setError("Não foi possível carregar o cardápio. Confira a internet."); setCategories((x) => x ?? []); return; }
    setError(null);
    setCategories(c.data as Category[]);
    setProducts(p.data as Product[]);
  }, [storeId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!store || categories === null) return <Loading />;
  if (!store.screens.includes("cardapio")) {
    return (
      <SafeAreaView style={s.screen} edges={["top"]}>
        <View style={s.content}><Header title="Cardápio" /><Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar o Cardápio para você em Equipe.</T></Card></View>
      </SafeAreaView>
    );
  }

  const toggle = async (p: Product) => {
    setBusyId(p.id);
    setError(null);
    const soldOut = isProductSoldOut(p);
    // Voltar: tira a pausa e, se o estoque estava zerado, deixa sem controle de estoque (igual ao painel)
    const patch = soldOut ? { sold_out_until: null, ...(p.stock === 0 ? { stock: null } : {}) } : { sold_out_until: endOfTodayISO() };
    const { error: e } = await supabase.from("products").update(patch).eq("id", p.id);
    setBusyId(null);
    if (e) { setError("Não foi possível mudar. Confira a internet."); return; }
    setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
  };

  const q = query.trim().toLowerCase();
  const visible = products.filter((p) => p.active && (!q || p.name.toLowerCase().includes(q)) && (!onlyOff || isProductSoldOut(p)));
  const offCount = products.filter((p) => p.active && isProductSoldOut(p)).length;
  const groups = [
    ...categories.map((c) => ({ key: c.id, name: c.name, hidden: !c.active, items: visible.filter((p) => p.category_id === c.id) })),
    { key: "none", name: "Sem categoria", hidden: false, items: visible.filter((p) => p.category_id == null || !categories.some((c) => c.id === p.category_id)) },
  ].filter((g) => g.items.length > 0);

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Header title="Cardápio" subtitle="Toque para pausar o que acabou. Volta sozinho amanhã." />
        <TextInput style={s.search} placeholder="Buscar produto" placeholderTextColor={theme.muted} value={query} onChangeText={setQuery}
          accessibilityLabel="Buscar produto" />
        <View style={s.row}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: !onlyOff }} onPress={() => setOnlyOff(false)}>
            <Chip label={`Todos · ${products.filter((p) => p.active).length}`} tone={!onlyOff ? "accent" : "neutral"} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: onlyOff }} onPress={() => setOnlyOff(true)}>
            <Chip label={`Pausados · ${offCount}`} tone={onlyOff ? "accent" : "neutral"} />
          </Pressable>
        </View>
        <ErrorText>{error}</ErrorText>
        {groups.length === 0 ? (
          <Card><T v="title">{onlyOff ? "Nenhum produto pausado" : q ? "Nada encontrado" : "Cardápio vazio"}</T>
            <T v="muted">{onlyOff ? "Tudo está disponível para os clientes." : q ? "Confira o nome digitado." : "Cadastre os produtos no painel da loja, no computador."}</T></Card>
        ) : null}
        {groups.map((g) => (
          <View key={g.key} style={{ gap: 8 }}>
            <T v="h2">{g.name}{g.hidden ? " (escondida)" : ""}</T>
            {g.items.map((p) => {
              const off = isProductSoldOut(p);
              return (
                <Pressable key={p.id} accessibilityRole="switch" accessibilityState={{ checked: !off, busy: busyId === p.id }}
                  accessibilityLabel={`${p.name}: ${off ? "pausado" : "disponível"}`} disabled={busyId === p.id} onPress={() => toggle(p)}
                  style={({ pressed }) => [s.item, off && s.itemOff, pressed && { opacity: 0.85 }]}>
                  {p.photo_url
                    ? <Image source={{ uri: p.photo_url }} style={[s.thumb, off && { opacity: 0.4 }]} accessibilityIgnoresInvertColors />
                    : <View style={[s.thumb, s.noPhoto]}><Icon name="image-outline" size={20} color={theme.muted} /></View>}
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="title" lines={2}>{p.name}</T>
                    <T v="small">{formatBRL(p.price_cents)}{p.stock != null && p.stock > 0 ? ` · estoque ${p.stock}` : ""}{p.stock === 0 ? " · estoque zerado" : ""}</T>
                  </View>
                  <Chip label={off ? "Pausado" : "Disponível"} tone={off ? "danger" : "green"} icon={off ? "pause-circle-outline" : "checkmark-circle-outline"} />
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  search: { backgroundColor: theme.surface, color: theme.text, borderRadius: 14, paddingHorizontal: 14, minHeight: 48, fontFamily: "PlusJakartaSans_400Regular", fontSize: 15, borderWidth: 1, borderColor: theme.border },
  item: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: 16, padding: 14, minHeight: 64 },
  thumb: { width: 52, height: 52, borderRadius: 12, backgroundColor: theme.surface2 },
  noPhoto: { alignItems: "center", justifyContent: "center" },
  itemOff: { opacity: 0.75, borderWidth: 1, borderColor: theme.dangerBg },
});

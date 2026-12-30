// Cardápio no celular: cadastrar e editar produto (toque no produto), pausar o que acabou (botão da direita,
// "esgotado hoje" volta sozinho amanhã), arrumar categorias e ver a loja como o cliente vê.
// Cadastro com IA pela foto em /loja-cardapio-ia. Só o avançado (assistente de pizzas, combos, código de barras, planilha) fica no painel do computador.
import { endOfTodayISO, formatBRL, isProductSoldOut } from "@app/shared";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Image } from "../../components/photo";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Header, Icon, Loading, T } from "../../components/ui";
import { useStore } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Category = { id: string; name: string; position: number; active: boolean };
type Product = { id: string; name: string; price_cents: number; active: boolean; category_id: string | null; sold_out_until: string | null; stock: number | null; position: number; photo_url: string | null };

export default function StoreMenu() {
  const { store } = useStore();
  const { salvo } = useLocalSearchParams<{ salvo?: string }>();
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
  const matches = products.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (!onlyOff || isProductSoldOut(p)));
  const visible = matches.filter((p) => p.active);
  const stored = onlyOff ? [] : matches.filter((p) => !p.active);
  const offCount = products.filter((p) => p.active && isProductSoldOut(p)).length;
  const groups = [
    ...categories.map((c) => ({ key: c.id, name: c.name, hidden: !c.active, items: visible.filter((p) => p.category_id === c.id) })),
    { key: "none", name: "Sem categoria", hidden: false, items: visible.filter((p) => p.category_id == null || !categories.some((c) => c.id === p.category_id)) },
    { key: "stored", name: "Guardados (o cliente não vê)", hidden: false, items: stored },
  ].filter((g) => g.items.length > 0);

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Header title="Cardápio" subtitle="Toque no produto para mudar. O botão da direita pausa o que acabou." />
        {salvo ? <Card style={{ backgroundColor: theme.greenBg }}><T v="body" style={{ color: theme.greenSoft }}>“{salvo}” salvo. Já aparece para os clientes.</T></Card> : null}
        <Button label="+ Adicionar produto" onPress={() => router.push("/loja-produto")} />
        <Pressable accessibilityRole="button" onPress={() => router.push("/loja-cardapio-ia")} style={s.ai}>
          <Icon name="sparkles-outline" size={20} color={theme.accentSoft} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="title">Cadastrar com IA pela foto</T>
            <T v="small">Tire foto do cardápio e confira antes de salvar.</T>
          </View>
          <Icon name="chevron-forward" color={theme.muted} />
        </Pressable>
        <View style={s.row}>
          <Pressable accessibilityRole="button" onPress={() => router.push("/loja-vitrine")} style={s.action}>
            <Icon name="eye-outline" size={18} color={theme.accentSoft} /><T v="title" style={{ fontSize: font.md }}>Como o cliente vê</T>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push("/loja-categorias")} style={s.action}>
            <Icon name="list-outline" size={18} color={theme.accentSoft} /><T v="title" style={{ fontSize: font.md }}>Categorias</T>
          </Pressable>
        </View>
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
            <T v="muted">{onlyOff ? "Tudo está disponível para os clientes." : q ? "Confira o nome digitado." : "Toque em “Adicionar produto”: é só tirar a foto, escrever o nome e o preço."}</T></Card>
        ) : null}
        {groups.map((g) => (
          <View key={g.key} style={{ gap: 8 }}>
            <T v="h2">{g.name}{g.hidden ? " (escondida)" : ""}</T>
            {g.items.map((p) => {
              const off = isProductSoldOut(p);
              return (
                <View key={p.id} style={[s.item, off && s.itemOff]}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Mudar ${p.name}`} onPress={() => router.push({ pathname: "/loja-produto", params: { id: p.id } })}
                    style={({ pressed }) => [s.itemMain, pressed && { opacity: 0.8 }]}>
                    {p.photo_url
                      ? <Image source={{ uri: p.photo_url }} style={[s.thumb, off && { opacity: 0.4 }]} accessibilityIgnoresInvertColors />
                      : <View style={[s.thumb, s.noPhoto]}><Icon name="camera-outline" size={20} color={theme.muted} /></View>}
                    <View style={{ flex: 1, gap: 2 }}>
                      <T v="title" lines={2}>{p.name}</T>
                      <T v="small">{formatBRL(p.price_cents)}{p.stock != null && p.stock > 0 ? ` · estoque ${p.stock}` : ""}{p.stock === 0 ? " · estoque zerado" : ""}{!p.photo_url ? " · sem foto" : ""}</T>
                    </View>
                  </Pressable>
                  <Pressable accessibilityRole="switch" accessibilityState={{ checked: !off, busy: busyId === p.id }} hitSlop={6}
                    accessibilityLabel={`${p.name}: ${off ? "pausado. Toque para voltar" : "disponível. Toque para pausar"}`} disabled={busyId === p.id} onPress={() => toggle(p)}>
                    <Chip label={off ? "Pausado" : "Disponível"} tone={off ? "danger" : "green"} icon={off ? "pause-circle-outline" : "checkmark-circle-outline"} />
                  </Pressable>
                </View>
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
  search: { backgroundColor: theme.surface, color: theme.text, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 48, fontFamily: fonts.regular, fontSize: font.base, borderWidth: 1, borderColor: theme.border },
  item: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface, borderRadius: radius.lg, paddingVertical: 10, paddingLeft: 10, paddingRight: 12, minHeight: 72 },
  itemMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 },
  ai: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: radius.md, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: theme.border },
  action: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: theme.surface, borderRadius: radius.md, minHeight: 48, paddingHorizontal: 10 },
  thumb: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: theme.surface2 },
  noPhoto: { alignItems: "center", justifyContent: "center" },
  itemOff: { opacity: 0.75, borderWidth: 1, borderColor: theme.dangerBg },
});

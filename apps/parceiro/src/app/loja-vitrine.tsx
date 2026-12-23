// "Ver como o cliente vê": a loja inteira no visual do app do cliente (capa, logo, categorias e produtos),
// para a loja conferir o que cadastrou. Tocar num produto abre a página dele, como o cliente abre.
// O que está escondido ou guardado não aparece aqui, porque o cliente também não vê.
import { isProductSoldOut, type MenuOptionGroup, type OptionPricing } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PreviewProductPage, PreviewProductRow, PreviewStoreHead, client, type PreviewProduct } from "../components/customer-preview";
import { Icon, Loading, T } from "../components/ui";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type DbGroup = { id: string; name: string; min_choices: number; max_choices: number; required: boolean; pricing: OptionPricing; position: number; options: { id: string; name: string; price_cents: number; active: boolean; position: number }[] };
type Row = { id: string; name: string; description: string | null; price_cents: number; original_price_cents: number | null; photo_url: string | null; unit: string; category_id: string | null; sold_out_until: string | null; stock: number | null; option_groups: DbGroup[] };
type Head = { name: string; logo_url: string | null; cover_url: string | null; min_order_cents: number; prep_minutes: number; is_open: boolean };

const toGroups = (gs: DbGroup[]): MenuOptionGroup[] => [...gs].sort((a, b) => a.position - b.position).map((g) => ({
  id: g.id, name: g.name, min: g.min_choices, max: g.max_choices, required: g.required, pricing: g.pricing,
  options: [...g.options].sort((a, b) => a.position - b.position).map((o) => ({ id: o.id, name: o.name, priceCents: o.price_cents, active: o.active })),
}));

export default function StoreShowcase() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [head, setHead] = useState<Head | null>(null);
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState<Row | null>(null);

  const load = useCallback(async () => {
    if (!storeId) return;
    const [h, c, p] = await Promise.all([
      supabase.from("stores").select("name, logo_url, cover_url, min_order_cents, prep_minutes, is_open").eq("id", storeId).single(),
      supabase.from("menu_categories").select("id, name").eq("store_id", storeId).eq("active", true).order("position"),
      supabase.from("products").select("id, name, description, price_cents, original_price_cents, photo_url, unit, category_id, sold_out_until, stock, option_groups(id, name, min_choices, max_choices, required, pricing, position, options(id, name, price_cents, active, position))")
        .eq("store_id", storeId).eq("active", true).order("position"),
    ]);
    setHead((h.data as Head | null) ?? null);
    setCats(c.data ?? []);
    setRows((p.data ?? []) as unknown as Row[]);
  }, [storeId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!store || !head) return <Loading />;
  const toPreview = (r: Row): PreviewProduct => ({ ...r, soldOut: isProductSoldOut(r), groups: toGroups(r.option_groups) });
  const sections = cats.map((c) => ({ ...c, items: rows.filter((r) => r.category_id === c.id) })).filter((c) => c.items.length > 0);
  const noPhoto = rows.filter((r) => !r.photo_url).length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={s.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => (open ? setOpen(null) : router.canGoBack() ? router.back() : router.replace("/loja/cardapio"))} style={s.back}>
          <Icon name="chevron-back" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <T v="title" style={{ fontSize: 16 }}>{open ? "Página do produto" : "Como o cliente vê"}</T>
          <T v="small">{open ? "Só para conferir. Para mudar, toque em Mudar." : "Só para conferir. Toque num produto para abrir."}</T>
        </View>
        {open ? (
          <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/loja-produto", params: { id: open.id } })} style={s.edit}>
            <Icon name="create-outline" size={16} color="#fff" /><T v="title" style={{ fontSize: 13, color: "#fff" }}>Mudar</T>
          </Pressable>
        ) : null}
      </View>
      <ScrollView style={{ backgroundColor: client.bg }} contentContainerStyle={{ paddingBottom: 32 }}>
        {open ? <PreviewProductPage p={toPreview(open)} /> : (
          <>
            <PreviewStoreHead name={head.name} logo={head.logo_url} cover={head.cover_url} minOrder={head.min_order_cents} prep={head.prep_minutes} open={head.is_open} />
            {noPhoto > 0 || !head.logo_url || !head.cover_url ? (
              <View style={s.tip}>
                <Icon name="bulb-outline" size={18} color="#B45309" />
                <T v="small" style={{ color: "#78350F", flex: 1 }}>
                  Falta {[!head.logo_url ? "a logo" : null, !head.cover_url ? "a foto de capa" : null, noPhoto ? `foto em ${noPhoto} ${noPhoto === 1 ? "produto" : "produtos"}` : null].filter(Boolean).join(" e ").replace(/ e (?=.* e )/g, ", ")}. Loja com foto vende mais.
                </T>
              </View>
            ) : null}
            {sections.length === 0 ? <T v="muted" style={{ padding: 16, color: client.muted }}>O cardápio ainda está vazio para o cliente.</T> : null}
            {sections.map((c) => (
              <View key={c.id}>
                <T v="h2" style={s.section}>{c.name}</T>
                {c.items.map((r, i) => (
                  <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={`Abrir ${r.name}`} onPress={() => setOpen(r)}>
                    <PreviewProductRow p={toPreview(r)} last={i === c.items.length - 1} />
                  </Pressable>
                ))}
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  edit: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.accent, borderRadius: 999, paddingHorizontal: 14, minHeight: 40 },
  section: { color: client.text, backgroundColor: client.surface, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8 },
  tip: { flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: "#FEF3C7", margin: 12, borderRadius: 12, padding: 10 },
});

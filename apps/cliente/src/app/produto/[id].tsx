import { customFieldLines, describeGroupRule, formatBRL, formatGrams, isCategoryAvailable, isProductSoldOut, isStoreOpenNow, pickSuggestions, priceItem, saleUnitSuffix, weightPriceCents, type MenuOptionGroup, type Selection, type StoreHour } from "@app/shared";
import { Image } from "../../components/photo";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, EmptyState, Icon, Loading, ScreenHeader, T } from "../../components/ui";
import { PromoEnd } from "../../components/vitrine";
import { useCart } from "../../lib/cart";
import { useCity } from "../../lib/city";
import { useOpenStates } from "../../lib/open-states";
import { GROUPS_SELECT, toMenuGroups } from "../../lib/menu";
import { goBack } from "../../lib/nav";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Data = {
  id: string; name: string; description: string | null; price_cents: number; original_price_cents: number | null; promo_ends_at: string | null; photo_url: string | null; unit: string;
  sold_out_until: string | null; stock: number | null; adults_only: boolean;
  weight_step_grams: number | null; weight_min_grams: number | null; available_from: string | null; available_to: string | null; custom_fields: unknown;
  product_components: { quantity: number; position: number; products: { name: string } | null }[];
  suggested_ids: string[]; category_id: string | null; menu_categories: { suggested_ids: string[] } | null;
  stores: { id: string; name: string; city_id: string; is_open: boolean; store_hours: StoreHour[] };
  groups: MenuOptionGroup[];
};

type Suggestion = {
  id: string; name: string; price_cents: number; photo_url: string | null; unit: string; adults_only: boolean;
  weight_step_grams: number | null; active: boolean; sold_out_until: string | null; stock: number | null;
  option_groups: { min_choices: number; required: boolean }[];
};
/** Sugestão entra direto na sacola quando não tem escolha obrigatória, peso nem confirmação de idade. */
const quickAdd = (p: Suggestion) => !p.adults_only && !p.weight_step_grams && !p.option_groups.some((g) => g.required || g.min_choices > 0);

/** Produto com complementos e preço ao vivo (protótipo 1-app-cliente/Produto). */
export default function Produto() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { add, cart } = useCart();
  const { city, status: cityStatus } = useCity();
  const cityId = city?.id;
  const [data, setData] = useState<Data | null | undefined>(undefined);
  const serverOpen = useOpenStates(data?.stores.id ? [data.stores.id] : []);
  const [selection, setSelection] = useState<Selection>({});
  const [qty, setQty] = useState(1);
  const [scrolled, setScrolled] = useState(false);
  const [notes, setNotes] = useState("");
  const [tried, setTried] = useState(false);
  const [askReplace, setAskReplace] = useState(false);
  const [adult, setAdult] = useState(false);
  // Venda por peso: gramas escolhidos (começa no mínimo da loja)
  const [grams, setGrams] = useState(0);
  // Peça também: aparece depois de pôr o produto na sacola
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [added, setAdded] = useState<string[]>([]);

  useEffect(() => {
    // Quem abre o link sem ter entrado: espera saber a cidade, senão o banco não mostra nada e parecia "indisponível"
    if (cityStatus === "loading") return;
    supabase.from("products")
      .select(`id, name, description, price_cents, original_price_cents, promo_ends_at, photo_url, sold_out_until, stock, unit, adults_only,
        weight_step_grams, weight_min_grams, available_from, available_to, custom_fields, suggested_ids, category_id, menu_categories(suggested_ids),
        product_components!product_components_product_id_fkey(quantity, position, products!product_components_component_id_fkey(name)),
        stores(id, name, city_id, is_open, store_hours(weekday, opens_at, closes_at)), ${GROUPS_SELECT}`)
      .eq("id", id).maybeSingle()
      .then(({ data: d }) => {
        if (!d || !d.stores) return setData(null);
        const { option_groups, ...rest } = d;
        if (d.weight_step_grams) setGrams(d.weight_min_grams ?? d.weight_step_grams);
        setData({ ...rest, stores: d.stores, groups: toMenuGroups(option_groups).map((g) => ({ ...g, options: g.options.filter((o) => o.active !== false) })) });
        const ids = [...new Set([...(d.suggested_ids ?? []), ...(d.menu_categories?.suggested_ids ?? [])])];
        if (ids.length === 0) return;
        supabase.from("products")
          .select("id, name, price_cents, photo_url, unit, adults_only, weight_step_grams, active, sold_out_until, stock, option_groups(min_choices, required)")
          .in("id", ids).eq("store_id", d.stores.id)
          .then(({ data: list }) => {
            const all = list ?? [];
            const pick = pickSuggestions(d.suggested_ids ?? [], d.menu_categories?.suggested_ids ?? [], d.id, [],
              all.map((p) => ({ id: p.id, available: p.active && !isProductSoldOut(p) })));
            setSuggestions(pick.map((x) => all.find((p) => p.id === x)!).filter(Boolean));
          });
      });
  }, [id, cityStatus, cityId]);

  const byWeight = Boolean(data?.weight_step_grams);
  const result = useMemo(() => (data ? priceItem({ priceCents: data.weight_step_grams ? weightPriceCents(data.price_cents, grams) : data.price_cents, groups: data.groups }, selection, qty) : null), [data, selection, qty, grams]);

  if (data === undefined) return <Loading />;
  if (data === null) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
        <ScreenHeader title="Produto" />
        <EmptyState icon="fast-food-outline" title="Este produto não está disponível" text="Ele pode ter saído do cardápio ou ser de uma loja de outra cidade."
          action="Ver as lojas" onAction={() => router.replace("/")} />
      </SafeAreaView>
    );
  }

  const open = serverOpen?.get(data.stores.id) ?? isStoreOpenNow(data.stores.store_hours, data.stores.is_open);
  const step = data.weight_step_grams ?? 0;
  const minGrams = data.weight_min_grams ?? step;
  const maxGrams = Math.min(50_000, data.stock ?? 50_000);
  const soldOut = (data.sold_out_until != null && new Date(data.sold_out_until) > new Date()) || data.stock === 0 || (byWeight && maxGrams < minGrams);
  const offHours = !isCategoryAvailable(data.available_from, data.available_to);
  const maxQty = byWeight ? 1 : Math.min(50, data.stock ?? 50);
  const details = customFieldLines(data.custom_fields);

  function toggle(g: MenuOptionGroup, optionId: string) {
    setSelection((cur) => {
      const list = cur[g.id] ?? [];
      if (g.max === 1) return { ...cur, [g.id]: [optionId] };
      if (list.includes(optionId)) return { ...cur, [g.id]: list.filter((x) => x !== optionId) };
      if (list.length >= g.max) return cur;
      return { ...cur, [g.id]: [...list, optionId] };
    });
  }

  function addToCart(replace = false) {
    setTried(true);
    if (!result || result.errors.length || !data) return;
    // Bebida alcoólica: só entra na sacola depois de confirmar a idade
    if (data.adults_only && !adult) return;
    const optionsText = [byWeight ? formatGrams(grams) : null, ...data.groups
      .flatMap((g) => (selection[g.id] ?? []).map((oid) => g.options.find((o) => o.id === oid)?.name))]
      .filter(Boolean).join(" · ");
    const r = add(
      { id: data.stores.id, name: data.stores.name, cityId: data.stores.city_id },
      { productId: data.id, name: data.name, photoUrl: data.photo_url, quantity: qty, selection, optionsText, unitCents: result.unitCents, notes: notes.trim(), ...(byWeight ? { grams } : {}) },
      replace,
    );
    if (r === "other_store") return setAskReplace(true);
    const inCart = [...(cart?.items.map((i) => i.productId) ?? []), data.id];
    if (suggestions.some((p) => !inCart.includes(p.id))) return setShowSuggest(true);
    goBack();
  }

  function addSuggestion(p: Suggestion) {
    if (!data) return;
    if (!quickAdd(p)) return router.replace({ pathname: "/produto/[id]", params: { id: p.id } });
    add({ id: data.stores.id, name: data.stores.name, cityId: data.stores.city_id },
      { productId: p.id, name: p.name, photoUrl: p.photo_url, quantity: 1, selection: {}, optionsText: "", unitCents: p.price_cents, notes: "" });
    setAdded((a) => [...a, p.id]);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }} scrollEventThrottle={32}
        onScroll={(e) => { const y = e.nativeEvent.contentOffset.y > 250; if (y !== scrolled) setScrolled(y); }}>
        <View>
          {data.photo_url ? <Image source={data.photo_url} style={s.photo} contentFit="cover" /> : <View style={[s.photo, { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" }]}><Icon name="fast-food-outline" size={56} color={theme.tintIcon} /></View>}
        </View>
        <View style={[s.block, s.sheet]}>
          <Pressable onPress={() => router.replace({ pathname: "/loja/[id]", params: { id: data.stores.id } })} style={s.storeChip} accessibilityRole="link">
            <Icon name="storefront" size={13} color={theme.accent} />
            <T v="title" style={{ fontSize: font.xs, color: theme.accentText }}>{data.stores.name}</T>
          </Pressable>
          <T v="h1" style={{ fontSize: font.x2 }}>{data.name}</T>
          {data.description ? <T v="muted">{data.description}</T> : null}
          {data.product_components.length > 0 ? (
            <T v="small">Este combo inclui: {[...data.product_components].sort((a, b) => a.position - b.position).map((c) => `${c.quantity}× ${c.products?.name ?? "item"}`).join(", ")}</T>
          ) : null}
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 4 }}>
            {data.price_cents > 0 && <T v="h2" style={{ fontSize: font.x2, color: data.original_price_cents && data.original_price_cents > data.price_cents ? theme.success : theme.text }}>{formatBRL(data.price_cents)}{saleUnitSuffix(data.unit)}</T>}
            {data.original_price_cents && data.original_price_cents > data.price_cents ? (
              <>
                <T v="muted" style={{ textDecorationLine: "line-through" }}>{formatBRL(data.original_price_cents)}</T>
                <View style={s.off}><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>-{Math.round((1 - data.price_cents / data.original_price_cents) * 100)}%</T></View>
              </>
            ) : null}
          </View>
          {data.original_price_cents && data.original_price_cents > data.price_cents ? <PromoEnd endsAt={data.promo_ends_at} /> : null}
          {data.available_from && data.available_to ? <T v="small">Vendido das {data.available_from.slice(0, 5)} às {data.available_to.slice(0, 5)}</T> : null}
          {details.map((l) => <T key={l} v="small">{l}</T>)}
        </View>

        {byWeight ? (
          <View style={s.block}>
            <T v="title">Quanto você quer?</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={s.qty}>
                <Pressable onPress={() => setGrams((g) => Math.max(minGrams, g - step))} style={s.qtyBtn} accessibilityLabel="Diminuir o peso"><Icon name="remove" size={20} color={grams > minGrams ? theme.accent : theme.control} /></Pressable>
                <T v="title" style={{ fontSize: font.lg, minWidth: 76, textAlign: "center" }}>{formatGrams(grams)}</T>
                <Pressable onPress={() => setGrams((g) => Math.max(minGrams, Math.min(maxGrams - (maxGrams % step), g + step)))} style={s.qtyBtn} accessibilityLabel="Aumentar o peso"><Icon name="add" size={20} color={theme.accent} /></Pressable>
              </View>
              <T v="muted" style={{ flex: 1 }}>{formatGrams(grams)} por {formatBRL(weightPriceCents(data.price_cents, grams))}</T>
            </View>
          </View>
        ) : null}

        {data.groups.map((g) => {
          const chosen = selection[g.id] ?? [];
          const min = Math.max(g.min, g.required ? 1 : 0);
          const ok = chosen.length >= min;
          const missing = tried && !ok;
          return (
            <View key={g.id} style={[s.group, missing && { borderColor: theme.accent }]}>
              <View style={s.groupHead}>
                <View style={{ flex: 1 }}>
                  <T v="title">{g.name}</T>
                  <T v="small">{describeGroupRule(g)}{g.max > 1 ? ` · ${chosen.length} de ${g.max}` : ""}</T>
                </View>
                {min > 0 && (
                  <View style={[s.tag, { backgroundColor: ok ? theme.success : theme.text }]}>
                    <T v="small" style={{ color: ok ? theme.onColor : theme.background, fontFamily: fonts.bold }}>{ok ? "Pronto" : "Obrigatório"}</T>
                  </View>
                )}
              </View>
              {g.options.map((o) => {
                const on = chosen.includes(o.id);
                const radio = g.max === 1;
                return (
                  <Pressable key={o.id} style={s.option} onPress={() => toggle(g, o.id)}
                             accessibilityRole={radio ? "radio" : "checkbox"} accessibilityState={{ checked: on }}>
                    {o.photoUrl ? <Image source={o.photoUrl} style={s.optionPhoto} contentFit="cover" /> : null}
                    <View style={{ flex: 1 }}>
                      <T v="body">{o.name}</T>
                      {o.description ? <T v="small">{o.description}</T> : null}
                    </View>
                    {o.priceCents > 0 && <T v="muted">{g.pricing === "soma" ? "+ " : ""}{formatBRL(o.priceCents)}</T>}
                    <View style={[radio ? s.radio : s.check, on && (radio ? s.radioOn : s.checkOn)]}>
                      {on && !radio && <Icon name="checkmark" size={14} color={theme.onColor} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          );
        })}

        <View style={s.block}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="chatbubble-ellipses-outline" size={18} />
            <T v="title" style={{ flex: 1 }}>Alguma observação?</T>
            <T v="small">{notes.length}/140</T>
          </View>
          <TextInput style={s.notes} value={notes} onChangeText={setNotes} multiline maxLength={140}
                     placeholder="Ex.: sem cebola, ponto da carne…" placeholderTextColor={theme.muted} />
        </View>
      </ScrollView>
      {/* Fechar fica parado no canto: ao rolar até as bordas e a observação, o cliente não precisa voltar ao topo para sair */}
      {/* Depois da foto, o X ganha uma faixa com o nome do produto: as opções passam por baixo dela, e não por baixo do X */}
      {scrolled ? (
        <SafeAreaView edges={["top"]} style={s.topBar} pointerEvents="none">
          <T v="title" lines={1} style={{ flex: 1, fontSize: font.md }}>{data.name}</T>
        </SafeAreaView>
      ) : null}
      <SafeAreaView edges={["top"]} style={{ position: "absolute", right: 12, top: 4, zIndex: 5 }} pointerEvents="box-none">
        <Pressable onPress={() => goBack()} style={[s.round, !scrolled && s.roundShadow]} accessibilityLabel="Fechar"><Icon name="close" /></Pressable>
      </SafeAreaView>

      <SafeAreaView edges={["bottom"]} style={s.footer}>
        {showSuggest ? (
          <View style={{ gap: 10 }} accessibilityLabel="Peça também">
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name="checkmark-circle" color={theme.success} />
              <T v="title" style={{ flex: 1 }}>Na sacola! Combina com o seu pedido:</T>
            </View>
            {suggestions.filter((p) => p.id !== data.id).map((p) => {
              const done = added.includes(p.id) || (cart?.items.some((i) => i.productId === p.id) ?? false);
              return (
                <View key={p.id} style={s.suggest}>
                  {p.photo_url ? <Image source={p.photo_url} style={s.optionPhoto} contentFit="cover" /> : <View style={[s.optionPhoto, { alignItems: "center", justifyContent: "center" }]}><Icon name="fast-food-outline" size={18} color={theme.tintIcon} /></View>}
                  <View style={{ flex: 1 }}>
                    <T v="body" lines={1}>{p.name}</T>
                    <T v="muted">{formatBRL(p.price_cents)}{saleUnitSuffix(p.unit)}</T>
                  </View>
                  <Pressable onPress={() => !done && addSuggestion(p)} style={[s.suggestBtn, done && { backgroundColor: theme.success }]}
                             accessibilityRole="button" accessibilityLabel={done ? `${p.name} adicionado` : `Adicionar ${p.name}`}>
                    <Icon name={done ? "checkmark" : quickAdd(p) ? "add" : "chevron-forward"} size={20} color={theme.onColor} />
                  </Pressable>
                </View>
              );
            })}
            <Button label={added.length ? "Continuar comprando" : "Agora não, obrigado"} secondary onPress={() => goBack()} />
          </View>
        ) : <>
        {askReplace && (
          <View style={s.replace}>
            <T v="title">Sua sacola tem itens de {cart?.storeName}.</T>
            <T v="muted">Cada pedido é de uma loja só. Quer limpar a sacola e adicionar este?</T>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button label="Manter" secondary style={{ flex: 1 }} onPress={() => setAskReplace(false)} />
              <Button label="Limpar e adicionar" style={{ flex: 1 }} onPress={() => addToCart(true)} />
            </View>
          </View>
        )}
        {tried && result && result.errors.length > 0 && <T v="accent">{result.errors[0]}</T>}
        {data.adults_only && !soldOut ? (
          <Pressable onPress={() => setAdult((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: adult }}
            style={{ flexDirection: "row", gap: 10, alignItems: "center", minHeight: 44 }}>
            <Icon name={adult ? "checkbox" : "square-outline"} />
            <T v="body" style={{ flex: 1 }}>Tenho 18 anos ou mais. Venda de bebida alcoólica só para maiores.</T>
          </Pressable>
        ) : null}
        {data.adults_only && tried && !adult && !soldOut ? <T v="accent">Confirme que você tem 18 anos ou mais para adicionar.</T> : null}
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          {byWeight ? null : <View style={s.qty}>
            <Pressable onPress={() => setQty((q) => Math.max(1, q - 1))} style={s.qtyBtn} accessibilityLabel="Diminuir"><Icon name="remove" size={20} color={qty > 1 ? theme.accent : theme.control} /></Pressable>
            <T v="title" style={{ fontSize: font.lg, minWidth: 20, textAlign: "center" }}>{qty}</T>
            <Pressable onPress={() => setQty((q) => Math.min(maxQty, q + 1))} style={s.qtyBtn} accessibilityLabel="Aumentar"><Icon name="add" size={20} color={qty < maxQty ? theme.accent : theme.control} /></Pressable>
          </View>}
          <Button
            style={{ flex: 1 }}
            label={soldOut ? "Esgotado" : offHours ? `Vendido das ${data.available_from!.slice(0, 5)} às ${data.available_to!.slice(0, 5)}` : !result?.totalCents ? "Escolha as opções" : `${open ? "Adicionar" : "Adicionar para agendar"}  ${formatBRL(result.totalCents)}`}
            disabled={soldOut || offHours}
            onPress={() => addToCart()}
          />
        </View>
        </>}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  photo: { width: "100%", height: 300 },
  sheet: { marginTop: -28, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingTop: 20 },
  storeChip: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: theme.tint, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  off: { backgroundColor: theme.dangerStrong, borderRadius: radius.sm, paddingHorizontal: 7, paddingVertical: 2 },
  topBar: { position: "absolute", left: 0, right: 0, top: 0, zIndex: 4, minHeight: 60, paddingLeft: 16, paddingRight: 64, paddingBottom: 8, flexDirection: "row", alignItems: "flex-end",
    backgroundColor: theme.background, borderBottomWidth: 1, borderBottomColor: theme.line },
  roundShadow: { shadowColor: theme.shadow, shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  round: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.dark ? "rgba(28,29,34,0.9)" : "rgba(255,255,255,0.95)", alignItems: "center", justifyContent: "center", marginTop: 8 },
  block: { backgroundColor: theme.surface, padding: 16, gap: 8, marginBottom: 10 },
  group: { backgroundColor: theme.surface, marginBottom: 10, borderWidth: 1, borderColor: "transparent" },
  groupHead: { flexDirection: "row", alignItems: "center", backgroundColor: theme.soft, paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  tag: { borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, minHeight: 52, borderBottomWidth: 1, borderBottomColor: theme.line },
  optionPhoto: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: theme.soft },
  suggest: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52 },
  suggestBtn: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  radio: { width: 22, height: 22, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderWidth: 7, borderColor: theme.accent },
  check: { width: 22, height: 22, borderRadius: radius.xs, borderWidth: 2, borderColor: theme.control, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  notes: { minHeight: 70, backgroundColor: theme.soft, borderRadius: radius.md, padding: 12, fontFamily: fonts.regular, fontSize: font.md, color: theme.text, textAlignVertical: "top" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: theme.surface, padding: 16, gap: 10, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    shadowColor: theme.shadow, shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
  qty: { flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: theme.tint, borderRadius: radius.pill, height: 52, paddingHorizontal: 4 },
  qtyBtn: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  replace: { gap: 8, backgroundColor: theme.warnSoft, borderRadius: radius.md, padding: 12 },
});

// Promoções (briefing seção 6, item 10): ofertas por loja, com filtro de horário (abertas agora ou todas).
// Ofertas = produtos com preço "de / por" que a loja cadastrou. Também mostra frete grátis e cashback das lojas.
// Com login, os cupons do cliente aparecem no topo.
import { formatBRL, isStoreOpenNow, promoEnded, type StoreHour } from "@app/shared";
import { Image } from "../../components/photo";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ActiveOrderBar } from "../../components/active-order-bar";
import { CartBar } from "../../components/cart-bar";
import { Icon, T } from "../../components/ui";
import { useSession } from "../../lib/session";
import { useOpenStates } from "../../lib/open-states";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius, fs } from "../../theme";
import { HScroll } from "../../components/hscroll";
import { PromoEnd } from "../../components/vitrine";

type Offer = { id: string; name: string; photo_url: string | null; price_cents: number; original_price_cents: number; promo_ends_at: string | null };
type StoreRow = {
  id: string; name: string; is_open: boolean; cashback_bp: number; free_delivery_above_cents: number | null;
  store_hours: StoreHour[]; products: (Offer & { active: boolean })[];
};
type MyCoupon = { code: string; title: string | null; type: string; value: number; min_order_cents: number | null; store_name: string | null };

const couponText = (c: MyCoupon) =>
  c.type === "valor" ? `${formatBRL(c.value)} de desconto` : c.type === "percentual" ? `${(c.value / 100).toLocaleString("pt-BR")}% de desconto` : "Entrega grátis";

export default function Promocoes() {
  const { session } = useSession();
  const [stores, setStores] = useState<StoreRow[] | null>(null);
  const [coupons, setCoupons] = useState<MyCoupon[]>([]);
  const [openOnly, setOpenOnly] = useState(true);

  const load = useCallback(() => {
    let active = true;
    void supabase.from("stores")
      .select("id, name, is_open, cashback_bp, free_delivery_above_cents, store_hours(weekday, opens_at, closes_at), products(id, name, photo_url, price_cents, original_price_cents, promo_ends_at, active)")
      .eq("status", "ativa")
      .then(({ data }) => { if (active) setStores((data as StoreRow[] | null) ?? []); });
    if (session) {
      void supabase.rpc("my_wallet").then(({ data }) => {
        if (active) setCoupons(((data as unknown as { coupons?: MyCoupon[] } | null)?.coupons) ?? []);
      });
    } else setCoupons([]);
    return () => { active = false; };
  }, [session]);
  useFocusEffect(load);

  const serverOpen = useOpenStates((stores ?? []).map((s) => s.id));
  const list = useMemo(() => (stores ?? [])
    .map((st) => ({
      ...st,
      open: serverOpen?.get(st.id) ?? isStoreOpenNow(st.store_hours, st.is_open),
      offers: st.products.filter((p) => p.active && p.original_price_cents != null && p.original_price_cents > p.price_cents && !promoEnded(p.promo_ends_at)) as Offer[],
    }))
    .filter((st) => st.offers.length || st.cashback_bp > 0 || st.free_delivery_above_cents != null)
    .sort((a, b) => Number(b.open) - Number(a.open) || b.offers.length - a.offers.length), [stores, serverOpen]);
  const shown = openOnly ? list.filter((st) => st.open) : list;
  const openCount = list.filter((st) => st.open).length;

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 96 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => { load(); }} />}>
        <T v="h1">Promoções</T>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Chip label={`Abertas agora (${openCount})`} on={openOnly} onPress={() => setOpenOnly(true)} />
          <Chip label={`Todas (${list.length})`} on={!openOnly} onPress={() => setOpenOnly(false)} />
        </View>

        {coupons.length ? (
          <View style={s.card}>
            <T v="h2">Seus cupons</T>
            {coupons.map((c) => (
              <View key={c.code} style={s.row}>
                <Icon name="pricetag" color={theme.accent} />
                <View style={{ flex: 1 }}>
                  <T v="title">{c.title ?? couponText(c)}</T>
                  <T v="small">{[c.min_order_cents ? `pedido a partir de ${formatBRL(c.min_order_cents)}` : null, c.store_name ? `só na ${c.store_name}` : null].filter(Boolean).join(" · ") || "Vale em todas as lojas"}</T>
                </View>
                <View style={s.codeTag}><T v="title" style={{ fontSize: font.sm }}>{c.code}</T></View>
              </View>
            ))}
            <T v="small">Use o código na hora de pagar.</T>
          </View>
        ) : null}

        {stores === null ? <T v="muted">Carregando promoções…</T> : null}
        {stores !== null && shown.length === 0 ? (
          <View style={s.card}>
            <T v="title">{openOnly ? "Nenhuma promoção nas lojas abertas agora." : "Nenhuma promoção na sua cidade agora."}</T>
            {openOnly && list.length ? <Pressable onPress={() => setOpenOnly(false)} accessibilityRole="button"><T v="accent">Ver todas</T></Pressable> : null}
          </View>
        ) : null}

        {shown.map((st) => (
          <View key={st.id} style={s.card}>
            <Pressable style={s.row} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: st.id } })} accessibilityRole="link">
              <View style={{ flex: 1 }}>
                <T v="h2" lines={1}>{st.name}</T>
                <T v="small" style={{ color: st.open ? theme.success : theme.danger }}>{st.open ? "Aberta" : "Fechada agora"}</T>
              </View>
              <Icon name="chevron-forward" size={18} />
            </Pressable>
            <View style={s.badges}>
              {st.free_delivery_above_cents != null ? <Badge text={st.free_delivery_above_cents === 0 ? "Entrega grátis" : `Entrega grátis acima de ${formatBRL(st.free_delivery_above_cents)}`} /> : null}
              {st.cashback_bp > 0 ? <Badge text={`${(st.cashback_bp / 100).toLocaleString("pt-BR")}% de cashback`} /> : null}
            </View>
            {st.offers.length ? (
              <HScroll contentContainerStyle={{ gap: 10 }}>
                {st.offers.map((p) => (
                  <Pressable key={p.id} style={s.offer} onPress={() => router.push({ pathname: "/produto/[id]", params: { id: p.id } })}
                    accessibilityRole="link" accessibilityLabel={`${p.name}, de ${formatBRL(p.original_price_cents)} por ${formatBRL(p.price_cents)}`}>
                    {p.photo_url ? <Image source={p.photo_url} style={s.photo} contentFit="cover" /> : <View style={[s.photo, { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" }]}><Icon name="fast-food-outline" size={32} color={theme.tintIcon} /></View>}
                    <T v="title" lines={2} style={{ minHeight: 40, lineHeight: fs(20) }}>{p.name}</T>
                    <T v="small" style={{ textDecorationLine: "line-through" }}>{formatBRL(p.original_price_cents)}</T>
                    <T v="price" style={{ color: theme.success, fontSize: font.base }}>{formatBRL(p.price_cents)}</T>
                    <PromoEnd endsAt={p.promo_ends_at} style={{ marginTop: 4 }} />
                  </Pressable>
                ))}
              </HScroll>
            ) : null}
          </View>
        ))}
      </ScrollView>
      <ActiveOrderBar />
      <CartBar overTabs />
    </SafeAreaView>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <T v="title" style={{ fontSize: font.md, color: on ? theme.onColor : theme.text }}>{label}</T>
    </Pressable>
  );
}

function Badge({ text }: { text: string }) {
  return <View style={s.badge}><T v="small" style={{ color: theme.warn, fontFamily: fonts.bold }}>{text}</T></View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badge: { backgroundColor: theme.warnSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  offer: { width: 140, gap: 2 },
  photo: { width: 140, height: 140, borderRadius: radius.md },
  chip: { paddingHorizontal: 16, minHeight: 44, borderRadius: radius.pill, backgroundColor: theme.surface, justifyContent: "center", borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
  codeTag: { borderWidth: 1, borderColor: theme.border, borderStyle: "dashed", borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 4 },
});

import { formatBRL } from "@app/shared";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState, type ComponentProps } from "react";
import { Animated, FlatList, Platform, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BannerCarousel, type Banner } from "../../components/banner-carousel";
import { HScroll } from "../../components/hscroll";
import { PrizesCallout } from "../../components/prizes-callout";
import { CartBar } from "../../components/cart-bar";
import { type StoreSummary } from "../../components/store-card";
import { PagedRow } from "../../components/paged-row";
import { CategoryRail, DealCard, FeaturedStore, StorePicker, Pulse, type PickerTab, SectionTitle, StoreBigCard, StoreListSkeleton, Tap, useEndOfDayCountdown, type Deal } from "../../components/vitrine";
import { Icon, T } from "../../components/ui";
import { useCart } from "../../lib/cart";
import { useCity } from "../../lib/city";
import { reorderToCart } from "../../lib/reorder";
import { useSession } from "../../lib/session";
import { fetchStores } from "../../lib/stores";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Segment = { id: string; name: string; icon: string | null };
type Recent = { id: string; number: number; stores: { name: string; cover_url: string | null } | null; order_items: { quantity: number; product_snapshot: { name?: string } }[] };
type Filter = "abertas" | "desconto" | "frete" | "cashback";

/** Início (protótipo 1-app-cliente/Main): segmentos, banners e lojas da cidade. */
export default function Inicio() {
  const { city } = useCity();
  const { session } = useSession();
  const { cart, add } = useCart();
  const [recent, setRecent] = useState<Recent[]>([]);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [againBusy, setAgainBusy] = useState<string | null>(null);
  const [againMsg, setAgainMsg] = useState<string | null>(null);
  const [stores, setStores] = useState<(StoreSummary & { segmentId?: string | null; segmentIds?: string[] })[] | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [dealStores, setDealStores] = useState<Map<string, number>>(new Map());
  const countdown = useEndOfDayCountdown();
  const [segment, setSegment] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  // Busca flutuante: aparece no alto quando o cliente rola a tela, para buscar sem voltar ao topo
  const [scrollY] = useState(() => new Animated.Value(0));
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!city) return;
    let active = true;
    const now = new Date().toISOString();
    Promise.all([
      fetchStores(),
      supabase.from("segments").select("id, name, icon").order("position"),
      supabase.from("banners").select("id, image_url, title, subtitle, cta_label, store_id, coupon_code, starts_at, ends_at").order("position"),
      supabase.from("products").select("id, name, price_cents, original_price_cents, photo_url, store_id, stores!inner(name, status)")
        .not("original_price_cents", "is", null).eq("active", true).eq("stores.status", "ativa").limit(60),
      session ? supabase.from("favorite_stores").select("store_id") : Promise.resolve({ data: [] as { store_id: string }[] }),
      session
        ? supabase.from("orders").select("id, number, stores(name, cover_url), order_items(quantity, product_snapshot)")
          .eq("customer_id", session.user.id).eq("status", "entregue").order("created_at", { ascending: false }).limit(3)
        : Promise.resolve({ data: [] as Recent[] }),
    ]).then(([st, sg, bn, dl, fv, rc]) => {
      if (!active) return;
      const dealRows = ((dl.data ?? []) as unknown as { id: string; name: string; price_cents: number; original_price_cents: number; photo_url: string | null; store_id: string; stores: { name: string } | null }[])
        .filter((d) => d.original_price_cents > d.price_cents);
      // Maior desconto de cada loja (para a aba "Desconto" dizer "até -27%")
      const best = new Map<string, number>();
      for (const d of dealRows) best.set(d.store_id, Math.max(best.get(d.store_id) ?? 0, Math.round((1 - d.price_cents / d.original_price_cents) * 100)));
      setDealStores(best);
      setDeals(dealRows
        .map((d) => ({ id: d.id, name: d.name, price_cents: d.price_cents, original_price_cents: d.original_price_cents, photo_url: d.photo_url, storeName: d.stores?.name ?? "" }))
        .sort((a, b) => b.original_price_cents / b.price_cents - a.original_price_cents / a.price_cents).slice(0, 12));
      setRecent((rc.data as Recent[] | null) ?? []);
      setStores(st);
      setFavorites(new Set((fv.data ?? []).map((f) => f.store_id)));
      setSegments(sg.data ?? []);
      setBanners((bn.data ?? []).filter((b) => (!b.starts_at || b.starts_at <= now) && (!b.ends_at || b.ends_at > now)));
      setRefreshing(false);
    });
    return () => {
      active = false;
    };
  }, [city, version, session]);

  const passes = (f: Filter, st: StoreSummary) =>
    f === "abertas" ? st.open : f === "desconto" ? dealStores.has(st.id) : f === "frete" ? st.freeAboveCents != null || st.minFeeCents === 0 : (st.cashbackBp ?? 0) > 0;
  const counts = { abertas: 0, desconto: 0, frete: 0, cashback: 0 };
  (stores ?? []).forEach((st) => (Object.keys(counts) as Filter[]).forEach((f) => { if (passes(f, st)) counts[f] += 1; }));
  const favoriteStores = (stores ?? []).filter((st) => favorites.has(st.id));

  const again = async (o: Recent) => {
    setAgainBusy(o.id);
    setAgainMsg(null);
    const r = await reorderToCart(o.id, cart, add);
    setAgainBusy(null);
    if (!r.ok) return setAgainMsg(r.notice);
    router.push({ pathname: "/sacola", params: r.notice ? { aviso: r.notice } : {} });
  };

  // Favoritas primeiro, sem mudar a ordem do resto
  const shown = (stores ?? []).filter((s) => !segment || (s.segmentIds ?? [s.segmentId]).includes(segment))
    .filter((s) => !filter || passes(filter, s))
    .map((s) => ({ ...s, favorite: favorites.has(s.id) }))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || Number(b.open) - Number(a.open));
  const usedSegments = segments.filter((sg) => stores?.some((s) => (s.segmentIds ?? [s.segmentId]).includes(sg.id)));

  // "Onde pedir agora": abertas primeiro, favoritas e as mais bem avaliadas na frente
  const ranked = (stores ?? []).map((st) => ({ ...st, favorite: favorites.has(st.id) }))
    .sort((a, b) => Number(b.open) - Number(a.open) || Number(b.favorite) - Number(a.favorite) || (b.rating ?? 0) - (a.rating ?? 0));
  const pickerTabs: PickerTab[] = [
    { key: "abertas", label: "Abertas", icon: "time-outline", stores: ranked.filter((st) => st.open), hint: () => null },
    { key: "desconto", label: "Desconto", icon: "pricetag-outline", stores: ranked.filter((st) => dealStores.has(st.id)), hint: (st) => `Produtos com até ${dealStores.get(st.id) ?? 0}% de desconto` },
    { key: "cashback", label: "Cashback", icon: "wallet-outline", stores: ranked.filter((st) => (st.cashbackBp ?? 0) > 0),
      hint: (st) => `${((st.cashbackBp ?? 0) / 100).toLocaleString("pt-BR")}% do valor volta para você` },
    { key: "frete", label: "Frete grátis", icon: "bicycle-outline", stores: ranked.filter((st) => st.freeAboveCents != null || st.minFeeCents === 0),
      hint: (st) => (st.minFeeCents === 0 ? "Entrega grátis" : st.freeAboveCents != null ? `Grátis acima de ${formatBRL(st.freeAboveCents)}` : null) },
  ];
  const browsing = !filter && !segment;
  const listTitle = filter === "abertas" ? "Abertas agora" : filter === "desconto" ? "Com desconto" : filter === "frete" ? "Com frete grátis" : filter === "cashback" ? "Com cashback"
    : segment ? segments.find((x) => x.id === segment)?.name ?? "Lojas" : "Todas as lojas";

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <AnimatedList
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: Platform.OS !== "web" })}
        scrollEventThrottle={16}
        data={stores ? shown : []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={s.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); setVersion((v) => v + 1); }} />}
        ListHeaderComponent={
          <View style={{ gap: 20 }}>
            {TOPO === "b" ? (
              // Opção B: o banner ocupa o topo de ponta a ponta; endereço, perfil e busca ficam por cima dele
              <View style={s.heroB}>
                {banners.length > 0 && browsing ? <BannerCarousel banners={banners} hero /> : <View style={{ height: 150, backgroundColor: theme.text, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }} />}
                <View style={s.overlay} pointerEvents="box-none">
                  <View style={s.topRow}>
                    <Pressable onPress={() => router.push("/cidade")} style={[s.whereB, s.glass]} accessibilityRole="button" accessibilityLabel={`Cidade: ${city?.name ?? ""}. Trocar`}>
                      <Icon name="location" size={16} color="#fff" />
                      <T v="title" style={{ fontSize: 14, color: "#fff" }} lines={1}>{city ? `${city.name}, ${city.state}` : "…"}</T>
                      <Icon name="chevron-down" size={14} color="#fff" />
                    </Pressable>
                    <Pressable onPress={() => router.push("/buscar")} style={[s.iconBtn, s.glass]} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
                      <Icon name="search" size={19} color="#fff" />
                    </Pressable>
                    <Pressable onPress={() => router.push("/perfil")} style={[s.iconBtn, s.glass]} accessibilityRole="button" accessibilityLabel={session ? "Perfil" : "Entrar ou ver perfil"}>
                      <Icon name={session ? "person" : "person-outline"} size={19} color="#fff" />
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : (
              // Opção A: topo branco e limpo, busca fina e o banner grande logo abaixo
              <View style={s.heroA}>
                <View style={s.topRow}>
                  <Pressable onPress={() => router.push("/cidade")} style={s.whereA} accessibilityRole="button" accessibilityLabel={`Cidade: ${city?.name ?? ""}. Trocar`}>
                    <T v="small">Entregar em</T>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Icon name="location" size={16} color={theme.accent} />
                      <T v="title" style={{ fontSize: 16 }} lines={1}>{city ? `${city.name}, ${city.state}` : "…"}</T>
                      <Icon name="chevron-down" size={16} color={theme.accent} />
                    </View>
                  </Pressable>
                  <Pressable onPress={() => router.push("/perfil")} style={s.profileA} accessibilityRole="button" accessibilityLabel={session ? "Perfil" : "Entrar ou ver perfil"}>
                    <Icon name={session ? "person" : "person-outline"} size={20} color={theme.accent} />
                  </Pressable>
                </View>
                <Pressable onPress={() => router.push("/buscar")} style={s.searchA} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
                  <Icon name="search" size={17} color={theme.muted} />
                  <T v="muted" style={{ fontSize: 14, flex: 1 }} lines={1}>O que vai ser hoje? Pizza, lanche, açaí…</T>
                </Pressable>
                {banners.length > 0 && browsing ? <BannerCarousel banners={banners} compact /> : null}
              </View>
            )}
            {usedSegments.length > 0 && <CategoryRail items={usedSegments} selected={segment} onSelect={setSegment} />}
            {browsing && stores && stores.length > 0 && <StorePicker tabs={pickerTabs} onSeeAll={(k) => setFilter(k as Filter)} />}
            <PrizesCallout />
            {browsing && deals.length > 0 && (
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Icon name="flash" size={20} color="#DC2626" />
                    <T v="h2" style={{ fontSize: 19 }}>Ofertas relâmpago</T>
                  </View>
                  <Pulse>
                    <View style={s.timer} accessibilityLabel={`Termina em ${countdown}`}>
                      <Icon name="time" size={13} color="#fff" />
                      <T v="title" style={{ color: "#fff", fontSize: 13, fontVariant: ["tabular-nums"] }}>{countdown}</T>
                    </View>
                  </Pulse>
                </View>
                <PagedRow label="Ofertas" items={deals} keyOf={(d) => d.id} render={(d) => <DealCard deal={d} />} />
              </View>
            )}
            {recent.length > 0 && browsing ? (
              <View style={{ gap: 12 }}>
                <SectionTitle title="Pedir de novo" />
                <PagedRow label="Pedir de novo" items={recent} keyOf={(o) => o.id} render={(o) => (
                    <Tap style={s.recent} onPress={() => void again(o)} disabled={againBusy === o.id} label={`Pedir de novo em ${o.stores?.name}`}>
                      {o.stores?.cover_url ? <Image source={o.stores.cover_url} style={s.recentPhoto} contentFit="cover" /> : <View style={[s.recentPhoto, { backgroundColor: "#F1EFEA" }]} />}
                      <View style={{ padding: 10, gap: 2 }}>
                        <T v="title" lines={1}>{o.stores?.name?.replace(/\s*\(teste\)$/, "")}</T>
                        <T v="small" lines={2} style={{ minHeight: 32 }}>{o.order_items.map((i) => `${i.quantity}× ${i.product_snapshot?.name ?? ""}`).join(", ")}</T>
                        <View style={s.againBtn}><Icon name="refresh" size={14} color={theme.accent} /><T v="accent" style={{ fontSize: 13 }}>{againBusy === o.id ? "Montando…" : "Pedir de novo"}</T></View>
                      </View>
                    </Tap>
                  )} />
                {againMsg ? <T v="accent">{againMsg}</T> : null}
              </View>
            ) : null}
            {favoriteStores.length > 0 && browsing ? (
              <View style={{ gap: 12 }}>
                <SectionTitle title="Suas favoritas" />
                <PagedRow label="Favoritas" items={favoriteStores} keyOf={(st) => st.id} render={(st) => <FeaturedStore store={st} />} />
              </View>
            ) : null}
            <View style={{ gap: 12 }}>
              <SectionTitle title={listTitle} hint={stores ? `${shown.length} ${shown.length === 1 ? "loja" : "lojas"}` : undefined} />
              <HScroll contentContainerStyle={{ gap: 8, paddingRight: 16 }} style={{ marginRight: -16 }}>
                {([["abertas", "Abertas agora", "time-outline"], ["desconto", "Com desconto", "pricetag-outline"], ["frete", "Frete grátis", "bicycle-outline"], ["cashback", "Cashback", "wallet-outline"]] as const)
                  .filter(([k]) => counts[k] > 0 || filter === k).map(([k, label, icon]) => (
                    <Chip key={k} label={label} icon={icon} on={filter === k} onPress={() => setFilter(filter === k ? null : k)} />
                  ))}
              </HScroll>
            </View>
          </View>
        }
        ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
        renderItem={({ item, index }) => <StoreBigCard store={item} index={index} />}
        ListEmptyComponent={stores ? (
          <View style={s.empty}>
            <Icon name="storefront-outline" size={36} color={theme.muted} />
            <T v="title">{filter || segment ? "Nenhuma loja com esse filtro agora" : "Nenhuma loja por aqui ainda"}</T>
            {filter || segment ? <Pressable onPress={() => { setFilter(null); setSegment(null); }}><T v="accent">Ver todas as lojas</T></Pressable> : null}
          </View>
        ) : <StoreListSkeleton />}
      />
      <FloatingSearch scrollY={scrollY} showAt={TOPO === "b" ? 240 : 120} />
      <CartBar />
    </SafeAreaView>
  );
}

function Chip({ label, on, onPress, icon }: { label: string; on: boolean; onPress: () => void; icon: ComponentProps<typeof Icon>["name"] }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Icon name={icon} size={15} color={on ? "#fff" : theme.text} />
      <T v="title" style={{ fontSize: 13, color: on ? "#fff" : theme.text }}>{label}</T>
      {on ? <Icon name="close" size={14} color="#fff" /> : null}
    </Pressable>
  );
}

const AnimatedList = Animated.createAnimatedComponent(FlatList<StoreSummary & { favorite?: boolean }>);

/** Busca que desce do alto, com sombra, depois que o topo some da tela. */
function FloatingSearch({ scrollY, showAt }: { scrollY: Animated.Value; showAt: number }) {
  const y = scrollY.interpolate({ inputRange: [showAt, showAt + 60], outputRange: [-80, 0], extrapolate: "clamp" });
  const opacity = scrollY.interpolate({ inputRange: [showAt, showAt + 40], outputRange: [0, 1], extrapolate: "clamp" });
  return (
    <Animated.View style={[s.floatWrap, { opacity, transform: [{ translateY: y }] }]} pointerEvents="box-none">
      <Pressable onPress={() => router.push("/buscar")} style={s.floatSearch} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
        <Icon name="search" size={18} color={theme.accent} />
        <T v="muted" style={{ fontSize: 14, flex: 1 }} lines={1}>Buscar pizza, lanche, açaí…</T>
        <View style={s.floatGo}><Icon name="arrow-forward" size={16} color="#fff" /></View>
      </Pressable>
    </Animated.View>
  );
}

/** Demonstração: ?topo=b mostra a opção B do topo (para o Danilo escolher). */
const TOPO = typeof window !== "undefined" && new URLSearchParams(window.location?.search ?? "").get("topo") === "b" ? "b" : "a";

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  heroA: { gap: 12 },
  floatWrap: { position: "absolute", top: 8, left: 16, right: 16 },
  floatSearch: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, borderRadius: 999, paddingLeft: 16, paddingRight: 6, minHeight: 50,
    borderWidth: 1, borderColor: "#EEEEF2", shadowColor: "#1B1B1F", shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  floatGo: { width: 38, height: 38, borderRadius: 19, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  whereA: { flex: 1, gap: 1, minHeight: 44, justifyContent: "center" },
  profileA: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#FDEFEA", alignItems: "center", justifyContent: "center" },
  searchA: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface, borderRadius: 12, paddingHorizontal: 12, minHeight: 42, borderWidth: 1, borderColor: "#E8E8EC" },
  heroB: { marginHorizontal: -16, marginTop: -16 },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, padding: 16, paddingTop: 12 },
  whereB: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 42, borderRadius: 21, paddingHorizontal: 14 },
  glass: { backgroundColor: "rgba(27,27,31,0.45)", borderWidth: 1, borderColor: "rgba(255,255,255,0.25)" },
  iconBtn: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  hero: { backgroundColor: theme.accent, marginHorizontal: -16, marginTop: -16, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18, gap: 12, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  timer: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#DC2626", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  list: { padding: 16, paddingBottom: 110, gap: 0, backgroundColor: theme.background, flexGrow: 1 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  where: { flex: 1, gap: 1, minHeight: 44, justifyContent: "center" },
  profile: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  search: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#fff", borderRadius: 14, paddingHorizontal: 14, minHeight: 46,
    shadowColor: "#7A1F05", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  recent: { flex: 1, backgroundColor: theme.surface, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: "#EEEEF2" },
  recentPhoto: { width: "100%", height: 90 },
  againBtn: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, height: 40, borderRadius: 20, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.text, borderColor: theme.text },
  sep: { height: 1, backgroundColor: "#F0F0F3", marginLeft: 78 },
  empty: { alignItems: "center", gap: 8, paddingVertical: 32 },
});

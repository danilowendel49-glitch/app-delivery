import { CUSTOMER_SORTS, formatBRL, sortStoresForApp, storeOrderMode, type CustomerSort } from "@app/shared";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState, type ComponentProps } from "react";
import { Animated, FlatList, Platform, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BannerCarousel, type Banner } from "../../components/banner-carousel";
import { CityClosedCallout, HolidayCallout, useCityInfo, WhatsappGroupCallout } from "../../components/city-callouts";
import { Greeting, YearReviewCallout } from "../../components/home-delight";
import { PrizesCallout } from "../../components/prizes-callout";
import { RideShortcuts } from "../../components/ride-services";
import { NoticesBell } from "../../components/notices-bell";
import { WheelPopup } from "../../components/wheel-popup";
import { ActiveOrderBar } from "../../components/active-order-bar";
import { CartBar } from "../../components/cart-bar";
import { type StoreSummary } from "../../components/store-card";
import { HScroll } from "../../components/hscroll";
import { PagedRow } from "../../components/paged-row";
import { CategoryRail, DealCard, FeaturedStore, StorePicker, Pulse, type PickerTab, SectionTitle, StoreBigCard, StoreListSkeleton, Tap, useEndOfDayCountdown, type Deal } from "../../components/vitrine";
import { Icon, T } from "../../components/ui";
import { ADDRESS_SELECT, addressPoint, getChosenAddress, type Address } from "../../lib/address";
import { useCart } from "../../lib/cart";
import { useCity } from "../../lib/city";
import { reorderToCart } from "../../lib/reorder";
import { useSession } from "../../lib/session";
import { fetchStores } from "../../lib/stores";
import { supabase } from "../../lib/supabase";
import { useWide } from "../../lib/wide";
import { theme } from "../../theme";

type Segment = { id: string; name: string; icon: string | null };
type Recent = { id: string; number: number; stores: { name: string; cover_url: string | null } | null; order_items: { quantity: number; product_snapshot: { name?: string } }[] };
type Filter = "abertas" | "desconto" | "frete" | "cashback";

/** Início (protótipo 1-app-cliente/Main): segmentos, banners e lojas da cidade. */
export default function Inicio() {
  const { city } = useCity();
  const cityInfo = useCityInfo(city?.id);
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
  const [sort, setSort] = useState<CustomerSort>("padrao");
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  // Busca flutuante: aparece no alto quando o cliente rola a tela, para buscar sem voltar ao topo
  const [scrollY] = useState(() => new Animated.Value(0));
  const [refreshing, setRefreshing] = useState(false);
  // No computador: lojas em 3 colunas, menu em cima (sem a fileira do topo) e sacola no menu
  const wide = useWide();
  const cols = wide ? 3 : 1;

  useEffect(() => {
    if (!city) return;
    let active = true;
    const now = new Date().toISOString();
    // Ponto do endereço escolhido (marcado no mapa): ordena pelas lojas mais perto dele
    const point = session
      ? getChosenAddress(city.id).then(async (id) => {
        let q = supabase.from("addresses").select(ADDRESS_SELECT).eq("city_id", city.id);
        q = id ? q.eq("id", id) : q.order("created_at", { ascending: false });
        const { data } = await q.limit(1);
        const a = data?.[0] as Address | undefined;
        return a ? addressPoint(a) : null;
      })
      : Promise.resolve(null);
    Promise.all([
      point.then(fetchStores),
      supabase.from("segments").select("id, name, icon").order("position"),
      supabase.from("banners").select("id, image_url, title, subtitle, cta_label, store_id, coupon_code, starts_at, ends_at").order("position"),
      supabase.from("products").select("id, name, price_cents, original_price_cents, photo_url, store_id, stores!inner(name, status)")
        .not("original_price_cents", "is", null).eq("active", true).eq("stores.status", "ativa").limit(60),
      session ? supabase.from("favorite_stores").select("store_id") : Promise.resolve({ data: [] as { store_id: string }[] }),
      session
        ? supabase.from("orders").select("id, number, stores(name, cover_url), order_items(quantity, product_snapshot)")
          .eq("customer_id", session.user.id).eq("status", "entregue").order("created_at", { ascending: false }).limit(12)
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
      // Pedidos iguais (mesma loja, mesmos itens) aparecem uma vez só: mostra os 3 últimos diferentes
      const seen = new Set<string>();
      setRecent(((rc.data as Recent[] | null) ?? []).filter((o) => {
        const key = `${o.stores?.name}|${o.order_items.map((i) => `${i.quantity}x${i.product_snapshot?.name ?? ""}`).sort().join(",")}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 3));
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

  // Ordem da cidade (Gerenciar lojas) ou a que o cliente escolheu em "Ordenar por". Abertas sempre antes.
  const mode = storeOrderMode(cityInfo?.store_order_mode);
  const ordered = sortStoresForApp(stores ?? [], mode, sort);
  const hasDistance = (stores ?? []).some((st) => st.distanceM != null);
  // Em "Recomendadas", favoritas abertas sobem, sem mudar a ordem do resto
  const shown = ordered.filter((s) => !segment || (s.segmentIds ?? [s.segmentId]).includes(segment))
    .filter((s) => !filter || passes(filter, s))
    .map((s) => ({ ...s, favorite: favorites.has(s.id) }))
    .sort((a, b) => Number(b.open) - Number(a.open) || (sort === "padrao" ? Number(b.favorite) - Number(a.favorite) : 0));
  const usedSegments = segments.filter((sg) => stores?.some((s) => (s.segmentIds ?? [s.segmentId]).includes(sg.id)));

  // "Onde pedir agora": abertas primeiro, favoritas na frente, depois a ordem da cidade
  const ranked = sortStoresForApp(stores ?? [], mode).map((st) => ({ ...st, favorite: favorites.has(st.id) }))
    .sort((a, b) => Number(b.open) - Number(a.open) || Number(b.favorite) - Number(a.favorite));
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
        key={`cols-${cols}`}
        numColumns={cols}
        columnWrapperStyle={wide ? s.cols : undefined}
        data={stores ? shown : []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={[s.list, wide && s.listWide]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); setVersion((v) => v + 1); }} />}
        ListHeaderComponent={
          <View style={{ gap: 20 }}>
            {/* Topo: o banner ocupa o topo de ponta a ponta; endereço, busca e perfil ficam por cima dele */}
              <View style={[s.heroB, wide && s.heroWide]}>
                {banners.length > 0 && browsing ? <BannerCarousel banners={banners} hero /> : <View style={{ height: wide ? 0 : 64, backgroundColor: theme.inverse, borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }} />}
                {wide ? null : <View style={s.overlay} pointerEvents="box-none">
                  <View style={s.topRow}>
                    <Pressable onPress={() => router.push("/cidade")} style={[s.whereB, s.glass]} accessibilityRole="button" accessibilityLabel={`Cidade: ${city?.name ?? ""}. Trocar`}>
                      <Icon name="location" size={13} color="#fff" />
                      <T v="title" style={{ fontSize: 12, color: "#fff" }} lines={1}>{city ? `${city.name}, ${city.state}` : "…"}</T>
                      <Icon name="chevron-down" size={12} color="#fff" />
                    </Pressable>
                    <View style={{ flex: 1 }} />
                    <Pressable onPress={() => router.push("/buscar")} style={[s.iconBtn, s.glass]} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
                      <Icon name="search" size={17} color="#fff" />
                    </Pressable>
                    <NoticesBell style={[s.iconBtn, s.glass]} />
                    <Pressable onPress={() => router.push("/perfil")} style={[s.iconBtn, s.glass]} accessibilityRole="button" accessibilityLabel={session ? "Perfil" : "Entrar ou ver perfil"}>
                      <Icon name={session ? "person" : "person-outline"} size={17} color="#fff" />
                    </Pressable>
                  </View>
                </View>}
              </View>
            {browsing ? <Greeting /> : null}
            {browsing ? <RideShortcuts cityId={city?.id} /> : null}
            {usedSegments.length > 0 && <CategoryRail items={usedSegments} selected={segment} onSelect={setSegment} />}
            {browsing && stores && stores.length > 0 && <StorePicker tabs={pickerTabs} onSeeAll={(k) => setFilter(k as Filter)} />}
            {browsing ? <YearReviewCallout /> : null}
            <CityClosedCallout cityId={city?.id} />
            <HolidayCallout info={cityInfo} />
            <PrizesCallout />
            <WheelPopup />
            <WhatsappGroupCallout info={cityInfo} />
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
                <PagedRow label="Ofertas" items={deals} keyOf={(d) => d.id} perView={wide ? 4 : 2} render={(d) => <DealCard deal={d} />} />
              </View>
            )}
            {recent.length > 0 && browsing ? (
              <View style={{ gap: 12 }}>
                <SectionTitle title="Pedir de novo" />
                <PagedRow label="Pedir de novo" perView={wide ? 3 : 2} items={recent} keyOf={(o) => o.id} render={(o) => (
                    <Tap style={s.recent} onPress={() => void again(o)} disabled={againBusy === o.id} label={`Pedir de novo em ${o.stores?.name}`}>
                      {o.stores?.cover_url ? <Image source={o.stores.cover_url} style={s.recentPhoto} contentFit="cover" /> : <View style={[s.recentPhoto, { backgroundColor: theme.soft }]} />}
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
                <PagedRow label="Favoritas" perView={wide ? 4 : 2} items={favoriteStores} keyOf={(st) => st.id} render={(st) => <FeaturedStore store={st} />} />
              </View>
            ) : null}
            <View style={{ gap: 12 }}>
              <SectionTitle title={listTitle} hint={stores ? `${shown.length} ${shown.length === 1 ? "loja" : "lojas"}` : undefined} />
              <HScroll horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row", gap: 8 }} style={{ marginHorizontal: -16 }}>
                <View style={{ width: 8 }} />
                {([["abertas", "Abertas", "time-outline"], ["desconto", "Desconto", "pricetag-outline"], ["frete", "Frete grátis", "bicycle-outline"], ["cashback", "Cashback", "wallet-outline"]] as const)
                  .filter(([k]) => counts[k] > 0 || filter === k).map(([k, label, icon]) => (
                    <Chip key={k} label={label} icon={icon} on={filter === k} onPress={() => setFilter(filter === k ? null : k)} />
                  ))}
                <View style={{ width: 8 }} />
              </HScroll>
              {stores && stores.length > 1 ? (
                <HScroll showsHorizontalScrollIndicator={false} contentContainerStyle={s.sortRow} accessibilityRole="radiogroup" accessibilityLabel="Ordenar lojas por">
                  {CUSTOMER_SORTS.filter((o) => o.key !== "perto" || hasDistance).map((o) => (
                    <Pressable key={o.key} onPress={() => setSort(o.key)} style={[s.sortOpt, sort === o.key && s.sortOn]}
                      accessibilityRole="radio" accessibilityState={{ selected: sort === o.key }}>
                      <T v="small" style={{ fontWeight: "700", color: sort === o.key ? theme.accentText : theme.muted }}>{o.label}</T>
                    </Pressable>
                  ))}
                </HScroll>
              ) : null}
            </View>
          </View>
        }
        ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
        renderItem={({ item, index }) => (wide ? <View style={s.col}><StoreBigCard store={item} index={index} /></View> : <StoreBigCard store={item} index={index} />)}
        ListEmptyComponent={stores ? (
          <View style={s.empty}>
            <Icon name="storefront-outline" size={36} color={theme.muted} />
            <T v="title">{filter || segment ? "Nenhuma loja com esse filtro agora" : "Nenhuma loja por aqui ainda"}</T>
            {filter || segment ? <Pressable onPress={() => { setFilter(null); setSegment(null); }}><T v="accent">Ver todas as lojas</T></Pressable> : null}
          </View>
        ) : <StoreListSkeleton />}
      />
      {wide ? null : <FloatingSearch scrollY={scrollY} showAt={170} />}
      <ActiveOrderBar />
      {wide ? null : <CartBar />}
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

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  sortRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  sortOpt: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 999 },
  sortOn: { backgroundColor: theme.soft },
  floatWrap: { position: "absolute", top: 8, left: 16, right: 16 },
  floatSearch: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, borderRadius: 999, paddingLeft: 16, paddingRight: 6, minHeight: 50,
    borderWidth: 1, borderColor: theme.line, shadowColor: "#1B1B1F", shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  floatGo: { width: 38, height: 38, borderRadius: 19, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  heroB: { marginHorizontal: -16, marginTop: -16 },
  heroWide: { marginHorizontal: 0, marginTop: 0, borderRadius: 28, overflow: "hidden" },
  listWide: { padding: 24, paddingBottom: 60 },
  cols: { gap: 16 },
  col: { flex: 1, maxWidth: "33.33%" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, padding: 16, paddingTop: 12 },
  whereB: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 34, borderRadius: 17, paddingHorizontal: 10, maxWidth: "60%" },
  glass: { backgroundColor: "rgba(27,27,31,0.45)", borderWidth: 1, borderColor: "rgba(255,255,255,0.25)" },
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  timer: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#DC2626", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  list: { padding: 16, paddingBottom: 110, gap: 0, backgroundColor: theme.background, flexGrow: 1 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  recent: { flex: 1, backgroundColor: theme.surface, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: theme.line },
  recentPhoto: { width: "100%", height: 90 },
  againBtn: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 38, borderRadius: 19, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
  sep: { height: 1, backgroundColor: theme.line, marginLeft: 78 },
  empty: { alignItems: "center", gap: 8, paddingVertical: 32 },
});

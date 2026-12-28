import { CUSTOMER_SORTS, sortStoresForApp, storeOrderMode, type CustomerSort } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { Animated, FlatList, Platform, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { BannerCarousel, type Banner } from "../../components/banner-carousel";
import { CityClosedCallout, HolidayCallout, useCityInfo, WhatsappGroupCallout } from "../../components/city-callouts";
import { SurpriseCard, YearReviewCallout } from "../../components/home-delight";
import { AgainPager, DealStrip, HeadRow, SurpriseButton } from "../../components/home-clean";
import { PrizesButton, PrizesCallout } from "../../components/prizes-callout";
import { ServiceRow } from "../../components/ride-services";
import { NoticesBell } from "../../components/notices-bell";
import { ActiveOrderBar } from "../../components/active-order-bar";
import { CartBar } from "../../components/cart-bar";
import { type StoreSummary } from "../../components/store-card";
import { HScroll } from "../../components/hscroll";
import { PagedRow } from "../../components/paged-row";
import { CategoryRail, DealCard, Pulse, SectionTitle, StoreBigCard, StickyRail, StoreListSkeleton, StoreLogo, StoreRow, useEndOfDayCountdown, type Deal } from "../../components/vitrine";
import { Icon, T } from "../../components/ui";
import { ADDRESS_SELECT, addressPoint, getChosenAddress, type Address } from "../../lib/address";
import { useCart } from "../../lib/cart";
import { useCity } from "../../lib/city";
import { reorderToCart } from "../../lib/reorder";
import { useSession } from "../../lib/session";
import { fetchStores } from "../../lib/stores";
import { supabase } from "../../lib/supabase";
import { useWide } from "../../lib/wide";
import { theme, font, fonts, radius, fs } from "../../theme";

type Segment = { id: string; name: string; icon: string | null };
type Recent = { id: string; number: number; stores: { name: string; cover_url: string | null; logo_url: string | null } | null; order_items: { quantity: number; product_snapshot: { name?: string } }[] };
type Filter = "abertas" | "desconto" | "frete" | "cashback" | "favoritas";

/** Início (protótipo 1-app-cliente/Main): segmentos, banners e lojas da cidade. */
export default function Inicio() {
  const { city } = useCity();
  const cityInfo = useCityInfo(city?.id);
  const { session } = useSession();
  const { cart, add } = useCart();
  const [recent, setRecent] = useState<Recent[]>([]);
  const [filter, setFilter] = useState<Filter | null>(null);
  // No celular os filtros e a ordem ficam guardados no botão "Filtrar", para a lista de lojas aparecer mais cedo
  const [showFilters, setShowFilters] = useState(false);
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
  // Onde a faixa de segmentos começa na lista: dali para baixo ela fica presa no alto da tela
  const [segY, setSegY] = useState<number | null>(null);
  const listRef = useRef<FlatList>(null);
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
      supabase.from("segments").select("id, name, icon").eq("active", true).order("position"),
      supabase.from("banners").select("id, image_url, title, subtitle, cta_label, store_id, coupon_code, starts_at, ends_at").order("position"),
      supabase.from("products").select("id, name, price_cents, original_price_cents, photo_url, store_id, stores!inner(name, status)")
        .not("original_price_cents", "is", null).eq("active", true).eq("stores.status", "ativa").limit(60),
      session ? supabase.from("favorite_stores").select("store_id") : Promise.resolve({ data: [] as { store_id: string }[] }),
      session
        ? supabase.from("orders").select("id, number, stores(name, cover_url, logo_url), order_items(quantity, product_snapshot)")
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
    f === "abertas" ? st.open : f === "desconto" ? dealStores.has(st.id) : f === "frete" ? st.freeAboveCents != null || st.minFeeCents === 0 : f === "favoritas" ? favorites.has(st.id) : (st.cashbackBp ?? 0) > 0;
  const counts = { abertas: 0, desconto: 0, frete: 0, cashback: 0, favoritas: 0 };
  (stores ?? []).forEach((st) => (Object.keys(counts) as Filter[]).forEach((f) => { if (passes(f, st)) counts[f] += 1; }));

  const again = async (id: string) => {
    setAgainBusy(id);
    setAgainMsg(null);
    const r = await reorderToCart(id, cart, add);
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

  const listTitle = filter === "abertas" ? "Abertas agora" : filter === "desconto" ? "Com desconto" : filter === "frete" ? "Com frete grátis" : filter === "cashback" ? "Com cashback" : filter === "favoritas" ? "Suas favoritas"
    : segment ? segments.find((x) => x.id === segment)?.name ?? "Lojas" : "Todas as lojas";

  // Sem filtro, a lista começa pelas abertas (com o ponto verde) e as fechadas vêm depois, com o seu aviso
  const openCount = shown.filter((st) => st.open).length;
  const plain = !filter && !segment;
  const firstClosed = filter === "abertas" ? -1 : shown.findIndex((st) => !st.open);
  const phoneTitle = plain ? (openCount > 0 ? "Abertas agora" : "Lojas da cidade") : listTitle;
  const phoneHint = stores ? (plain && openCount > 0 ? `${openCount} ${openCount === 1 ? "loja" : "lojas"}` : `${shown.length} ${shown.length === 1 ? "loja" : "lojas"}`) : undefined;
  const activeFilters = (filter ? 1 : 0) + (sort !== "padrao" ? 1 : 0);
  const filterChips = ([["abertas", "Abertas", "time-outline"], ["frete", "Entrega grátis", "bicycle-outline"], ["desconto", "Desconto", "pricetag-outline"], ["cashback", "Cashback", "wallet-outline"], ["favoritas", "Favoritas", "heart-outline"]] as const)
    .filter(([k]) => counts[k] > 0 || filter === k);

  // Celular com banner: a foto vai até o topo da tela, por trás do relógio e da câmera, e a página sobe por cima dela em folha
  // (como na tela da loja). O texto do banner e os botões começam abaixo da área da câmera, medida pelo aparelho.
  const insets = useSafeAreaInsets();
  const sticky = !wide && usedSegments.length > 0;
  const inset = insets.top;
  const heroOn = !wide && banners.length > 0;
  const heroH = inset + 56 + 190;
  const [overHero, setOverHero] = useState(true);
  useEffect(() => {
    const limit = heroH - inset - 30;
    const id = scrollY.addListener(({ value }) => setOverHero((was) => (value < limit) === was ? was : value < limit));
    return () => scrollY.removeListener(id);
  }, [scrollY, heroH, inset]);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const topRow = (light: boolean) => (
    <View style={s.topRow}>
      <Pressable onPress={() => router.push("/cidade")} style={s.where} accessibilityRole="button" accessibilityLabel={`Cidade: ${city?.name ?? ""}. Trocar`}>
        <Icon name="location" size={20} color={light ? theme.onColor : theme.accentText} />
        <View style={{ flexShrink: 1 }}>
          <T v="small" style={[{ fontSize: font.xs }, light && { color: "rgba(255,255,255,0.85)" }]}>Você está em</T>
          <T v="title" style={[{ fontSize: font.base }, light && { color: theme.onColor }]} lines={1}>{city ? `${city.name}, ${city.state}` : "…"}</T>
        </View>
        <Icon name="chevron-down" size={16} color={light ? theme.onColor : theme.text} />
      </Pressable>
      <View style={{ flex: 1 }} />
      <PrizesButton style={s.iconBtn} />
      <NoticesBell style={s.iconBtn} color={theme.text} />
      <Pressable onPress={() => router.push("/perfil")} style={s.iconBtn} accessibilityRole="button" accessibilityLabel={session ? "Perfil" : "Entrar ou ver perfil"}>
        <Icon name={session ? "person" : "person-outline"} size={20} color={theme.text} />
      </Pressable>
    </View>
  );
  const searchBar = (
    <Pressable onPress={() => router.push("/buscar")} style={s.search} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
      <Icon name="search" size={20} color={theme.muted} />
      <T v="muted" style={{ fontSize: font.base, flex: 1 }} lines={1}>Buscar loja ou produto</T>
    </Pressable>
  );

  return (
    <SafeAreaView style={s.screen} edges={heroOn ? [] : ["top"]}>
      {heroOn && focused ? <StatusBar style={overHero ? "light" : theme.statusBar} /> : null}
      <AnimatedList
        ref={listRef as never}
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
          <View style={{ gap: 20, paddingBottom: 12 }}>
            {/* Topo: endereço, avisos e perfil numa linha; o banner fica sozinho logo abaixo, sem nada por cima */}
            <View style={{ gap: 12 }}>
              {heroOn ? (
                <View style={s.bnWrap}>
                  <BannerCarousel banners={banners} hero top={{ height: heroH, padTop: inset + 64, padBottom: 30, flat: true }} />
                  <View style={[s.bnRow, { top: inset + 6 }]}>{topRow(true)}</View>
                  <View style={s.bnSheet}>{searchBar}</View>
                </View>
              ) : wide ? null : topRow(false)}
              {banners.length > 0 && wide ? <View style={s.heroWide}><BannerCarousel banners={banners} hero /></View> : null}
            </View>
            <ServiceRow cityId={city?.id} />
            {wide || heroOn ? null : searchBar}
            <CityClosedCallout cityId={city?.id} />
            <HolidayCallout info={cityInfo} />
            {recent.length > 0 ? (wide ? (
              <View style={{ gap: 12 }}>
                <SectionTitle title="Pedir de novo" />
                <View style={s.card}>
                  {recent.map((o, i) => (
                    <View key={o.id} style={[s.again, i > 0 && s.rowLine]}>
                      <StoreLogo uri={o.stores?.logo_url ?? o.stores?.cover_url ?? null} name={o.stores?.name ?? ""} size={44} />
                      <View style={{ flex: 1, gap: 1 }}>
                        <T v="title" style={{ fontSize: font.base }} lines={1}>{o.stores?.name?.replace(/\s*\(teste\)$/, "")}</T>
                        <T v="small" lines={1}>{o.order_items.map((it) => `${it.quantity}× ${it.product_snapshot?.name ?? ""}`).join(", ")}</T>
                      </View>
                      <Pressable onPress={() => void again(o.id)} disabled={againBusy === o.id} style={({ pressed }) => [s.repeat, pressed && { opacity: 0.8 }]}
                        accessibilityRole="button" accessibilityLabel={`Repetir o pedido em ${o.stores?.name}`}>
                        <Icon name="refresh" size={16} color={theme.accentText} />
                        <T v="title" style={{ fontSize: font.sm, color: theme.accentText, fontFamily: fonts.heavy }}>{againBusy === o.id ? "Montando…" : "Repetir"}</T>
                      </Pressable>
                    </View>
                  ))}
                </View>
                {againMsg ? <T v="accent">{againMsg}</T> : null}
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <AgainPager busyId={againBusy} onRepeat={(id) => void again(id)}
                  orders={recent.map((o) => ({ id: o.id, storeName: o.stores?.name ?? null, logo: o.stores?.logo_url ?? o.stores?.cover_url ?? null,
                    items: o.order_items.map((it) => `${it.quantity}× ${it.product_snapshot?.name ?? ""}`).join(", ") }))} />
                {againMsg ? <T v="accent">{againMsg}</T> : null}
              </View>
            )) : null}
            {deals.length > 0 && (
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <T v="h2" style={{ fontSize: font.lg, letterSpacing: -0.2 }}>Ofertas relâmpago</T>
                  <Pulse>
                    <View style={s.timer} accessibilityLabel={`Termina em ${countdown}`}>
                      <Icon name="flash" size={13} color={theme.accentBright} />
                      <T v="title" style={{ color: theme.onColor, fontSize: font.xs, fontVariant: ["tabular-nums"] }}>Acaba em {countdown}</T>
                    </View>
                  </Pulse>
                </View>
                {wide ? <PagedRow label="Ofertas" items={deals} keyOf={(d) => d.id} perView={4} render={(d) => <DealCard deal={d} />} /> : <DealStrip deals={deals} />}
              </View>
            )}
            {wide ? <SurpriseCard /> : null}
            {wide ? <PrizesCallout /> : null}
            {wide ? <YearReviewCallout /> : null}
            {wide ? <WhatsappGroupCallout info={cityInfo} /> : null}
            {usedSegments.length > 0 ? (
              <View style={{ gap: 12 }} onLayout={(e) => setSegY(Math.round(e.nativeEvent.layout.y + 16))}>
                {wide ? <SectionTitle title="O que você quer hoje?" /> : <HeadRow title="O que você quer hoje?" right={<SurpriseButton />} />}
                <CategoryRail items={usedSegments} selected={segment} onSelect={setSegment} />
              </View>
            ) : wide ? null : <HeadRow title="Não sabe o que pedir?" right={<SurpriseButton />} />}
            <View style={{ gap: 12 }}>
              {wide ? <SectionTitle title={listTitle} hint={stores ? `${shown.length} ${shown.length === 1 ? "loja" : "lojas"}` : undefined} /> : (
                <View style={s.listHead}>
                  {phoneTitle === "Abertas agora" ? <View style={s.liveDot} /> : null}
                  <T v="h2" style={{ fontSize: font.lg, letterSpacing: -0.2, flexShrink: 1 }} lines={1}>{phoneTitle}</T>
                  {phoneHint ? <T v="small">{phoneHint}</T> : null}
                  <View style={{ flex: 1 }} />
                  {stores && stores.length > 1 ? (
                    <Pressable onPress={() => setShowFilters((v) => !v)} style={[s.filterBtn, (showFilters || activeFilters > 0) && s.filterBtnOn]}
                      accessibilityRole="button" accessibilityState={{ expanded: showFilters }}
                      accessibilityLabel={activeFilters > 0 ? `Filtrar e ordenar as lojas. ${activeFilters} em uso` : "Filtrar e ordenar as lojas"}>
                      <Icon name="options-outline" size={16} color={theme.text} />
                      <T v="title" style={{ fontSize: font.sm }}>Filtrar</T>
                      {activeFilters > 0 ? <View style={s.filterCount}><T v="title" style={{ color: theme.onColor, fontSize: font.xs, lineHeight: fs(14) }}>{activeFilters}</T></View> : null}
                    </Pressable>
                  ) : null}
                </View>
              )}
              {(wide || showFilters) && filterChips.length > 0 ? (
                <HScroll horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row", gap: 8 }} style={{ marginHorizontal: -16 }}>
                  <View style={{ width: 8 }} />
                  {filterChips.map(([k, label, icon]) => (
                    <Chip key={k} label={label} icon={icon} on={filter === k} onPress={() => setFilter(filter === k ? null : k)} />
                  ))}
                  <View style={{ width: 8 }} />
                </HScroll>
              ) : null}
              {(wide || showFilters) && stores && stores.length > 1 ? (
                <View style={s.sortRow} accessibilityRole="radiogroup" accessibilityLabel="Ordenar lojas por">
                  {CUSTOMER_SORTS.filter((o) => o.key !== "perto" || hasDistance).map((o) => (
                    <Pressable key={o.key} onPress={() => setSort(o.key)} style={[s.sortOpt, sort === o.key && s.sortOn]}
                      accessibilityRole="radio" accessibilityState={{ selected: sort === o.key }}>
                      <T v="small" lines={1} style={{ fontSize: font.xs, fontFamily: sort === o.key ? fonts.heavy : fonts.bold, color: sort === o.key ? theme.text : theme.muted }}>{o.label}</T>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        }
        ListFooterComponent={wide || !stores ? undefined : (
          <View style={{ gap: 12, paddingTop: 20 }}>
            <YearReviewCallout />
            <WhatsappGroupCallout info={cityInfo} />
          </View>
        )}
        ItemSeparatorComponent={wide ? () => <View style={{ height: 16 }} /> : undefined}
        renderItem={({ item, index }) => (wide ? <View style={s.col}><StoreBigCard store={item} index={index} /></View> : (
          // No celular: uma loja por linha baixa, todas dentro de um cartão só
          <View style={[s.storeLine, index === 0 && s.storeFirst, index === shown.length - 1 && s.storeLast, index > 0 && s.rowLine]}>
            {index === firstClosed && index > 0 ? <T v="small" style={s.closedLabel}>Fechadas agora</T> : null}
            <StoreRow store={item} index={index} />
          </View>
        ))}
        ListEmptyComponent={stores ? (
          <View style={s.empty}>
            <Icon name="storefront-outline" size={36} color={theme.muted} />
            <T v="title">{filter || segment ? "Nenhuma loja com esse filtro agora" : "Nenhuma loja por aqui ainda"}</T>
            {filter || segment ? <Pressable onPress={() => { setFilter(null); setSegment(null); }}><T v="accent">Ver todas as lojas</T></Pressable> : null}
          </View>
        ) : <StoreListSkeleton />}
      />
      {heroOn ? <Animated.View pointerEvents="none" style={[s.topCover, { height: inset, opacity: scrollY.interpolate({ inputRange: [heroH - inset - 60, heroH - inset - 20], outputRange: [0, 1], extrapolate: "clamp" }) }]} /> : null}
      {wide ? null : <FloatingSearch scrollY={scrollY} showAt={330} hideAt={sticky ? segY : null} top={(heroOn ? inset : 0) + 8} />}
      {sticky && segY != null ? (
        <StickyBar scrollY={scrollY} at={segY} top={heroOn ? inset : 0}>
          <StickyRail items={usedSegments} selected={segment} onSearch={() => router.push("/buscar")}
            onSelect={(id) => { setSegment(id); listRef.current?.scrollToOffset({ offset: segY, animated: false }); }} />
        </StickyBar>
      ) : null}
      <ActiveOrderBar />
      {wide ? null : <CartBar />}
    </SafeAreaView>
  );
}

function Chip({ label, on, onPress, icon }: { label: string; on: boolean; onPress: () => void; icon: ComponentProps<typeof Icon>["name"] }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Icon name={icon} size={15} color={on ? theme.onColor : theme.text} />
      <T v="title" style={{ fontSize: font.sm, color: on ? theme.onColor : theme.text }}>{label}</T>
      {on ? <Icon name="close" size={14} color={theme.onColor} /> : null}
    </Pressable>
  );
}

const AnimatedList = Animated.createAnimatedComponent(FlatList<StoreSummary & { favorite?: boolean }>);

/** Faixa que desce e fica presa no alto quando a lista chega em `at` (a faixa de segmentos). */
function StickyBar({ scrollY, at, top, children }: { scrollY: Animated.Value; at: number; top: number; children: React.ReactNode }) {
  const y = scrollY.interpolate({ inputRange: [at - 1, at], outputRange: [-120, 0], extrapolate: "clamp" });
  const opacity = scrollY.interpolate({ inputRange: [at - 1, at + 30], outputRange: [0, 1], extrapolate: "clamp" });
  return <Animated.View style={[s.stickyWrap, { top, opacity, transform: [{ translateY: y }] }]} pointerEvents="box-none">{children}</Animated.View>;
}

/** Busca que desce do alto, com sombra, depois que o topo some da tela. Some de novo quando a faixa de segmentos
 *  fica presa no alto (ela já tem a lupa). */
function FloatingSearch({ scrollY, showAt, hideAt, top }: { scrollY: Animated.Value; showAt: number; hideAt: number | null; top: number }) {
  // Com a faixa de segmentos perto do topo, a busca solta não chega a aparecer (a faixa já tem a lupa)
  const never = hideAt != null && hideAt < showAt + 140;
  const hide = hideAt;
  const y = hide == null
    ? scrollY.interpolate({ inputRange: [showAt, showAt + 60], outputRange: [-80, 0], extrapolate: "clamp" })
    : scrollY.interpolate({ inputRange: [showAt, showAt + 60, Math.max(showAt + 61, hide - 20), Math.max(showAt + 62, hide)], outputRange: [-80, 0, 0, -80], extrapolate: "clamp" });
  const opacity = hide == null
    ? scrollY.interpolate({ inputRange: [showAt, showAt + 40], outputRange: [0, 1], extrapolate: "clamp" })
    : scrollY.interpolate({ inputRange: [showAt, showAt + 40, Math.max(showAt + 41, hide - 30), Math.max(showAt + 42, hide)], outputRange: [0, 1, 1, 0], extrapolate: "clamp" });
  if (never) return null;
  return (
    <Animated.View style={[s.floatWrap, { top, opacity, transform: [{ translateY: y }] }]} pointerEvents="box-none">
      <Pressable onPress={() => router.push("/buscar")} style={s.floatSearch} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
        <Icon name="search" size={18} color={theme.accent} />
        <T v="muted" style={{ fontSize: font.md, flex: 1 }} lines={1}>Buscar pizza, lanche, açaí…</T>
        <View style={s.floatGo}><Icon name="arrow-forward" size={16} color={theme.onColor} /></View>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  list: { padding: 16, paddingBottom: 110, gap: 0, backgroundColor: theme.background, flexGrow: 1 },
  listWide: { padding: 24, paddingBottom: 60 },
  cols: { gap: 16 },
  col: { flex: 1, maxWidth: "33.33%" },
  heroWide: { borderRadius: radius.xl, overflow: "hidden" },
  topCover: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: theme.background },
  bnWrap: { marginHorizontal: -16, marginTop: -16 },
  bnRow: { position: "absolute", left: 16, right: 16 },
  bnSheet: { marginTop: -28, backgroundColor: theme.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: 16, paddingTop: 16 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  where: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, flexShrink: 1 },
  iconBtn: { width: 44, height: 44, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  search: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16, borderRadius: radius.lg, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: theme.line, overflow: "hidden" },
  rowLine: { borderTopWidth: 1, borderTopColor: theme.line },
  again: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  repeat: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: theme.tint },
  timer: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: theme.ink, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 6 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 40, borderRadius: radius.pill, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
  sortRow: { flexDirection: "row", gap: 4, padding: 4, borderRadius: radius.md, backgroundColor: theme.soft },
  sortOpt: { flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, paddingHorizontal: 4 },
  sortOn: { backgroundColor: theme.surface },
  listHead: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 },
  liveDot: { width: 14, height: 14, borderRadius: radius.pill, backgroundColor: theme.successStrong, borderWidth: 3, borderColor: theme.successLine },
  filterBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  filterBtnOn: { borderColor: theme.text },
  filterCount: { minWidth: 18, height: 18, borderRadius: radius.pill, paddingHorizontal: 4, backgroundColor: theme.accentDeep, alignItems: "center", justifyContent: "center" },
  closedLabel: { paddingTop: 12, fontFamily: fonts.bold },
  storeLine: { backgroundColor: theme.surface, paddingHorizontal: 14, borderLeftWidth: 1, borderRightWidth: 1, borderColor: theme.line },
  storeFirst: { borderTopWidth: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  storeLast: { borderBottomWidth: 1, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  stickyWrap: { position: "absolute", left: 0, right: 0 },
  floatWrap: { position: "absolute", top: 8, left: 16, right: 16 },
  floatSearch: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, borderRadius: radius.pill, paddingLeft: 16, paddingRight: 6, minHeight: 50,
    borderWidth: 1, borderColor: theme.line, shadowColor: theme.shadow, shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  floatGo: { width: 38, height: 38, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", gap: 8, paddingVertical: 32 },
});

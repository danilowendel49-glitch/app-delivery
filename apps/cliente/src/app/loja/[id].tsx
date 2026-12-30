import { APP_PAYMENT_METHODS, formatBRL, isCategoryAvailable, isStoreOpenNow, nextOpeningText, saleUnitSuffix, startingPriceCents, storeEtaText, type StoreHour } from "@app/shared";
import { Image } from "../../components/photo";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, SectionList, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CartBar } from "../../components/cart-bar";
import { Button, EmptyState, Icon, Loading, T } from "../../components/ui";
import { FadeIn, PromoEnd, StoreLogo, Tap } from "../../components/vitrine";
import { Ionicons } from "@expo/vector-icons";
import { useBusyExtra } from "../../lib/busy";
import { useOpenStates } from "../../lib/open-states";
import { useCity, type City } from "../../lib/city";
import { setActiveGroup, useActiveGroup } from "../../lib/group";
import { GROUPS_SELECT, toMenuGroups } from "../../lib/menu";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { getChosenAddress } from "../../lib/address";
import { CartPanel } from "../../components/cart-panel";
import { useWide } from "../../lib/wide";
import { theme, font, fonts, radius, fs } from "../../theme";
import { HScroll } from "../../components/hscroll";

type Product = {
  id: string; name: string; description: string | null; price_cents: number; original_price_cents: number | null; promo_ends_at: string | null; unit: string; available_from: string | null; available_to: string | null;
  photo_url: string | null; category_id: string | null; sold_out_until: string | null; stock: number | null; position: number;
  option_groups: Parameters<typeof toMenuGroups>[0];
};
type Store = {
  id: string; name: string; address: string | null; cover_url: string | null; logo_url: string | null; rating: number | null;
  prep_minutes: number; min_order_cents: number; is_open: boolean; payment_methods: string[]; accepts_delivery: boolean; accepts_pickup: boolean; accepts_scheduled: boolean; segments: { name: string } | null; store_hours: StoreHour[];
  menu_categories: { id: string; name: string; position: number; active: boolean; available_from: string | null; available_to: string | null; parent_id: string | null }[];
  products: Product[];
};

type Review = { id: string; store_rating: number; comment: string | null; store_reply: string | null; created_at: string };
type Tab = "produtos" | "avaliacoes" | "info";
const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const hhmm = (t: string) => t.slice(0, 5);
const dmy = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

/** Linha do cardápio: um produto (celular) ou dois lado a lado (computador). */
type Row = Product | Product[];
const AnimatedSectionList = Animated.createAnimatedComponent(SectionList<Row>);
const pairs = (list: Product[]) => list.reduce<Product[][]>((acc, p, i) => (i % 2 ? acc[acc.length - 1].push(p) : acc.push([p]), acc), []);

const soldOut = (p: Product) => (p.sold_out_until != null && new Date(p.sold_out_until) > new Date()) || p.stock === 0;

/** Tela da loja (protótipo 1-app-cliente/Loja): capa, informações e cardápio por categoria. */
export default function Loja() {
  const busy = useBusyExtra();
  const { id } = useLocalSearchParams<{ id: string }>();
  const serverOpen = useOpenStates(id ? [id] : []);
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [fee, setFee] = useState<number | null>(null);
  const [myFee, setMyFee] = useState<{ cents: number; hood: string } | null>(null);
  const [hoods, setHoods] = useState<{ name: string; delivery_fee_cents: number }[]>([]);
  const [tab, setTab] = useState<Tab>("produtos");
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const { session } = useSession();
  const { city, status: cityStatus, chooseCity } = useCity();
  // Loja de outra cidade (link compartilhado): para quem está logado, pergunta antes de trocar.
  const [otherCity, setOtherCity] = useState<City | null>(null);
  const [favorite, setFavorite] = useState(false);
  const group = useActiveGroup();
  const [groupBusy, setGroupBusy] = useState(false);
  const listRef = useRef<SectionList<Row>>(null);
  const wide = useWide();
  const [heart] = useState(() => new Animated.Value(1));
  const [scrollY] = useState(() => new Animated.Value(0));
  // O topo que aparece ao rolar fica invisível no começo; sem isto ele tampava o coração e o voltar da capa.
  const [barOn, setBarOn] = useState(false);
  const [tabX] = useState(() => new Animated.Value(0));
  const [tabsW, setTabsW] = useState(0);
  const TABS = ["produtos", "avaliacoes", "info"] as const;
  useEffect(() => {
    Animated.spring(tabX, { toValue: TABS.indexOf(tab) * (tabsW / 3), friction: 9, tension: 90, useNativeDriver: Platform.OS !== "web" }).start();
  }, [tab, tabsW, tabX]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Espera saber a cidade: sem ela o banco não mostra loja nenhuma.
    if (cityStatus === "loading") return;
    supabase.from("stores")
      .select(`id, name, address, cover_url, logo_url, rating, prep_minutes, min_order_cents, is_open, payment_methods, accepts_delivery, accepts_pickup, accepts_scheduled, segments(name),
        store_hours(weekday, opens_at, closes_at), menu_categories(id, name, position, active, available_from, available_to, parent_id),
        products(id, name, description, price_cents, original_price_cents, promo_ends_at, photo_url, category_id, sold_out_until, stock, position, unit, available_from, available_to, ${GROUPS_SELECT})`)
      .eq("id", id).maybeSingle()
      .then(async ({ data }) => {
        if (data) return setStore(data as unknown as Store);
        // Não achou na cidade atual: o link pode ser de outra cidade, ou o visitante ainda não escolheu.
        const { data: where } = await supabase.rpc("store_link_city", { store: id });
        const found = where?.[0];
        if (!found || found.id === city?.id) return setStore(null);
        if (!session) return void chooseCity(found).catch(() => setStore(null)); // a troca da cidade busca a loja de novo
        setOtherCity(found);
        setStore(null);
      });
    if (session) supabase.from("favorite_stores").select("store_id").eq("store_id", id).maybeSingle().then(({ data }) => setFavorite(!!data));
    supabase.from("neighborhoods").select("name, delivery_fee_cents").order("name").then(({ data }) => {
      setHoods(data ?? []);
      setFee(data?.length ? Math.min(...data.map((n) => n.delivery_fee_cents)) : null);
    });
    // Quem já tem endereço vê a taxa do bairro dele (a mesma que o pagamento cobra), e não a do bairro mais barato.
    if (session && city?.id) {
      const cityId = city.id;
      void getChosenAddress(cityId).then(async (chosen) => {
        let q = supabase.from("addresses").select("neighborhoods(name, delivery_fee_cents)").eq("city_id", cityId);
        q = chosen ? q.eq("id", chosen) : q.order("created_at", { ascending: false });
        const [{ data: rows }, { data: extra }] = await Promise.all([q.limit(1), supabase.rpc("delivery_surcharge_now", { city: cityId })]);
        const hood = (rows?.[0] as { neighborhoods: { name: string; delivery_fee_cents: number } | null } | undefined)?.neighborhoods;
        setMyFee(hood ? { cents: hood.delivery_fee_cents + (typeof extra === "number" ? extra : 0), hood: hood.name } : null);
      });
    }
  }, [id, session, cityStatus, city?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tab !== "avaliacoes" || reviews) return;
    void supabase.rpc("store_reviews", { store: id }).then(({ data }) => setReviews((data as Review[] | null) ?? []));
  }, [tab, reviews, id]);

  const toggleFavorite = () => {
    if (!session) return router.push({ pathname: "/entrar", params: { next: `/loja/${id}` } });
    void supabase.rpc("toggle_favorite_store", { store: id }).then(({ data, error }) => {
      if (!error) {
        setFavorite(data === true);
        // Coração "estoura" ao favoritar
        if (data === true) {
          heart.setValue(0.6);
          Animated.spring(heart, { toValue: 1, friction: 3, tension: 200, useNativeDriver: Platform.OS !== "web" }).start();
        }
      }
      else if (error.message.includes("login")) router.push("/entrar");
    });
  };

  const sections = useMemo(() => {
    if (!store) return [];
    type Cat = Store["menu_categories"][number];
    const shown = (c: Cat) => c.active && isCategoryAvailable(c.available_from, c.available_to);
    const all = [...store.menu_categories].sort((a, b) => a.position - b.position);
    // Subcategoria vem logo depois da principal, com o nome das duas. Se a principal está escondida, a subcategoria também some.
    const tops = all.filter((c) => !all.some((x) => x.id === c.parent_id));
    const cats = tops.filter(shown).flatMap((t) => [{ ...t, title: t.name }, ...all.filter((c) => c.parent_id === t.id && shown(c)).map((c) => ({ ...c, title: `${t.name} · ${c.name}` }))]);
    // Produto com horário próprio (ex.: café da manhã) só aparece na hora em que é vendido
    const byCat = (cid: string | null) => store.products.filter((p) => p.category_id === cid && isCategoryAvailable(p.available_from, p.available_to)).sort((a, b) => a.position - b.position);
    const out = cats.map((c) => ({ key: c.id, title: c.title, data: byCat(c.id) }));
    const loose = byCat(null);
    if (loose.length) out.push({ key: "outros", title: "Outros", data: loose });
    return out.filter((s) => s.data.length > 0);
  }, [store]);

  // Pedido em grupo: abre o grupo nesta loja (ou volta para o que já está aberto) e mostra a tela do grupo
  const startGroup = () => {
    if (!session) return router.push({ pathname: "/entrar", params: { next: `/loja/${id}` } });
    if (group && group.storeId === id) return router.push({ pathname: "/grupo/[id]", params: { id: group.id } });
    setGroupBusy(true);
    void supabase.rpc("group_order_create", { store: id }).then(({ data, error }) => {
      setGroupBusy(false);
      if (error || !data) return;
      setActiveGroup({ id: data as string, storeId: id, hostName: "você", isHost: true });
      router.push({ pathname: "/grupo/[id]", params: { id: data as string } });
    });
  };

  if (store === undefined) return <Loading />;
  if (store === null) {
    return (
      <SafeAreaView style={{ flex: 1, padding: 20, gap: 12 }}>
        {otherCity ? (
          <>
            <T v="h2">Esta loja fica em {otherCity.name} - {otherCity.state}.</T>
            <T v="muted">Você está vendo as lojas de {city?.name ?? "outra cidade"}. Quer trocar para {otherCity.name}?</T>
            <Button label={`Trocar para ${otherCity.name}`} onPress={() => { setOtherCity(null); setStore(undefined); void chooseCity(otherCity); }} />
          </>
        ) : (
          <EmptyState icon="storefront-outline" title="Não achamos esta loja" text="Ela pode ter saído do app ou estar fechada para pedidos."
            action="Ver as outras lojas" onAction={() => router.replace("/")} />
        )}
        {otherCity ? <Button secondary label="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} /> : null}
      </SafeAreaView>
    );
  }

  const open = serverOpen?.get(store.id) ?? isStoreOpenNow(store.store_hours, store.is_open);

  const rows: { key: string; title: string; data: Row[] }[] = wide ? sections.map((sec) => ({ ...sec, data: pairs(sec.data) })) : sections;

  return (
    <View style={[{ flex: 1, backgroundColor: theme.background }, wide && s.wideWrap]}>
      <View style={wide ? s.wideMenu : { flex: 1 }}>
      <AnimatedSectionList
        ref={listRef}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: Platform.OS !== "web",
          listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => { const on = e.nativeEvent.contentOffset.y > 150; setBarOn((was) => (was === on ? was : on)); } })}
        scrollEventThrottle={16}
        sections={tab === "produtos" ? rows : []}
        keyExtractor={(r) => (Array.isArray(r) ? r.map((p) => p.id).join("+") : r.id)}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 110 }}
        ListHeaderComponent={
          <View>
            <View>
              <Animated.View style={{ overflow: "hidden", transform: [{ translateY: scrollY.interpolate({ inputRange: [-200, 0, 200], outputRange: [-100, 0, 80], extrapolate: "clamp" }) },
                { scale: scrollY.interpolate({ inputRange: [-200, 0], outputRange: [1.6, 1], extrapolate: "clamp" }) }] }}>
                {store.cover_url ? <Image source={store.cover_url} style={[s.cover, wide && s.coverWide]} contentFit="cover" transition={200} /> : <View style={[s.cover, wide && s.coverWide, { backgroundColor: theme.tintStrong }]} />}
              </Animated.View>
              <SafeAreaView edges={["top"]} style={s.back}>
                <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={s.round} accessibilityLabel="Voltar">
                  <Icon name="arrow-back" size={22} />
                </Pressable>
              </SafeAreaView>
              <SafeAreaView edges={["top"]} style={s.fav}>
                <Pressable onPress={toggleFavorite} style={s.round} accessibilityRole="button" accessibilityState={{ selected: favorite }}
                  accessibilityLabel={favorite ? "Tirar dos favoritos" : "Guardar nos favoritos"}>
                  <Animated.View style={{ transform: [{ scale: heart }] }}>
                    <Icon name={favorite ? "heart" : "heart-outline"} color={favorite ? theme.accent : theme.text} />
                  </Animated.View>
                </Pressable>
              </SafeAreaView>
            </View>
            <View style={s.head}>
              <View style={s.logoWrap}><StoreLogo uri={store.logo_url} name={store.name} size={72} /></View>
              <View style={{ gap: 4 }}>
                <T v="h1" lines={2}>{store.name.replace(/\s*\(teste\)$/, "")}</T>
                <T v="small">{[store.segments?.name, store.address].filter(Boolean).join(" · ")}</T>
              </View>
              <View style={s.stats}>
                <Pill icon="ellipse" iconColor={open ? theme.successStrong : theme.muted} text={open ? "Aberta agora" : nextOpeningText(store.store_hours) ?? "Fechada"} strong />
                {store.rating ? <Pill icon="star" iconColor={theme.star} text={store.rating.toFixed(1).replace(".", ",")} strong /> : null}
                <Pill icon="time-outline" text={storeEtaText(store.prep_minutes, busy)} />
                {myFee ? <Pill icon="bicycle-outline" text={`${myFee.cents === 0 ? "Entrega grátis" : `Entrega ${formatBRL(myFee.cents)}`} · ${myFee.hood}`} />
                  : fee != null ? <Pill icon="bicycle-outline" text={fee === 0 ? "Entrega grátis" : hoods.some((h) => h.delivery_fee_cents !== fee) ? `Entrega a partir de ${formatBRL(fee)}` : `Entrega ${formatBRL(fee)}`} /> : null}
              </View>
              {store.min_order_cents > 0 && <T v="small">Pedido mínimo {formatBRL(store.min_order_cents)}</T>}
              <Pressable onPress={startGroup} disabled={groupBusy} accessibilityRole="button" style={s.group}
                accessibilityLabel={group && group.storeId === id ? "Ver o pedido em grupo" : "Pedir em grupo"}>
                <Icon name="people-outline" size={18} color={theme.accent} />
                <T v="small" style={{ flex: 1, color: theme.text }}>
                  {group && group.storeId === id
                    ? (group.isHost ? "Você está com um pedido em grupo aberto aqui. Toque para ver." : `Você está escolhendo para o grupo de ${group.hostName}. Toque para ver.`)
                    : "Pedir em grupo: mande o link, cada um escolhe o seu e você paga tudo."}
                </T>
                <Icon name="chevron-forward" size={16} color={theme.muted} />
              </Pressable>
              {!open && <View style={s.notice}><Icon name="calendar-outline" size={16} color={theme.accent} /><T v="small" style={{ flex: 1, color: theme.text }}>{store.accepts_scheduled ? "A loja está fechada agora. Você pode agendar o pedido para quando ela abrir." : "A loja está fechada agora e não aceita pedido agendado."}</T></View>}
            </View>
            <View style={s.storeTabs} accessibilityRole="tablist" onLayout={(e) => setTabsW(e.nativeEvent.layout.width)}>
              {([["produtos", "Produtos"], ["avaliacoes", "Avaliações"], ["info", "Informações"]] as const).map(([k, label]) => (
                <Pressable key={k} onPress={() => setTab(k)} style={s.storeTab} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
                  <T v="title" style={{ fontSize: font.base, color: tab === k ? theme.accentText : theme.muted }}>{label}</T>
                </Pressable>
              ))}
              {tabsW > 0 && <Animated.View style={[s.tabLine, { width: tabsW / 3, transform: [{ translateX: tabX }] }]} />}
            </View>
            {tab === "produtos" && sections.length > 1 && (
              <HScroll contentContainerStyle={s.tabs} style={{ backgroundColor: theme.surface }}>
                {sections.map((sec, i) => (
                  <Pressable key={sec.key} style={s.tab} onPress={() => listRef.current?.scrollToLocation({ sectionIndex: i, itemIndex: 0, viewOffset: 60 })}>
                    <T v="title" style={{ fontSize: font.sm }}>{sec.title}</T>
                  </Pressable>
                ))}
              </HScroll>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => <T v="h2" style={s.sectionTitle}>{section.title}</T>}
        renderItem={({ item }) => (Array.isArray(item)
          ? <View style={s.pair}>{item.map((p) => <View key={p.id} style={{ flex: 1 }}><ProductRow p={p} card /></View>)}{item.length === 1 ? <View style={{ flex: 1 }} /> : null}</View>
          : <ProductRow p={item} />)}
        ListEmptyComponent={tab === "produtos" ? <T v="muted" style={{ padding: 16 }}>O cardápio desta loja ainda está vazio.</T> : undefined}
        ListFooterComponent={tab === "avaliacoes" ? <Reviews reviews={reviews} rating={store.rating} />
          : tab === "info" ? <Info store={store} hoods={hoods} /> : undefined}
        onScrollToIndexFailed={() => undefined}
      />
      {/* Topo que aparece ao rolar: nome da loja sempre à vista, como nos apps grandes */}
      <Animated.View pointerEvents={barOn ? "box-none" : "none"} style={[s.bar, { opacity: scrollY.interpolate({ inputRange: [130, 190], outputRange: [0, 1], extrapolate: "clamp" }),
        transform: [{ translateY: scrollY.interpolate({ inputRange: [130, 190], outputRange: [-12, 0], extrapolate: "clamp" }) }] }]}>
        <SafeAreaView edges={["top"]} style={s.barInner}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={s.barBtn} accessibilityLabel="Voltar">
            <Icon name="arrow-back" size={22} />
          </Pressable>
          <StoreLogo uri={store.logo_url} name={store.name} size={32} />
          <T v="title" lines={1} style={{ flex: 1, fontSize: font.base }}>{store.name.replace(/\s*\(teste\)$/, "")}</T>
          {store.rating ? <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Ionicons name="star" size={13} color={theme.star} /><T v="title" style={{ fontSize: font.sm }}>{store.rating.toFixed(1).replace(".", ",")}</T></View> : null}
        </SafeAreaView>
      </Animated.View>
      </View>
      {wide ? <View style={s.wideCart}><CartPanel storeId={store.id} minOrderCents={store.min_order_cents} storeName={store.name.replace(/\s*\(teste\)$/, "")} /></View> : <CartBar storeId={store.id} />}
    </View>
  );
}

function ProductRow({ p, card }: { p: Product; card?: boolean }) {
  const off = soldOut(p);
  const from = startingPriceCents({ priceCents: p.price_cents, groups: toMenuGroups(p.option_groups) });
  const discount = p.original_price_cents && p.original_price_cents > from ? Math.round((1 - from / p.original_price_cents) * 100) : 0;
  return (
    <FadeIn>
      <Tap role="link" label={p.name} onPress={() => router.push({ pathname: "/produto/[id]", params: { id: p.id } })} disabled={off} style={[s.product, card && s.productCard, off && { opacity: 0.5 }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <T v="title" style={{ fontSize: font.base }}>{p.name}</T>
          {p.description ? <T v="small" lines={2} style={{ lineHeight: fs(17) }}>{p.description}</T> : null}
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 4, flexWrap: "wrap" }}>
            <T v="price" style={discount > 0 ? { color: theme.success } : undefined}>{from !== p.price_cents ? `a partir de ${formatBRL(from)}` : `${formatBRL(from)}${saleUnitSuffix(p.unit)}`}</T>
            {p.original_price_cents && p.original_price_cents > from ? (
              <T v="small" style={{ textDecorationLine: "line-through" }}>{formatBRL(p.original_price_cents)}</T>
            ) : null}
            {discount > 0 && <View style={s.badge}><T v="small" style={{ color: theme.success, fontFamily: fonts.bold }}>-{discount}%</T></View>}
          </View>
          {discount > 0 ? <PromoEnd endsAt={p.promo_ends_at} /> : null}
          {off && <T v="small" style={{ fontFamily: fonts.bold }}>Esgotado hoje</T>}
        </View>
        {p.photo_url
          ? <Image source={p.photo_url} style={s.photo} contentFit="cover" transition={150} />
          : <View style={[s.photo, s.noPhoto]}><Ionicons name="restaurant-outline" size={26} color={theme.control} /></View>}
      </Tap>
    </FadeIn>
  );
}

function Reviews({ reviews, rating }: { reviews: Review[] | null; rating: number | null }) {
  if (!reviews) return <T v="muted" style={{ padding: 16 }}>Carregando avaliações…</T>;
  return (
    <View style={{ paddingHorizontal: 16, gap: 10, paddingTop: 12 }}>
      {rating ? <T v="h2">★ {rating.toFixed(1).replace(".", ",")} de 5</T> : null}
      {reviews.length === 0 ? <T v="muted">Esta loja ainda não tem avaliações.</T> : null}
      {reviews.map((r) => (
        <View key={r.id} style={s.box}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <T v="title" style={{ color: theme.warn }} >{"★".repeat(r.store_rating)}{"☆".repeat(5 - r.store_rating)}</T>
            <T v="small">{dmy.format(new Date(r.created_at))}</T>
          </View>
          {r.comment ? <T v="body" style={{ fontSize: font.base }}>{r.comment}</T> : null}
          {r.store_reply ? <View style={s.reply}><T v="small" style={{ fontFamily: fonts.bold }}>Resposta da loja</T><T v="body">{r.store_reply}</T></View> : null}
        </View>
      ))}
    </View>
  );
}

function Info({ store, hoods }: { store: Store; hoods: { name: string; delivery_fee_cents: number }[] }) {
  const byDay = WEEKDAYS.map((name, d) => ({
    name,
    times: store.store_hours.filter((h) => h.weekday === d).sort((a, b) => a.opens_at.localeCompare(b.opens_at))
      .map((h) => (hhmm(h.opens_at) === "00:00" && hhmm(h.closes_at) === "00:00" ? "24 horas" : `${hhmm(h.opens_at)} às ${hhmm(h.closes_at)}`)),
  }));
  return (
    <View style={{ paddingHorizontal: 16, gap: 10, paddingTop: 12 }}>
      <View style={s.box}>
        <T v="h2">Horário</T>
        {byDay.map((d) => (
          <View key={d.name} style={s.infoRow}>
            <T v="body" style={{ fontSize: font.base }}>{d.name}</T>
            <T v="body" style={{ fontSize: font.base, color: d.times.length ? theme.text : theme.muted }}>{d.times.length ? d.times.join(" e ") : "Fechada"}</T>
          </View>
        ))}
      </View>
      {store.address ? (
        <View style={s.box}>
          <T v="h2">Endereço</T>
          <T v="body" style={{ fontSize: font.base }}>{store.address}</T>
        </View>
      ) : null}
      <View style={s.box}>
        <T v="h2">Formas de pagamento</T>
        {APP_PAYMENT_METHODS.filter(([k]) => store.payment_methods.includes(k)).map(([k, label]) => (
          <T key={k} v="body" style={{ fontSize: font.base }}>{label}</T>
        ))}
        <T v="muted">{store.accepts_delivery && store.accepts_pickup ? "Entrega e retirada no balcão" : store.accepts_delivery ? "Só entrega" : "Só retirada no balcão"}</T>
        {store.min_order_cents > 0 ? <T v="muted">Pedido mínimo: {formatBRL(store.min_order_cents)}</T> : null}
      </View>
      {hoods.length ? (
        <View style={s.box}>
          <T v="h2">Bairros atendidos</T>
          {hoods.map((h) => (
            <View key={h.name} style={s.infoRow}>
              <T v="body" style={{ fontSize: font.base, flex: 1 }}>{h.name}</T>
              <T v="body" style={{ fontSize: font.base }}>{h.delivery_fee_cents === 0 ? "Grátis" : formatBRL(h.delivery_fee_cents)}</T>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Pill({ icon, iconColor, text, strong }: { icon: React.ComponentProps<typeof Ionicons>["name"]; iconColor?: string; text: string; strong?: boolean }) {
  return (
    <View style={s.pill}>
      <Ionicons name={icon} size={icon === "ellipse" ? 9 : 14} color={iconColor ?? theme.muted} />
      <T v="small" style={{ color: theme.text, fontFamily: strong ? fonts.bold : fonts.regular }}>{text}</T>
    </View>
  );
}

const s = StyleSheet.create({
  cover: { width: "100%", height: 220 },
  coverWide: { height: 260 },
  wideWrap: { flexDirection: "row", gap: 24, paddingHorizontal: 24, paddingTop: 20 },
  wideMenu: { flex: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: "hidden", backgroundColor: theme.surface },
  wideCart: { width: 360, paddingBottom: 20 },
  pair: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 6, backgroundColor: theme.surface },
  productCard: { flex: 1, borderWidth: 1, borderColor: theme.line, borderRadius: radius.lg, minHeight: 132 },
  bar: { position: "absolute", left: 0, right: 0, top: 0, backgroundColor: theme.surface, borderBottomWidth: 1, borderBottomColor: theme.line },
  barInner: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingBottom: 8, paddingTop: 8 },
  barBtn: { width: 40, height: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  back: { position: "absolute", left: 12, top: 4 },
  fav: { position: "absolute", right: 12, top: 4 },
  round: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.dark ? "rgba(28,29,34,0.9)" : "rgba(255,255,255,0.95)", alignItems: "center", justifyContent: "center", marginTop: 8 },
  head: { backgroundColor: theme.surface, marginTop: -22, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 16, paddingTop: 52, gap: 12 },
  logoWrap: { position: "absolute", top: -38, left: 16, padding: 3, borderRadius: radius.xl, backgroundColor: theme.surface },
  pill: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: theme.background, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 6 },
  notice: { flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: theme.tint, borderRadius: radius.md, padding: 10 },
  group: { flexDirection: "row", gap: 8, alignItems: "center", borderWidth: 1, borderColor: theme.line, borderRadius: radius.md, padding: 10, minHeight: 44 },
  logo: { width: 56, height: 56, borderRadius: radius.md },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  storeTabs: { flexDirection: "row", backgroundColor: theme.surface, borderBottomWidth: 1, borderBottomColor: theme.border },
  storeTab: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" },
  tabLine: { position: "absolute", left: 0, bottom: -1, height: 3, borderRadius: radius.pill, backgroundColor: theme.accent },
  box: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 8 },
  reply: { backgroundColor: theme.soft, borderRadius: radius.md, padding: 10, gap: 2 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", gap: 8, minHeight: 28, alignItems: "center" },
  tabs: { gap: 8, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.surface },
  tab: { paddingHorizontal: 14, height: 40, borderRadius: radius.pill, backgroundColor: theme.background, justifyContent: "center" },
  sectionTitle: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8, backgroundColor: theme.surface },
  product: { flexDirection: "row", gap: 14, backgroundColor: theme.surface, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: theme.line },
  photo: { width: 104, height: 104, borderRadius: radius.md },
  noPhoto: { backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  badge: { backgroundColor: theme.successSoft, borderRadius: radius.xs, paddingHorizontal: 6, paddingVertical: 1 },
});

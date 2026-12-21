import { formatBRL, isCategoryAvailable, isStoreOpenNow, nextOpeningText, startingPriceCents, type StoreHour } from "@app/shared";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, SectionList, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CartBar } from "../../components/cart-bar";
import { Icon, Loading, Placeholder, T } from "../../components/ui";
import { GROUPS_SELECT, toMenuGroups } from "../../lib/menu";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Product = {
  id: string; name: string; description: string | null; price_cents: number; original_price_cents: number | null;
  photo_url: string | null; category_id: string | null; sold_out_until: string | null; stock: number | null; position: number;
  option_groups: Parameters<typeof toMenuGroups>[0];
};
type Store = {
  id: string; name: string; address: string | null; cover_url: string | null; logo_url: string | null; rating: number | null;
  prep_minutes: number; min_order_cents: number; is_open: boolean; segments: { name: string } | null; store_hours: StoreHour[];
  menu_categories: { id: string; name: string; position: number; active: boolean; available_from: string | null; available_to: string | null }[];
  products: Product[];
};

type Review = { id: string; store_rating: number; comment: string | null; store_reply: string | null; created_at: string };
type Tab = "produtos" | "avaliacoes" | "info";
const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const hhmm = (t: string) => t.slice(0, 5);
const dmy = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

const soldOut = (p: Product) => (p.sold_out_until != null && new Date(p.sold_out_until) > new Date()) || p.stock === 0;

/** Tela da loja (protótipo 1-app-cliente/Loja): capa, informações e cardápio por categoria. */
export default function Loja() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [fee, setFee] = useState<number | null>(null);
  const [hoods, setHoods] = useState<{ name: string; delivery_fee_cents: number }[]>([]);
  const [tab, setTab] = useState<Tab>("produtos");
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const { session } = useSession();
  const [favorite, setFavorite] = useState(false);
  const listRef = useRef<SectionList<Product>>(null);

  useEffect(() => {
    supabase.from("stores")
      .select(`id, name, address, cover_url, logo_url, rating, prep_minutes, min_order_cents, is_open, segments(name),
        store_hours(weekday, opens_at, closes_at), menu_categories(id, name, position, active, available_from, available_to),
        products(id, name, description, price_cents, original_price_cents, photo_url, category_id, sold_out_until, stock, position, ${GROUPS_SELECT})`)
      .eq("id", id).maybeSingle()
      .then(({ data }) => setStore(data as Store | null));
    if (session) supabase.from("favorite_stores").select("store_id").eq("store_id", id).maybeSingle().then(({ data }) => setFavorite(!!data));
    supabase.from("neighborhoods").select("name, delivery_fee_cents").order("name").then(({ data }) => {
      setHoods(data ?? []);
      setFee(data?.length ? Math.min(...data.map((n) => n.delivery_fee_cents)) : null);
    });
  }, [id, session]);

  useEffect(() => {
    if (tab !== "avaliacoes" || reviews) return;
    void supabase.rpc("store_reviews", { store: id }).then(({ data }) => setReviews((data as Review[] | null) ?? []));
  }, [tab, reviews, id]);

  const toggleFavorite = () => {
    if (!session) return router.push({ pathname: "/entrar", params: { next: `/loja/${id}` } });
    void supabase.rpc("toggle_favorite_store", { store: id }).then(({ data, error }) => {
      if (!error) setFavorite(data === true);
      else if (error.message.includes("login")) router.push("/entrar");
    });
  };

  const sections = useMemo(() => {
    if (!store) return [];
    const cats = store.menu_categories.filter((c) => c.active && isCategoryAvailable(c.available_from, c.available_to))
      .sort((a, b) => a.position - b.position);
    const byCat = (cid: string | null) => store.products.filter((p) => p.category_id === cid).sort((a, b) => a.position - b.position);
    const out = cats.map((c) => ({ key: c.id, title: c.name, data: byCat(c.id) }));
    const loose = byCat(null);
    if (loose.length) out.push({ key: "outros", title: "Outros", data: loose });
    return out.filter((s) => s.data.length > 0);
  }, [store]);

  if (store === undefined) return <Loading />;
  if (store === null) {
    return (
      <SafeAreaView style={{ flex: 1, padding: 20, gap: 12 }}>
        <T v="h2">Loja não encontrada na sua cidade.</T>
        <Pressable onPress={() => router.back()}><T v="accent">Voltar</T></Pressable>
      </SafeAreaView>
    );
  }

  const open = isStoreOpenNow(store.store_hours, store.is_open);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <SectionList
        ref={listRef}
        sections={tab === "produtos" ? sections : []}
        keyExtractor={(p) => p.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 110 }}
        ListHeaderComponent={
          <View>
            <View>
              {store.cover_url ? <Image source={store.cover_url} style={s.cover} contentFit="cover" /> : <Placeholder label="Foto de capa da loja" style={s.cover} />}
              <SafeAreaView edges={["top"]} style={s.back}>
                <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={s.round} accessibilityLabel="Voltar">
                  <Icon name="chevron-back" />
                </Pressable>
              </SafeAreaView>
              <SafeAreaView edges={["top"]} style={s.fav}>
                <Pressable onPress={toggleFavorite} style={s.round} accessibilityRole="button" accessibilityState={{ selected: favorite }}
                  accessibilityLabel={favorite ? "Tirar dos favoritos" : "Guardar nos favoritos"}>
                  <Icon name={favorite ? "heart" : "heart-outline"} color={favorite ? theme.accent : theme.text} />
                </Pressable>
              </SafeAreaView>
            </View>
            <View style={s.head}>
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                {store.logo_url ? <Image source={store.logo_url} style={s.logo} /> : <Placeholder label="Logo" style={s.logo} />}
                <View style={{ flex: 1 }}>
                  <T v="h1" lines={2}>{store.name}</T>
                  <T v="small">{[store.segments?.name, store.address].filter(Boolean).join(" · ")}</T>
                </View>
              </View>
              <View style={s.stats}>
                <Stat top={open ? "Aberta" : nextOpeningText(store.store_hours) ?? "Fechada"} bottom="agora" color={open ? "#15803D" : theme.muted} />
                {store.rating ? <Stat top={`★ ${store.rating.toFixed(1).replace(".", ",")}`} bottom="avaliação" /> : null}
                <Stat top={`${store.prep_minutes}–${store.prep_minutes + 10} min`} bottom="tempo médio" />
                {fee != null && <Stat top={fee === 0 ? "Grátis" : formatBRL(fee)} bottom="entrega a partir" />}
              </View>
              {store.min_order_cents > 0 && <T v="small">Pedido mínimo {formatBRL(store.min_order_cents)}</T>}
              {!open && <T v="accent">A loja está fechada agora. Você pode agendar o pedido para quando ela abrir.</T>}
            </View>
            <View style={s.storeTabs} accessibilityRole="tablist">
              {([["produtos", "Produtos"], ["avaliacoes", "Avaliações"], ["info", "Informações"]] as const).map(([k, label]) => (
                <Pressable key={k} onPress={() => setTab(k)} style={[s.storeTab, tab === k && s.storeTabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
                  <T v="title" style={{ fontSize: 15, color: tab === k ? theme.accent : theme.muted }}>{label}</T>
                </Pressable>
              ))}
            </View>
            {tab === "produtos" && sections.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs}>
                {sections.map((sec, i) => (
                  <Pressable key={sec.key} style={s.tab} onPress={() => listRef.current?.scrollToLocation({ sectionIndex: i, itemIndex: 0, viewOffset: 60 })}>
                    <T v="title" style={{ fontSize: 13 }}>{sec.title}</T>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => <T v="h2" style={s.sectionTitle}>{section.title}</T>}
        renderItem={({ item }) => <ProductRow p={item} />}
        ListEmptyComponent={tab === "produtos" ? <T v="muted" style={{ padding: 16 }}>O cardápio desta loja ainda está vazio.</T> : undefined}
        ListFooterComponent={tab === "avaliacoes" ? <Reviews reviews={reviews} rating={store.rating} />
          : tab === "info" ? <Info store={store} hoods={hoods} /> : undefined}
        onScrollToIndexFailed={() => undefined}
      />
      <CartBar storeId={store.id} />
    </View>
  );
}

function ProductRow({ p }: { p: Product }) {
  const off = soldOut(p);
  const from = startingPriceCents({ priceCents: p.price_cents, groups: toMenuGroups(p.option_groups) });
  const discount = p.original_price_cents && p.original_price_cents > from ? Math.round((1 - from / p.original_price_cents) * 100) : 0;
  return (
    <Pressable onPress={() => router.push({ pathname: "/produto/[id]", params: { id: p.id } })} disabled={off} style={[s.product, off && { opacity: 0.5 }]} accessibilityRole="link" accessibilityLabel={p.name}>
        <View style={{ flex: 1, gap: 4 }}>
          <T v="title">{p.name}</T>
          {p.description ? <T v="small" lines={2}>{p.description}</T> : null}
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <T v="price">{from !== p.price_cents ? `a partir de ${formatBRL(from)}` : formatBRL(from)}</T>
            {p.original_price_cents && p.original_price_cents > from ? (
              <T v="small" style={{ textDecorationLine: "line-through" }}>{formatBRL(p.original_price_cents)}</T>
            ) : null}
            {discount > 0 && <View style={s.badge}><T v="small" style={{ color: "#fff", fontFamily: "PlusJakartaSans_700Bold" }}>-{discount}%</T></View>}
          </View>
          {off && <T v="small" style={{ fontFamily: "PlusJakartaSans_700Bold" }}>Esgotado hoje</T>}
        </View>
        {p.photo_url ? <Image source={p.photo_url} style={s.photo} contentFit="cover" /> : <Placeholder label="Foto" style={s.photo} />}
      </Pressable>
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
            <T v="title" style={{ color: "#B7791F" }} >{"★".repeat(r.store_rating)}{"☆".repeat(5 - r.store_rating)}</T>
            <T v="small">{dmy.format(new Date(r.created_at))}</T>
          </View>
          {r.comment ? <T v="body" style={{ fontSize: 15 }}>{r.comment}</T> : null}
          {r.store_reply ? <View style={s.reply}><T v="small" style={{ fontFamily: "PlusJakartaSans_700Bold" }}>Resposta da loja</T><T v="body">{r.store_reply}</T></View> : null}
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
            <T v="body" style={{ fontSize: 15 }}>{d.name}</T>
            <T v="body" style={{ fontSize: 15, color: d.times.length ? theme.text : theme.muted }}>{d.times.length ? d.times.join(" e ") : "Fechada"}</T>
          </View>
        ))}
      </View>
      {store.address ? (
        <View style={s.box}>
          <T v="h2">Endereço</T>
          <T v="body" style={{ fontSize: 15 }}>{store.address}</T>
        </View>
      ) : null}
      <View style={s.box}>
        <T v="h2">Formas de pagamento</T>
        <T v="body" style={{ fontSize: 15 }}>Pix e cartão pelo app. Na entrega: dinheiro ou maquininha.</T>
        {store.min_order_cents > 0 ? <T v="muted">Pedido mínimo: {formatBRL(store.min_order_cents)}</T> : null}
      </View>
      {hoods.length ? (
        <View style={s.box}>
          <T v="h2">Bairros atendidos</T>
          {hoods.map((h) => (
            <View key={h.name} style={s.infoRow}>
              <T v="body" style={{ fontSize: 15, flex: 1 }}>{h.name}</T>
              <T v="body" style={{ fontSize: 15 }}>{h.delivery_fee_cents === 0 ? "Grátis" : formatBRL(h.delivery_fee_cents)}</T>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Stat({ top, bottom, color }: { top: string; bottom: string; color?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 70 }}>
      <T v="title" style={color ? { color } : undefined}>{top}</T>
      <T v="small">{bottom}</T>
    </View>
  );
}

const s = StyleSheet.create({
  cover: { width: "100%", height: 170 },
  back: { position: "absolute", left: 12, top: 4 },
  fav: { position: "absolute", right: 12, top: 4 },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.95)", alignItems: "center", justifyContent: "center", marginTop: 8 },
  head: { backgroundColor: theme.surface, marginTop: -16, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 12 },
  logo: { width: 56, height: 56, borderRadius: 14 },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 },
  storeTabs: { flexDirection: "row", backgroundColor: theme.surface, borderBottomWidth: 1, borderBottomColor: theme.border },
  storeTab: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", borderBottomWidth: 3, borderBottomColor: "transparent" },
  storeTabOn: { borderBottomColor: theme.accent },
  box: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 8 },
  reply: { backgroundColor: "#F6F6F8", borderRadius: 12, padding: 10, gap: 2 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", gap: 8, minHeight: 28, alignItems: "center" },
  tabs: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  tab: { paddingHorizontal: 14, height: 44, borderRadius: 22, backgroundColor: theme.surface, justifyContent: "center", borderWidth: 1, borderColor: theme.border },
  sectionTitle: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  product: { flexDirection: "row", gap: 12, backgroundColor: theme.surface, marginHorizontal: 16, marginBottom: 10, borderRadius: 16, padding: 12 },
  photo: { width: 92, height: 92, borderRadius: 12 },
  badge: { backgroundColor: "#15803D", borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
});

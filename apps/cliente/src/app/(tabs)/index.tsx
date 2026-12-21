import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BannerCarousel, type Banner } from "../../components/banner-carousel";
import { HScroll } from "../../components/hscroll";
import { PrizesCallout } from "../../components/prizes-callout";
import { CartBar } from "../../components/cart-bar";
import { StoreCard, type StoreSummary } from "../../components/store-card";
import { Icon, T } from "../../components/ui";
import { useCart } from "../../lib/cart";
import { useCity } from "../../lib/city";
import { reorderToCart } from "../../lib/reorder";
import { useSession } from "../../lib/session";
import { fetchStores } from "../../lib/stores";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Segment = { id: string; name: string };
type Recent = { id: string; number: number; stores: { name: string; cover_url: string | null } | null; order_items: { quantity: number; product_snapshot: { name?: string } }[] };
type Filter = "abertas" | "frete" | "cashback";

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
  const [segment, setSegment] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!city) return;
    let active = true;
    const now = new Date().toISOString();
    Promise.all([
      fetchStores(),
      supabase.from("segments").select("id, name").order("position"),
      supabase.from("banners").select("id, image_url, title, subtitle, cta_label, store_id, coupon_code, starts_at, ends_at").order("position"),
      session ? supabase.from("favorite_stores").select("store_id") : Promise.resolve({ data: [] as { store_id: string }[] }),
      session
        ? supabase.from("orders").select("id, number, stores(name, cover_url), order_items(quantity, product_snapshot)")
          .eq("customer_id", session.user.id).eq("status", "entregue").order("created_at", { ascending: false }).limit(3)
        : Promise.resolve({ data: [] as Recent[] }),
    ]).then(([st, sg, bn, fv, rc]) => {
      if (!active) return;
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
    f === "abertas" ? st.open : f === "frete" ? st.freeAboveCents != null || st.minFeeCents === 0 : (st.cashbackBp ?? 0) > 0;
  const counts = { abertas: 0, frete: 0, cashback: 0 };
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
    .sort((a, b) => Number(b.favorite) - Number(a.favorite));
  const usedSegments = segments.filter((sg) => stores?.some((s) => (s.segmentIds ?? [s.segmentId]).includes(sg.id)));

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <FlatList
        data={shown}
        keyExtractor={(i) => i.id}
        contentContainerStyle={s.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); setVersion((v) => v + 1); }} />}
        ListHeaderComponent={
          <View style={{ gap: 16 }}>
            <View style={s.topRow}>
              <Pressable onPress={() => router.push("/cidade")} style={s.where} accessibilityRole="button" accessibilityLabel={`Cidade: ${city?.name ?? ""}. Trocar`}>
                <Icon name="location-outline" color={theme.accent} />
                <View style={{ flex: 1 }}>
                  <T v="small">Entregar em</T>
                  <T v="title">{city ? `${city.name} · ${city.state}` : "…"}</T>
                </View>
                <Icon name="chevron-down" size={18} />
              </Pressable>
              <Pressable onPress={() => router.push("/perfil")} style={s.profile} accessibilityRole="button" accessibilityLabel={session ? "Perfil" : "Entrar ou ver perfil"}>
                <Icon name="person-circle-outline" size={28} color={theme.text} />
                <T v="small" style={{ fontSize: 11 }}>{session ? "Perfil" : "Entrar"}</T>
              </Pressable>
            </View>
            <Pressable onPress={() => router.push("/buscar")} style={s.search} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos">
              <Icon name="search-outline" color={theme.muted} />
              <T v="muted" style={{ fontSize: 15 }}>Buscar lojas e produtos</T>
            </Pressable>
            <PrizesCallout />
            <HScroll contentContainerStyle={{ gap: 8 }}>
              {([["abertas", "Abertas agora"], ["frete", "Frete grátis"], ["cashback", "Cashback"]] as const).filter(([k]) => counts[k] > 0 || filter === k).map(([k, label]) => (
                <Chip key={k} label={`${label} (${counts[k]})`} on={filter === k} onPress={() => setFilter(filter === k ? null : k)} />
              ))}
            </HScroll>
            {usedSegments.length > 0 && (
              <HScroll contentContainerStyle={{ gap: 8 }}>
                <Chip label="Tudo" on={!segment} onPress={() => setSegment(null)} />
                {usedSegments.map((sg) => <Chip key={sg.id} label={sg.name} on={segment === sg.id} onPress={() => setSegment(sg.id)} />)}
              </HScroll>
            )}
            {banners.length > 0 && <BannerCarousel banners={banners} />}
            {recent.length > 0 && !filter && !segment ? (
              <View style={{ gap: 8 }}>
                <T v="h2">Pedir de novo</T>
                <HScroll contentContainerStyle={{ gap: 10 }}>
                  {recent.map((o) => (
                    <Pressable key={o.id} style={s.recent} onPress={() => void again(o)} disabled={againBusy === o.id}
                      accessibilityRole="button" accessibilityLabel={`Pedir de novo em ${o.stores?.name}`}>
                      {o.stores?.cover_url ? <Image source={o.stores.cover_url} style={s.recentPhoto} contentFit="cover" /> : <View style={[s.recentPhoto, { backgroundColor: "#F1EFEA" }]} />}
                      <T v="title" lines={1}>{o.stores?.name}</T>
                      <T v="small" lines={1}>{o.order_items.map((i) => `${i.quantity}× ${i.product_snapshot?.name ?? ""}`).join(", ")}</T>
                      <T v="accent" style={{ fontSize: 13 }}>{againBusy === o.id ? "Montando a sacola…" : "Pedir de novo"}</T>
                    </Pressable>
                  ))}
                </HScroll>
                {againMsg ? <T v="accent">{againMsg}</T> : null}
              </View>
            ) : null}
            {favoriteStores.length > 0 && !filter && !segment ? (
              <View style={{ gap: 8 }}>
                <T v="h2">Suas favoritas</T>
                <HScroll contentContainerStyle={{ gap: 10 }}>
                  {favoriteStores.map((st) => (
                    <Pressable key={st.id} style={s.recent} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: st.id } })} accessibilityRole="link">
                      {st.cover_url ? <Image source={st.cover_url} style={s.recentPhoto} contentFit="cover" /> : <View style={[s.recentPhoto, { backgroundColor: "#F1EFEA" }]} />}
                      <T v="title" lines={1}>♥ {st.name}</T>
                      <T v="small" style={{ color: st.open ? "#1FA971" : "#D92D20" }}>{st.open ? "Aberta" : st.openingText ?? "Fechada"}</T>
                    </Pressable>
                  ))}
                </HScroll>
              </View>
            ) : null}
            <T v="h2">{filter === "abertas" ? "Abertas agora" : filter === "frete" ? "Com frete grátis" : filter === "cashback" ? "Com cashback" : segment ? segments.find((x) => x.id === segment)?.name : "Lojas na sua cidade"}</T>
          </View>
        }
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        renderItem={({ item }) => <StoreCard store={item} />}
        ListEmptyComponent={stores ? <T v="muted">{filter || segment ? "Nenhuma loja com esse filtro agora." : "Nenhuma loja por aqui ainda."}</T> : <T v="muted">Carregando lojas…</T>}
      />
      <CartBar />
    </SafeAreaView>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <T v="title" style={{ fontSize: 13, color: on ? "#fff" : theme.text }}>{label}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  list: { padding: 16, paddingBottom: 96 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  where: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, padding: 12, borderRadius: 16 },
  profile: { width: 56, minHeight: 56, alignItems: "center", justifyContent: "center" },
  search: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, borderRadius: 14, paddingHorizontal: 14, minHeight: 48, borderWidth: 1, borderColor: theme.border },
  recent: { width: 170, backgroundColor: theme.surface, borderRadius: 16, padding: 10, gap: 4 },
  recentPhoto: { width: "100%", height: 80, borderRadius: 12 },
  chip: { paddingHorizontal: 14, height: 44, borderRadius: 22, backgroundColor: theme.surface, justifyContent: "center", borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.text, borderColor: theme.text },
});

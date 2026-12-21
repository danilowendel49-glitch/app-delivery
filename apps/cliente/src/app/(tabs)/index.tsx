import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PrizesCallout } from "../../components/prizes-callout";
import { CartBar } from "../../components/cart-bar";
import { StoreCard, type StoreSummary } from "../../components/store-card";
import { Icon, T } from "../../components/ui";
import { useCity } from "../../lib/city";
import { fetchStores } from "../../lib/stores";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Segment = { id: string; name: string };
type Banner = { id: string; image_url: string | null; title: string | null; subtitle: string | null; cta_label: string | null; store_id: string | null; coupon_code: string | null };

/** Início (protótipo 1-app-cliente/Main): segmentos, banners e lojas da cidade. */
export default function Inicio() {
  const { city } = useCity();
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
      supabase.from("favorite_stores").select("store_id"),
    ]).then(([st, sg, bn, fv]) => {
      if (!active) return;
      setStores(st);
      setFavorites(new Set((fv.data ?? []).map((f) => f.store_id)));
      setSegments(sg.data ?? []);
      setBanners((bn.data ?? []).filter((b) => (!b.starts_at || b.starts_at <= now) && (!b.ends_at || b.ends_at > now)));
      setRefreshing(false);
    });
    return () => {
      active = false;
    };
  }, [city, version]);

  // Favoritas primeiro, sem mudar a ordem do resto
  const shown = (stores ?? []).filter((s) => !segment || (s.segmentIds ?? [s.segmentId]).includes(segment))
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
            <Pressable onPress={() => router.push("/cidade")} style={s.where} accessibilityRole="button">
                <Icon name="location-outline" color={theme.accent} />
                <View style={{ flex: 1 }}>
                  <T v="small">Entregar em</T>
                  <T v="title">{city ? `${city.name} · ${city.state}` : "…"}</T>
                </View>
                <Icon name="chevron-down" size={18} />
              </Pressable>
            <PrizesCallout />
            {usedSegments.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label="Tudo" on={!segment} onPress={() => setSegment(null)} />
                {usedSegments.map((sg) => <Chip key={sg.id} label={sg.name} on={segment === sg.id} onPress={() => setSegment(sg.id)} />)}
              </ScrollView>
            )}
            {banners.length > 0 && (
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                {banners.map((b) => (
                  <Pressable key={b.id} style={s.banner} accessibilityRole="button" accessibilityLabel={[b.title, b.subtitle].filter(Boolean).join(". ") || "Promoção"}
                    onPress={() => (b.store_id ? router.push({ pathname: "/loja/[id]", params: { id: b.store_id } }) : router.push("/buscar"))}>
                    {b.image_url ? <Image source={b.image_url} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                    {b.title || b.subtitle ? (
                      <View style={[s.bannerText, b.image_url ? s.bannerShade : null]}>
                        {b.title ? <T v="small" style={s.kicker}>{b.title}</T> : null}
                        {b.subtitle ? <T v="h2" style={{ color: "#fff" }} lines={2}>{b.subtitle}</T> : null}
                        {b.coupon_code ? <T v="small" style={{ color: "#fff" }}>Use o cupom {b.coupon_code}</T> : null}
                        {b.cta_label ? <View style={s.cta}><T v="title" style={{ color: "#fff", fontSize: 13 }}>{b.cta_label}</T></View> : null}
                      </View>
                    ) : null}
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <T v="h2">{segment ? segments.find((x) => x.id === segment)?.name : "Lojas na sua cidade"}</T>
          </View>
        }
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        renderItem={({ item }) => <StoreCard store={item} />}
        ListEmptyComponent={stores ? <T v="muted">Nenhuma loja por aqui ainda.</T> : <T v="muted">Carregando lojas…</T>}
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
  where: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.surface, padding: 12, borderRadius: 16 },
  chip: { paddingHorizontal: 14, height: 38, borderRadius: 19, backgroundColor: theme.surface, justifyContent: "center", borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.text, borderColor: theme.text },
  banner: { width: 320, height: 150, borderRadius: 18, overflow: "hidden", backgroundColor: "#2A211D" },
  bannerText: { flex: 1, padding: 16, gap: 4, justifyContent: "center" },
  bannerShade: { backgroundColor: "rgba(27,27,31,0.55)" },
  kicker: { color: "#FDBA74", fontFamily: "PlusJakartaSans_700Bold", textTransform: "uppercase", letterSpacing: 0.4 },
  cta: { alignSelf: "flex-start", backgroundColor: theme.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginTop: 4 },
});

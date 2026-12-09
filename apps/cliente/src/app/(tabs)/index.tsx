import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CartBar } from "../../components/cart-bar";
import { StoreCard, type StoreSummary } from "../../components/store-card";
import { Icon, T } from "../../components/ui";
import { useCity } from "../../lib/city";
import { fetchStores } from "../../lib/stores";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Segment = { id: string; name: string };
type Banner = { id: string; image_url: string; link: string | null };

/** Início (protótipo 1-app-cliente/Main): segmentos, banners e lojas da cidade. */
export default function Inicio() {
  const { city } = useCity();
  const [stores, setStores] = useState<(StoreSummary & { segmentId?: string | null })[] | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [segment, setSegment] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!city) return;
    let active = true;
    const now = new Date().toISOString();
    Promise.all([
      fetchStores(),
      supabase.from("segments").select("id, name").order("position"),
      supabase.from("banners").select("id, image_url, link, starts_at, ends_at").order("position"),
    ]).then(([st, sg, bn]) => {
      if (!active) return;
      setStores(st);
      setSegments(sg.data ?? []);
      setBanners((bn.data ?? []).filter((b) => (!b.starts_at || b.starts_at <= now) && (!b.ends_at || b.ends_at > now)));
      setRefreshing(false);
    });
    return () => {
      active = false;
    };
  }, [city, version]);

  const shown = (stores ?? []).filter((s) => !segment || s.segmentId === segment);
  const usedSegments = segments.filter((sg) => stores?.some((s) => s.segmentId === sg.id));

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
            {usedSegments.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <Chip label="Tudo" on={!segment} onPress={() => setSegment(null)} />
                {usedSegments.map((sg) => <Chip key={sg.id} label={sg.name} on={segment === sg.id} onPress={() => setSegment(sg.id)} />)}
              </ScrollView>
            )}
            {banners.length > 0 && (
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                {banners.map((b) => (
                  <View key={b.id} style={s.banner}>
                    <Image source={b.image_url} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                  </View>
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
  banner: { width: 320, height: 140, borderRadius: 18, overflow: "hidden", backgroundColor: "#F1EFEA" },
});

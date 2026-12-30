// Central de avisos: tudo o que o app mandou fica guardado aqui (também para quem usa no navegador ou
// desligou as notificações). Abrir a central marca tudo como lido; tocar num aviso abre a loja, a sacola ou o pedido.
import { Image } from "../components/photo";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PushAsk } from "../components/push-ask";
import { RequireLogin } from "../components/require-login";
import { Icon, Loading, T, ScreenHeader } from "../components/ui";
import { openNotice } from "../lib/push";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

type Notice = { id: string; title: string; message: string; image_url: string | null; url: string | null; created_at: string; read: boolean; kind: "pedido" | "promo" };

// O nome das lojas de demonstração traz "(teste)"; no resto do app ele não aparece para o cliente
const cleaned = (list: Notice[] | null) =>
  (list ?? []).map((n) => ({ ...n, title: n.title.replace(/\s*\(teste\)/g, ""), message: n.message.replace(/\s*\(teste\)/g, "") }));

function when(iso: string) {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `há ${mins} min`;
  if (mins < 24 * 60) return `há ${Math.round(mins / 60)} h`;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
}

export default function Avisos() {
  return <RequireLogin next="/avisos"><Lista /></RequireLogin>;
}

function Lista() {
  const [items, setItems] = useState<Notice[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = async () => {
    const { data } = await supabase.rpc("my_notices", { max: 50 });
    setItems(cleaned(data as Notice[] | null));
    void supabase.rpc("mark_notices_read");
  };
  useEffect(() => {
    let active = true;
    supabase.rpc("my_notices", { max: 50 }).then(({ data }) => {
      if (!active) return;
      setItems(cleaned(data as Notice[] | null));
      void supabase.rpc("mark_notices_read");
    });
    return () => { active = false; };
  }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <ScreenHeader title="Avisos" right={(
        <Pressable onPress={() => router.push("/notificacoes")} accessibilityRole="button" accessibilityLabel="Escolher o que receber" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Icon name="settings-outline" />
        </Pressable>
      )} />
      {!items ? <Loading /> : (
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListHeaderComponent={<PushAsk context="avisos" />}
          ListEmptyComponent={
            <View style={s.empty}>
              <Icon name="notifications-outline" size={36} color={theme.muted} />
              <T v="title">Nenhum aviso ainda</T>
              <T v="muted" style={{ textAlign: "center" }}>Aqui aparecem o andamento dos seus pedidos e as promoções da cidade.</T>
            </View>
          }
          renderItem={({ item: n }) => (
            <Pressable onPress={() => openNotice(n.id, n.url)} style={[s.card, !n.read && s.unread]} accessibilityRole="button"
              accessibilityLabel={`${n.title}. ${n.message}`}>
              <View style={[s.dot, { backgroundColor: n.kind === "pedido" ? theme.successSoft : theme.surface }]}>
                <Icon name={n.kind === "pedido" ? "bicycle" : "pricetag"} size={18} color={n.kind === "pedido" ? theme.success : theme.accent} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                  <T v="title" style={{ flex: 1 }} lines={1}>{n.title}</T>
                  <T v="small">{when(n.created_at)}</T>
                </View>
                <T v="body">{n.message}</T>
                {n.image_url ? <Image source={{ uri: n.image_url }} style={s.photo} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
              </View>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: "row", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: theme.line },
  unread: { borderColor: theme.tintIcon, backgroundColor: theme.tint },
  dot: { width: 38, height: 38, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  photo: { width: "100%", aspectRatio: 2, borderRadius: radius.md, marginTop: 4, backgroundColor: theme.soft },
  empty: { alignItems: "center", gap: 8, paddingVertical: 48, paddingHorizontal: 24 },
});

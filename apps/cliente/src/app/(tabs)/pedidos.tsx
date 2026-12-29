import { ORDER_STATUS_LABEL, formatBRL, rideActive, rideStatusLabel, isActive, scheduleText, type OrderStatus } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, SectionList, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, LoginPrompt, T } from "../../components/ui";
import { Pulse } from "../../components/game-fx";
import { StoreLogo } from "../../components/vitrine";
import { useCart } from "../../lib/cart";
import { useCity } from "../../lib/city";
import { reorderToCart } from "../../lib/reorder";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Row = {
  id: string; number: number; status: OrderStatus; total_cents: number; created_at: string; scheduled_for: string | null;
  stores: { name: string; logo_url: string | null } | null;
  order_items: { quantity: number; product_snapshot: { name?: string } }[];
};
type RideRow = { id: string; city_id: string; arrived: boolean; number: number; mode: string; status: string; price_cents: number; pickup: string | null; dropoff: string | null; description: string | null; created_at: string };
type Filter = "todos" | "andamento" | "concluidos";
const FILTERS: [Filter, string][] = [["todos", "Todos"], ["andamento", "Em andamento"], ["concluidos", "Concluídos"]];
const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const monthFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });
const itemsText = (r: Row) => r.order_items.map((i) => `${i.quantity}× ${i.product_snapshot?.name ?? ""}`).join(", ");

/** Pedidos (briefing seção 21): ativos no topo, histórico por mês, pedir de novo e ver detalhes. */
export default function Pedidos() {
  const { session } = useSession();
  const { city } = useCity();
  const cityId = city?.id;
  // Pedidos feitos em outra cidade: a lista mostra só a cidade atual e avisa que eles existem
  const [elsewhere, setElsewhere] = useState(0);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [rides, setRides] = useState<RideRow[]>([]);
  const [scheduled, setScheduled] = useState(0);
  const [filter, setFilter] = useState<Filter>("todos");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);
  const { cart, add } = useCart();

  const again = async (row: Row) => {
    setBusy(row.id);
    setNotice(null);
    const r = await reorderToCart(row.id, cart, add);
    setBusy(null);
    if (!r.ok) return setNotice({ id: row.id, text: r.notice });
    router.push({ pathname: "/sacola", params: r.notice ? { aviso: r.notice } : {} });
  };

  useFocusEffect(
    useCallback(() => {
      if (!session || !cityId) return;
      let active = true;
      supabase.from("orders").select("id, number, status, total_cents, created_at, scheduled_for, stores(name, logo_url), order_items(quantity, product_snapshot)")
        .eq("customer_id", session.user.id).eq("city_id", cityId).order("created_at", { ascending: false }).limit(60)
        .then(({ data }) => { if (active) setRows((data as Row[] | null) ?? []); });
      supabase.from("orders").select("id", { count: "exact", head: true }).eq("customer_id", session.user.id).neq("city_id", cityId)
        .then(({ count }) => { if (active) setElsewhere(count ?? 0); });
      void supabase.rpc("my_rides").then(({ data }) => { if (active) setRides(((data ?? []) as unknown as RideRow[]).filter((r) => r.city_id === cityId)); });
      void supabase.rpc("my_ride_schedules").then(({ data }) => {
        if (active) setScheduled(((data ?? []) as unknown as { status: string }[]).filter((x) => x.status === "agendada").length);
      });
      return () => {
        active = false;
      };
    }, [session, cityId]),
  );

  const sections = useMemo(() => {
    const list = rows ?? [];
    const activeRows = list.filter((r) => isActive(r.status));
    const done = list.filter((r) => !isActive(r.status));
    const out: { key: string; title: string; data: Row[] }[] = [];
    if (filter !== "concluidos" && activeRows.length) out.push({ key: "ativos", title: "Em andamento", data: activeRows });
    if (filter !== "andamento") {
      for (const r of done) {
        const title = monthFmt.format(new Date(r.created_at));
        const last = out[out.length - 1];
        if (last && last.key === title) last.data.push(r);
        else out.push({ key: title, title: title.charAt(0).toUpperCase() + title.slice(1), data: [r] });
      }
    }
    return out;
  }, [rows, filter]);

  // Encomenda ou corrida em andamento fica no alto, junto dos pedidos em andamento; as concluídas vão para o fim
  const liveRides = filter === "concluidos" ? [] : rides.filter((r) => rideActive(r.status));
  const pastRides = filter === "andamento" ? [] : rides.filter((r) => !rideActive(r.status)).slice(0, 5);

  if (!session) {
    return (
      <SafeAreaView style={s.screen} edges={["top"]}>
        <View style={{ padding: 16, gap: 14 }}>
          <T v="h1">Pedidos</T>
          <LoginPrompt icon="receipt-outline" title="Seus pedidos ficam aqui" text="Entre com seu celular para acompanhar seus pedidos e pedir de novo com um toque." next="/pedidos" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <SectionList
        sections={sections}
        keyExtractor={(r) => r.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            <T v="h1">Pedidos</T>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {FILTERS.map(([k, label]) => (
                <Pressable key={k} onPress={() => setFilter(k)} style={[s.chip, filter === k && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: filter === k }}>
                  <T v="title" style={{ fontSize: font.md, color: filter === k ? theme.onColor : theme.text }}>{label}</T>
                </Pressable>
              ))}
            </View>
            {scheduled > 0 ? (
              <Pressable style={s.card} onPress={() => router.push("/agendadas")} accessibilityRole="button">
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Icon name="calendar-outline" color={theme.accent} />
                  <T v="title" style={{ flex: 1 }}>{scheduled === 1 ? "1 encomenda ou corrida agendada" : `${scheduled} encomendas ou corridas agendadas`}</T>
                  <Icon name="chevron-forward" size={18} color={theme.muted} />
                </View>
              </Pressable>
            ) : null}
            {liveRides.length > 0 ? <RideList title="Encomendas e corridas em andamento" rides={liveRides} /> : null}
          </View>
        }
        ListFooterComponent={pastRides.length > 0 || elsewhere > 0 ? (
          <View style={{ marginTop: 10, gap: 14 }}>
            {pastRides.length > 0 ? <RideList title="Encomendas e corridas concluídas" rides={pastRides} /> : null}
            {elsewhere > 0 ? (
              <Pressable style={s.card} onPress={() => router.push("/cidade")} accessibilityRole="button">
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Icon name="location-outline" color={theme.accent} />
                  <T v="small" style={{ flex: 1, color: theme.text }}>{`Aqui aparecem só os pedidos de ${city?.name ?? "sua cidade"}. ${elsewhere === 1 ? "Você tem 1 pedido" : `Você tem ${elsewhere} pedidos`} em outra cidade: troque a cidade para ver.`}</T>
                  <Icon name="chevron-forward" size={18} color={theme.muted} />
                </View>
              </Pressable>
            ) : null}
          </View>
        ) : undefined}
        renderSectionHeader={({ section }) => <T v="small" style={s.section}>{section.title.toUpperCase()}</T>}
        ListEmptyComponent={rows ? (
          <View style={s.card}>
            <T v="title">{filter === "andamento" ? "Nenhum pedido em andamento." : filter === "concluidos" ? "Nenhum pedido concluído ainda." : elsewhere > 0 ? `Você ainda não pediu em ${city?.name ?? "sua cidade"}.` : "Você ainda não fez pedidos."}</T>
            <Button label="Ver lojas abertas" onPress={() => router.navigate("/")} />
          </View>
        ) : <T v="muted">Carregando…</T>}
        renderItem={({ item }) => {
          const live = isActive(item.status);
          const statusText = item.status === "agendado" && item.scheduled_for ? `Agendado para ${scheduleText(item.scheduled_for)}` : ORDER_STATUS_LABEL[item.status];
          const open = () => router.push({ pathname: "/pedido/[id]", params: { id: item.id } });
          return (
            <View style={[s.card, live && s.live]}>
              <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`Pedido ${item.number}, ${item.stores?.name}, ${statusText}`} style={{ gap: 10 }}>
                <View style={s.top}>
                  <StoreLogo uri={item.stores?.logo_url ?? null} name={item.stores?.name ?? "?"} size={46} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <T v="title" lines={1}>{item.stores?.name}</T>
                    <T v="small">#{item.number} · {dateFmt.format(new Date(item.created_at))}</T>
                  </View>
                  <T v="price" style={{ fontSize: font.base }}>{formatBRL(item.total_cents)}</T>
                </View>
                <T v="muted" lines={2}>{itemsText(item)}</T>
                <View style={[s.status, { backgroundColor: tone(item.status).bg }]}>
                  {live ? <Pulse><View style={[s.dot, { backgroundColor: tone(item.status).fg }]} /></Pulse>
                    : <Icon name={tone(item.status).icon} size={14} color={tone(item.status).fg} />}
                  <T v="title" style={{ fontSize: font.xs, color: tone(item.status).fg }}>{statusText}</T>
                </View>
              </Pressable>
              <View style={s.actions}>
                {live ? (
                  <Pressable onPress={open} style={[s.btn, s.btnMain]} accessibilityRole="button">
                    <T v="title" style={{ color: theme.onColor, fontSize: font.md }}>Ver acompanhamento</T>
                  </Pressable>
                ) : (
                  <>
                    <Pressable onPress={() => void again(item)} disabled={busy === item.id} style={[s.btn, s.btnSoft]}
                      accessibilityRole="button" accessibilityLabel={`Pedir de novo o pedido ${item.number}`}>
                      <Icon name="refresh" size={16} color={theme.accent} />
                      <T v="title" style={{ color: theme.accentText, fontSize: font.md }}>{busy === item.id ? "Montando…" : "Pedir de novo"}</T>
                    </Pressable>
                    <Pressable onPress={open} style={s.btn} accessibilityRole="button" accessibilityLabel={`Ver detalhes do pedido ${item.number}`}>
                      <T v="title" style={{ fontSize: font.md }}>Ver detalhes</T>
                    </Pressable>
                  </>
                )}
              </View>
              {notice?.id === item.id ? <T v="accent" style={{ fontSize: font.sm }}>{notice.text}</T> : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

/** Cor do selo de status: laranja em andamento, verde entregue, cinza cancelado. */
function tone(status: string): { bg: string; fg: string; icon: "checkmark-circle" | "close-circle" | "time" } {
  if (status === "entregue") return { bg: theme.successSoft, fg: theme.success, icon: "checkmark-circle" };
  if (status.startsWith("cancel") || status === "recusado") return { bg: theme.soft, fg: theme.muted, icon: "close-circle" };
  return { bg: theme.tint, fg: theme.accentText, icon: "time" };
}

function RideList({ title, rides }: { title: string; rides: RideRow[] }) {
  return (
    <View style={{ gap: 8 }}>
      <T v="small" style={s.section}>{title.toUpperCase()}</T>
      {rides.map((r) => (
        <Pressable key={r.id} style={s.card} onPress={() => router.push({ pathname: "/encomenda/[id]", params: { id: r.id } })} accessibilityRole="button">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Icon name={r.mode === "corrida" ? "bicycle-outline" : "cube-outline"} color={theme.accent} />
            <View style={{ flex: 1 }}>
              <T v="title" lines={1}>#{r.number} · {r.description ?? (r.mode === "corrida" ? "Mototáxi" : "Encomenda")}</T>
              <T v="small" lines={2}>{r.pickup ?? "—"} → {r.dropoff ?? "—"} · {dateFmt.format(new Date(r.created_at))}</T>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <T v="title">{formatBRL(r.price_cents)}</T>
              <T v="small" style={{ color: rideActive(r.status) ? theme.accentText : theme.muted }}>{rideStatusLabel(r.status, r.mode === "corrida" ? "moto" : "encomenda", r.arrived)}</T>
            </View>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 12, borderWidth: 1, borderColor: theme.line },
  status: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
  dot: { width: 8, height: 8, borderRadius: radius.pill },
  btnSoft: { backgroundColor: theme.tint, borderColor: theme.tint, flexDirection: "row", gap: 6 },
  live: { borderWidth: 2, borderColor: theme.accent },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  section: { fontFamily: fonts.bold, letterSpacing: 0.4, marginTop: 8 },
  actions: { flexDirection: "row", gap: 8 },
  btn: { flex: 1, minHeight: 48, borderRadius: radius.pill, borderWidth: 1, borderColor: theme.border, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  btnMain: { backgroundColor: theme.accent, borderColor: theme.accent },
  chip: { paddingHorizontal: 16, minHeight: 44, borderRadius: radius.pill, backgroundColor: theme.surface, justifyContent: "center", borderWidth: 1, borderColor: theme.border },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
});

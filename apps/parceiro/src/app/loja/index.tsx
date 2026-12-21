// Pedidos da loja no celular: novos no topo com alerta, e um toque para aceitar ou avançar.
import { STORE_COLUMNS, type StoreColumnKey, formatBRL, scheduleText, storeAlertLevel, storeAlertText, storeArrivedAt, storeColumnOf, storePaymentText, storePrimaryAction } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, FadeIn, Icon, Loading, T } from "../../components/ui";
import { useNewOrderAlarm } from "../../lib/alarm";
import { friendly } from "../../lib/errors";
import { printStoreOrder } from "../../lib/receipt";
import { STORE_ORDER_SELECT, itemsSummary, startOfTodaySP, useStore, type StoreOrder } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function StoreOrders() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [orders, setOrders] = useState<StoreOrder[] | null>(null);
  const [scheduled, setScheduled] = useState<StoreOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<Tab>("agora");

  const load = useCallback(async () => {
    if (!storeId) return;
    const since = new Date(Date.now() - 36 * 3600_000).toISOString();
    const { data } = await supabase.from("orders").select(STORE_ORDER_SELECT).eq("store_id", storeId)
      .not("status", "in", "(criado,aguardando_pagamento)")
      // Agendado entra pela hora marcada: pode ter sido comprado dias antes
      .or(`created_at.gte.${since},scheduled_for.gte.${since}`).order("created_at", { ascending: false }).limit(200);
    if (!data) return;
    const today = startOfTodaySP();
    const open = (o: StoreOrder) => { const c = storeColumnOf(o.status); return c !== null && c !== "feito"; };
    const all = data as unknown as StoreOrder[];
    setOrders(all.filter((o) => o.status !== "agendado" && (storeArrivedAt(o) >= today || open(o))));
    setScheduled(all.filter((o) => o.status === "agendado" && o.scheduled_for).sort((a, b) => (a.scheduled_for! < b.scheduled_for! ? -1 : 1)));
    setNow(Date.now());
  }, [storeId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // Ao vivo, com conferência a cada 15 s para internet fraca
  useEffect(() => {
    if (!storeId) return;
    const channel = supabase.channel(`loja-app-${storeId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `store_id=eq.${storeId}` }, () => { void load(); })
      .subscribe();
    const timer = setInterval(() => { void load(); }, 15_000);
    return () => {
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [storeId, load]);

  const waiting = (orders ?? []).filter((o) => o.status === "enviado_loja");
  const ringing = waiting.length > 0;
  // Alerta: som e vibração a cada 15 segundos enquanto houver pedido novo esperando
  const alarm = useNewOrderAlarm(ringing);

  if (!store || orders === null) return <Loading />;

  const act = async (o: StoreOrder) => {
    const action = storePrimaryAction(o);
    if (!action) return;
    if (action.kind === "complete") { router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } }); return; }
    setBusyId(o.id);
    setError(null);
    const { error: e } = action.kind === "accept"
      ? await supabase.rpc("store_accept_order", { order_id: o.id })
      : await supabase.rpc("store_advance_order", { order_id: o.id });
    setBusyId(null);
    if (e) setError(friendly(e));
    // Imprime sozinho na impressora Bluetooth deste celular, se a loja ligou essa opção
    else if (action.kind === "accept") void printStoreOrder(o.id, store.name, { onlyAuto: true }).catch((pe: unknown) => setError(pe instanceof Error ? pe.message : String(pe)));
    await load();
  };

  const closed = !store.is_open || (store.paused_until != null && new Date(store.paused_until).getTime() > now);
  const live = orders.filter((o) => { const c = storeColumnOf(o.status); return c !== null && c !== "feito"; });
  const done = orders.filter((o) => storeColumnOf(o.status) === "feito");
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "agora", label: "Agora", count: live.length },
    { key: "agendados", label: "Agendados", count: scheduled.length },
    { key: "entregues", label: "Entregues", count: done.length },
  ];

  const card = (o: StoreOrder, i: number) => {
    const action = storePrimaryAction(o);
    const pay = storePaymentText(o);
    const waitedSec = Math.max(0, Math.floor((now - new Date(storeArrivedAt(o)).getTime()) / 1000));
    const isNew = o.status === "enviado_loja";
    const col = storeColumnOf(o.status);
    return (
      <FadeIn key={o.id} delay={Math.min(i, 6) * 40}>
        <Card style={[s.order, isNew && s.newCard]} onPress={() => router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } })}>
          <View style={[s.stripe, { backgroundColor: STRIPE[col ?? "feito"] }]} />
          <View style={s.row}>
            <T v="h2">#{o.number}</T>
            <Chip label={col ? STORE_COLUMNS.find((c) => c.key === col)!.label.replace(/s$/, "") : o.status} tone={TONE[col ?? "feito"]} />
            <View style={{ flex: 1 }} />
            <T v="title">{formatBRL(o.total_cents)}</T>
          </View>
          <T v="small">{o.scheduled_for ? `Agendado ${scheduleText(o.scheduled_for, now)}` : hm.format(new Date(o.created_at))} · {o.type === "entrega" ? "Entrega" : "Retirada no balcão"}</T>
          {isNew ? <Chip label={storeAlertText(waitedSec)} tone={storeAlertLevel(waitedSec) >= 2 ? "danger" : "gold"} icon="alarm-outline" /> : null}
          <T v="body" lines={2}>{itemsSummary(o)}</T>
          <View style={s.payRow}>
            <Icon name={pay.paid ? "checkmark-circle" : "cash-outline"} size={16} color={pay.paid ? theme.greenSoft : theme.gold} />
            <T v="small" style={{ flex: 1, color: pay.paid ? theme.greenSoft : theme.gold }}>{pay.long.replace(/^[✓$]\s*/, "")}</T>
          </View>
          {action ? <Button label={action.label} kind={isNew ? "green" : "primary"} busy={busyId === o.id} onPress={() => act(o)} /> : null}
        </Card>
      </FadeIn>
    );
  };

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content} stickyHeaderIndices={[1]}>
        <View style={s.head}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h1">Pedidos</T>
            <T v="muted" lines={1}>{store.name}</T>
          </View>
          <Pressable onPress={() => router.push("/loja/conta")} accessibilityRole="button" accessibilityLabel={closed ? "Loja fechada: abrir" : "Loja aberta"}
            style={[s.state, { backgroundColor: closed ? theme.dangerBg : theme.greenBg }]}>
            <View style={[s.dot, { backgroundColor: closed ? theme.danger : theme.greenText }]} />
            <T v="small" style={{ color: closed ? theme.danger : theme.greenSoft, fontFamily: "PlusJakartaSans_700Bold" }}>{closed ? "Fechada" : "Aberta"}</T>
          </Pressable>
        </View>

        <View style={s.tabsWrap}>
          <View style={s.tabs} accessibilityRole="tablist">
            {tabs.map((t) => {
              const on = t.key === tab;
              return (
                <Pressable key={t.key} onPress={() => setTab(t.key)} style={[s.tab, on && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <T v="title" style={{ fontSize: 14, color: on ? "#fff" : theme.muted }}>{t.label}</T>
                  {t.count > 0 ? <View style={[s.count, on && { backgroundColor: "rgba(255,255,255,0.25)" }, t.key === "agora" && waiting.length > 0 && !on && { backgroundColor: theme.accent }]}>
                    <T v="small" style={{ color: "#fff", fontFamily: "PlusJakartaSans_700Bold", fontSize: 11 }}>{t.count}</T>
                  </View> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        {!alarm.enabled ? (
          <Pressable onPress={alarm.enable} accessibilityRole="button" style={[s.sound, ringing && { backgroundColor: theme.accent }]}>
            <Icon name="volume-mute-outline" size={18} color={ringing ? "#fff" : theme.gold} />
            <T v="small" style={{ flex: 1, color: ringing ? "#fff" : theme.text }}>{ringing ? "Pedido novo e o som está desligado" : "Som do alerta desligado neste navegador"}</T>
            <T v="title" style={{ fontSize: 13, color: ringing ? "#fff" : theme.accentSoft }}>Ativar som</T>
          </Pressable>
        ) : null}
        <ErrorText>{error}</ErrorText>
        {!store.canOrders ? (
          <Card><T v="title">Tela não liberada</T><T v="muted">O dono da loja não liberou os Pedidos para você. Você vê a lista, mas não consegue aceitar nem avançar pedido. Peça a ele para liberar em Equipe, no painel da loja.</T></Card>
        ) : null}

        {tab === "agora" ? (
          live.length === 0 ? (
            <View style={s.empty}>
              <View style={s.emptyIcon}><Icon name="receipt-outline" size={28} color={theme.muted} /></View>
              <T v="title">{closed ? "A loja está fechada" : "Nenhum pedido agora"}</T>
              <T v="muted" style={{ textAlign: "center" }}>{closed ? "Abra a loja para voltar a receber pedidos." : "Quando chegar um pedido, ele aparece aqui e o celular toca e vibra até você aceitar ou recusar."}</T>
            </View>
          ) : STORE_COLUMNS.filter((c) => c.key !== "feito").map((c) => {
            const list = live.filter((o) => storeColumnOf(o.status) === c.key);
            if (list.length === 0) return null;
            return (
              <View key={c.key} style={{ gap: 10 }}>
                <T v="small" style={s.section}>{c.label.toUpperCase()} · {list.length}</T>
                {list.map(card)}
              </View>
            );
          })
        ) : tab === "entregues" ? (
          done.length === 0
            ? <View style={s.empty}><T v="title">Nenhum pedido entregue hoje</T></View>
            : <View style={{ gap: 10 }}>{done.map(card)}</View>
        ) : scheduled.length === 0 ? (
          <View style={s.empty}><T v="title">Nenhum pedido agendado</T><T v="muted" style={{ textAlign: "center" }}>Pedidos marcados para mais tarde aparecem aqui e entram em Agora perto da hora.</T></View>
        ) : (
          <View style={{ gap: 10 }}>
            <T v="muted">Cada um entra em Agora perto da hora, para você aceitar e preparar.</T>
            {scheduled.map((o, i) => {
              const pay = storePaymentText(o);
              return (
                <FadeIn key={o.id} delay={Math.min(i, 6) * 40}>
                  <Card style={{ gap: 8 }} onPress={() => router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } })}>
                    <View style={s.row}>
                      <T v="h2">#{o.number}</T>
                      <T v="muted">{o.type === "entrega" ? "Entrega" : "Retirada"}</T>
                      <View style={{ flex: 1 }} />
                      <T v="title">{formatBRL(o.total_cents)}</T>
                    </View>
                    <Chip label={`Para ${scheduleText(o.scheduled_for!, now)}`} tone="gold" icon="calendar-outline" />
                    <T v="body" lines={2}>{itemsSummary(o)}</T>
                    <T v="small" style={{ color: pay.paid ? theme.greenSoft : theme.gold }}>{pay.long}</T>
                  </Card>
                </FadeIn>
              );
            })}
          </View>
        )}
      </ScrollView>
      {store.canOrders ? (
        <Pressable onPress={() => router.push("/loja-lancar")} accessibilityRole="button" accessibilityLabel="Lançar pedido"
          style={({ pressed }) => [s.fab, pressed && { transform: [{ scale: 0.96 }] }]}>
          <Icon name="add" size={22} color="#fff" />
          <T v="title" style={{ color: "#fff" }}>Lançar pedido</T>
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

type Tab = "agora" | "agendados" | "entregues";
const STRIPE: Record<StoreColumnKey, string> = { novos: theme.accent, prep: theme.gold, pronto: theme.greenText, rota: theme.blue, feito: theme.line };
const TONE: Record<StoreColumnKey, "accent" | "gold" | "green" | "neutral"> = { novos: "accent", prep: "gold", pronto: "green", rota: "neutral", feito: "neutral" };

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { paddingHorizontal: 16, paddingBottom: 110, gap: 14 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12 },
  state: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  tabsWrap: { backgroundColor: theme.background, paddingVertical: 6 },
  tabs: { flexDirection: "row", gap: 6, backgroundColor: theme.surface, borderRadius: 16, padding: 4 },
  tab: { flex: 1, minHeight: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  tabOn: { backgroundColor: theme.accent },
  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  sound: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.goldBg, borderRadius: 14, paddingHorizontal: 14, minHeight: 48 },
  section: { fontFamily: "PlusJakartaSans_700Bold", letterSpacing: 0.6, marginTop: 4 },
  order: { gap: 8, overflow: "hidden", paddingLeft: 20 },
  stripe: { position: "absolute", left: 0, top: 0, bottom: 0, width: 5 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  payRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  newCard: { borderWidth: 1.5, borderColor: theme.accent },
  empty: { alignItems: "center", gap: 8, paddingVertical: 40, paddingHorizontal: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  fab: { position: "absolute", right: 16, bottom: 16, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.accent, borderRadius: 999, paddingHorizontal: 20, minHeight: 54,
    shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
});

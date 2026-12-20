// Pedidos da loja no celular: novos no topo com alerta, e um toque para aceitar ou avançar.
import { STORE_ALERT_REPEAT_SECONDS, STORE_COLUMNS, formatBRL, storeAlertLevel, storeAlertText, storeColumnOf, storePaymentText, storePrimaryAction } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, ScrollView, StyleSheet, Vibration, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Header, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { STORE_ORDER_SELECT, itemsSummary, startOfTodaySP, useStore, type StoreOrder } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function StoreOrders() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [orders, setOrders] = useState<StoreOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!storeId) return;
    const since = new Date(Date.now() - 36 * 3600_000).toISOString();
    const { data } = await supabase.from("orders").select(STORE_ORDER_SELECT).eq("store_id", storeId)
      .not("status", "in", "(criado,aguardando_pagamento)")
      .gte("created_at", since).order("created_at", { ascending: false }).limit(200);
    if (!data) return;
    const today = startOfTodaySP();
    const open = (o: StoreOrder) => { const c = storeColumnOf(o.status); return c !== null && c !== "feito"; };
    setOrders((data as unknown as StoreOrder[]).filter((o) => o.created_at >= today || open(o)));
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
  // Alerta: o celular vibra a cada 15 segundos enquanto houver pedido novo esperando
  useEffect(() => {
    if (!ringing || Platform.OS === "web") return;
    Vibration.vibrate([0, 500, 200, 500]);
    const t = setInterval(() => Vibration.vibrate([0, 500, 200, 500]), STORE_ALERT_REPEAT_SECONDS * 1000);
    return () => clearInterval(t);
  }, [ringing]);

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
    await load();
  };

  const closed = !store.is_open || (store.paused_until != null && new Date(store.paused_until).getTime() > now);
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content}>
        <Header title="Pedidos" subtitle={store.name}
          right={<Chip label={closed ? "Loja fechada" : "Loja aberta"} tone={closed ? "danger" : "green"} />} />
        <ErrorText>{error}</ErrorText>
        {orders.length === 0 ? (
          <Card><T v="title">Nenhum pedido hoje ainda</T><T v="muted">Quando chegar um pedido, ele aparece aqui e o celular vibra até você aceitar ou recusar.</T></Card>
        ) : null}
        {STORE_COLUMNS.map((col) => {
          const list = orders.filter((o) => storeColumnOf(o.status) === col.key);
          if (list.length === 0) return null;
          return (
            <View key={col.key} style={{ gap: 10 }}>
              <T v="h2">{col.label} · {list.length}</T>
              {list.map((o) => {
                const action = storePrimaryAction(o);
                const pay = storePaymentText(o);
                const waitedSec = Math.max(0, Math.floor((now - new Date(o.created_at).getTime()) / 1000));
                const isNew = o.status === "enviado_loja";
                return (
                  <Card key={o.id} style={[{ gap: 8 }, isNew && s.newCard]} onPress={() => router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } })}>
                    <View style={s.row}>
                      <T v="h2">#{o.number}</T>
                      <T v="muted">{hm.format(new Date(o.created_at))} · {o.type === "entrega" ? "Entrega" : "Retirada"}</T>
                      <View style={{ flex: 1 }} />
                      <T v="title">{formatBRL(o.total_cents)}</T>
                    </View>
                    {isNew ? <Chip label={storeAlertText(waitedSec)} tone={storeAlertLevel(waitedSec) >= 2 ? "danger" : "gold"} icon="alarm-outline" /> : null}
                    <T v="body" lines={2}>{itemsSummary(o)}</T>
                    <T v="small" style={{ color: pay.paid ? theme.greenSoft : theme.gold }}>{pay.long}</T>
                    {action ? <Button label={action.label} kind={isNew ? "green" : "primary"} busy={busyId === o.id} onPress={() => act(o)} /> : null}
                  </Card>
                );
              })}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  newCard: { borderWidth: 1, borderColor: theme.accent },
});

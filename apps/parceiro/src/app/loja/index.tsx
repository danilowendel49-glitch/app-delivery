// Pedidos da loja no celular: novos no topo com alerta, e um toque para aceitar ou avançar.
import { STORE_COLUMNS, formatBRL, scheduleText, storeAlertLevel, storeAlertText, storeArrivedAt, storeColumnOf, storePaymentText, storePrimaryAction } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Header, Loading, T } from "../../components/ui";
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
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content}>
        <Header title="Pedidos" subtitle={store.name}
          right={<Chip label={closed ? "Loja fechada" : "Loja aberta"} tone={closed ? "danger" : "green"} />} />
        {store.canOrders ? <Button label="+ Lançar pedido" kind="secondary" onPress={() => router.push("/loja-lancar")} /> : null}
        <ErrorText>{error}</ErrorText>
        {!alarm.enabled ? (
          <Card style={[{ gap: 10 }, ringing && s.newCard]}>
            <T v="title">{ringing ? "Pedido novo esperando, mas o som está desligado" : "Som do alerta desligado"}</T>
            <T v="muted">Pelo navegador, o som só toca depois de um toque aqui. Toque uma vez para ouvir os pedidos novos.</T>
            <Button label="Ativar som" kind={ringing ? "green" : "secondary"} onPress={alarm.enable} />
          </Card>
        ) : null}
        {!store.canOrders ? (
          <Card><T v="title">Tela não liberada</T><T v="muted">O dono da loja não liberou os Pedidos para você. Você vê a lista, mas não consegue aceitar nem avançar pedido. Peça a ele para liberar em Equipe, no painel da loja.</T></Card>
        ) : null}
        {orders.length === 0 && scheduled.length === 0 ? (
          <Card><T v="title">Nenhum pedido hoje ainda</T><T v="muted">Quando chegar um pedido, ele aparece aqui e o celular toca e vibra até você aceitar ou recusar.</T></Card>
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
                const waitedSec = Math.max(0, Math.floor((now - new Date(storeArrivedAt(o)).getTime()) / 1000));
                const isNew = o.status === "enviado_loja";
                return (
                  <Card key={o.id} style={[{ gap: 8 }, isNew && s.newCard]} onPress={() => router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } })}>
                    <View style={s.row}>
                      <T v="h2">#{o.number}</T>
                      <T v="muted">{o.scheduled_for ? `Agendado ${scheduleText(o.scheduled_for, now)}` : hm.format(new Date(o.created_at))} · {o.type === "entrega" ? "Entrega" : "Retirada"}</T>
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
        {scheduled.length > 0 ? (
          <View style={{ gap: 10 }}>
            <T v="h2">Agendados · {scheduled.length}</T>
            <T v="muted">Cada um entra em “Novos” perto da hora, para você aceitar e preparar.</T>
            {scheduled.map((o) => {
              const pay = storePaymentText(o);
              return (
                <Card key={o.id} style={{ gap: 8 }} onPress={() => router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } })}>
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
              );
            })}
          </View>
        ) : null}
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

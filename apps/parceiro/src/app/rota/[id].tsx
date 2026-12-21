// Coleta e entrega (protótipo Rota.dc.html): 4 passos, abrir no Maps/Waze, código do cliente.
import { collectInstruction, deliveryCodeResult, formatBRL, ROUTE_STEPS, routeStep, type PaymentMethod } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerProblem } from "../../components/partner-problem";
import { useChatUnread } from "../../lib/chat";
import { Button, Card, ErrorText, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { usePartner } from "../../lib/partner";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Address = { street?: string; number?: string | null; complement?: string | null; reference?: string | null; neighborhood?: string | null; lat?: number | null; lng?: number | null };
type Order = {
  id: string; number: number; status: string; payment_method: PaymentMethod; total_cents: number; change_for_cents: number | null;
  partner_amount_cents: number | null; partner_at_store_at: string | null; partner_at_customer_at: string | null;
  address_snapshot: Address | null; notes: string | null;
  stores: { name: string; address: string | null; cities: { name: string; state: string } | null } | null;
  order_items: { quantity: number; product_snapshot: { name?: string } }[];
};
type Customer = { name: string; phone: string | null };

function mapsLinks(query: string, lat?: number | null, lng?: number | null) {
  const dest = lat != null && lng != null ? `${lat},${lng}` : encodeURIComponent(query);
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${dest}`,
    waze: lat != null && lng != null ? `https://waze.com/ul?ll=${dest}&navigate=yes` : `https://waze.com/ul?q=${dest}&navigate=yes`,
  };
}

export default function Rota() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { refresh: refreshHome, home } = usePartner();
  const [order, setOrder] = useState<Order | null | undefined>(undefined);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const unread = useChatUnread(id ?? null, "entregador");

  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    supabase.from("orders").select(`id, number, status, payment_method, total_cents, change_for_cents,
      partner_amount_cents, partner_at_store_at, partner_at_customer_at, address_snapshot, notes,
      stores(name, address, cities(name, state)), order_items(quantity, product_snapshot)`).eq("id", id).maybeSingle()
      .then(({ data }) => { if (active) setOrder(data as unknown as Order | null); });
    return () => { active = false; };
  }, [id, version]);

  const hasOrder = Boolean(order);
  useEffect(() => {
    if (!hasOrder) return;
    let active = true;
    supabase.rpc("order_customer", { order_id: id }).then(({ data }) => { if (active) setCustomer(data as unknown as Customer); });
    return () => { active = false; };
  }, [id, hasOrder]);

  useEffect(() => {
    const channel = supabase.channel(`rota-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` }, load)
      .subscribe();
    const t = setInterval(load, 20000);
    return () => { clearInterval(t); void supabase.removeChannel(channel); };
  }, [id, load]);

  if (order === undefined) return <Loading />;
  if (order === null) {
    return (
      <SafeAreaView style={s.screen}>
        <T v="h2">Pedido não encontrado</T>
        <Button label="Voltar ao mapa" kind="secondary" onPress={() => router.replace("/")} />
      </SafeAreaView>
    );
  }

  const step = done ? 4 : routeStep(order);
  const cancelled = order.status.startsWith("cancelado") || order.status === "recusado";
  const city = order.stores?.cities ? `${order.stores.cities.name} - ${order.stores.cities.state}` : "";
  const a = order.address_snapshot ?? {};
  const customerAddress = [a.street, a.number].filter(Boolean).join(", ");
  const storeMaps = mapsLinks(`${order.stores?.address ?? ""}, ${city}`);
  const customerMaps = mapsLinks(`${customerAddress}, ${a.neighborhood ?? ""}, ${city}`, a.lat, a.lng);
  const maps = step < 2 ? storeMaps : customerMaps;
  const next = home?.active_orders.find((o) => o.id !== order.id);

  async function act() {
    setError(null);
    setBusy(true);
    let res: { error: { message: string } | null };
    if (step === 0) res = await supabase.rpc("partner_arrived", { order_id: order!.id, place: "loja" });
    else if (step === 1) res = await supabase.rpc("partner_pickup_order", { order_id: order!.id });
    else if (step === 2) res = await supabase.rpc("partner_arrived", { order_id: order!.id, place: "cliente" });
    else {
      if (!/^\d{4}$/.test(code)) { setBusy(false); return setError("Digite os 4 números que aparecem no app do cliente"); }
      res = deliveryCodeResult(await supabase.rpc("complete_order", { order_id: order!.id, code }));
      if (!res.error) setDone(true);
    }
    setBusy(false);
    if (res.error) return setError(friendly(res.error));
    load();
    await refreshHome();
  }

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.replace("/")} style={s.back}>
          <Icon name="chevron-back" />
        </Pressable>
        <T v="h2" style={{ flex: 1 }}>Coleta e entrega</T>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        <T v="muted">Pedido #{order.number} · etapa {Math.min(step + 1, 4)} de 4</T>
        <View style={s.steps}>
          {[0, 1, 2, 3].map((i) => <View key={i} style={[s.stepBar, { backgroundColor: i <= step ? theme.accent : theme.line }]} />)}
        </View>

        {cancelled ? (
          <Card><T v="title" style={{ color: theme.danger }}>Pedido cancelado</T><T v="muted">Não precisa mais buscar este pedido.</T></Card>
        ) : null}

        {step < 4 && !cancelled ? (
          <View style={s.mapsRow}>
            <Button label="Abrir no Maps" kind="secondary" style={{ flex: 1, minHeight: 44 }} onPress={() => Linking.openURL(maps.google)} />
            <Button label="Abrir no Waze" kind="secondary" style={{ flex: 1, minHeight: 44 }} onPress={() => Linking.openURL(maps.waze)} />
          </View>
        ) : null}

        {/* Loja */}
        <Card style={[step < 2 && s.current]}>
          <T v="small">{step === 0 ? ROUTE_STEPS[0].title : step === 1 ? ROUTE_STEPS[1].title : "Coleta"}</T>
          <T v="title">{order.stores?.name}</T>
          <T v="muted">{order.stores?.address}</T>
          {step <= 1 ? (
            <>
              <T v="small">{order.status === "pronto" ? "Pedido pronto" : "A loja está preparando"} · confira com a loja</T>
              <T v="body">{order.order_items.map((i) => `${i.quantity}× ${i.product_snapshot?.name ?? "Item"}`).join(" · ")}</T>
            </>
          ) : null}
        </Card>

        {/* Cliente */}
        <Card style={[step >= 2 && step < 4 && s.current]}>
          <T v="small">{step === 2 ? ROUTE_STEPS[2].title : step === 3 ? "Você chegou no cliente" : "Entrega"}</T>
          <T v="title">{customer?.name ?? "Cliente"}</T>
          <T v="muted">{customerAddress}{a.neighborhood ? ` · ${a.neighborhood}` : ""}</T>
          {a.complement ? <T v="small">{a.complement}</T> : null}
          {a.reference ? <T v="small">Ref.: {a.reference}</T> : null}
          {order.notes ? <T v="small">Obs.: {order.notes}</T> : null}
          <View style={s.pay}>
            <Icon name="cash-outline" size={16} color={theme.gold} />
            <T v="small" style={{ color: theme.text, flex: 1 }}>{collectInstruction(order.payment_method, order.total_cents, order.change_for_cents)}</T>
          </View>
        </Card>

        {step === 3 && !cancelled ? (
          <Card>
            <T v="title">Peça o código ao cliente</T>
            <T v="small">Código de 4 números que aparece no app do cliente</T>
            <TextInput value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad"
              maxLength={4} placeholder="0000" placeholderTextColor={theme.muted} style={s.code} accessibilityLabel="Código de entrega" />
          </Card>
        ) : null}

        {step === 4 ? (
          <Card style={{ alignItems: "center", paddingVertical: 24 }}>
            <Icon name="checkmark-circle" size={48} color={theme.greenText} />
            <T v="h2">Entrega concluída</T>
            <T v="accent">+ {formatBRL(order.partner_amount_cents ?? 0)} na sua carteira</T>
          </Card>
        ) : null}
        {step < 4 && !cancelled ? (
          <Button label={unread ? `Conversar · ${unread} nova${unread > 1 ? "s" : ""}` : "Conversar com o cliente ou a loja"} kind="secondary"
            onPress={() => router.push({ pathname: "/chat/[id]", params: { id: order.id, como: "entregador" } })} />
        ) : null}
        {step < 4 && !cancelled ? <PartnerProblem orderId={order.id} /> : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>

      {step < 4 && !cancelled ? (
        <Button label={ROUTE_STEPS[step].button} onPress={act} busy={busy} kind={step === 3 ? "green" : "primary"} />
      ) : next ? (
        <Button label={`Próxima entrega: #${next.number}`} onPress={() => router.replace({ pathname: "/rota/[id]", params: { id: next.id } })} />
      ) : (
        <Button label="Voltar ao mapa" kind="secondary" onPress={() => router.replace("/")} />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, paddingBottom: 12, gap: 10 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8 },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  steps: { flexDirection: "row", gap: 6 },
  stepBar: { flex: 1, height: 6, borderRadius: 3 },
  mapsRow: { flexDirection: "row", gap: 8 },
  current: { borderWidth: 2, borderColor: theme.accent },
  pay: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, backgroundColor: theme.surface2, borderRadius: 10, padding: 10 },
  code: {
    marginTop: 6, backgroundColor: theme.surface2, borderRadius: 14, minHeight: 60, textAlign: "center", letterSpacing: 12,
    fontFamily: "PlusJakartaSans_700Bold", fontSize: 28, color: theme.text,
  },
});

// Coleta e entrega: cartão grande de "para onde ir agora", as 4 etapas em linha do tempo, código do cliente em quadradinhos,
// deslizar para confirmar cada etapa e comemoração com confete e o valor ganho no fim.
import { cashDestination, collectInstruction, deliveryCodeResult, formatBRL, ROUTE_STEPS, routeMapView, routeStep, type MapPoint, type PaymentMethod, listenLive, liveTopic } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DeliveryPhotoCard, useDeliveryPhoto } from "../../components/delivery-photo";
import { PartnerProblem } from "../../components/partner-problem";
import { RouteMap } from "../../components/route-map";
import { useChatUnread } from "../../lib/chat";
import { Breathe, Confetti, Ring, SlideUp, SwipeButton, buzz } from "../../components/motion";
import { Button, Card, CountUp, ErrorText, FadeIn, Icon, Loading, T } from "../../components/ui";
import { BackHeader } from "../../components/form";
import { friendly } from "../../lib/errors";
import { usePartner } from "../../lib/partner";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Address = { street?: string; number?: string | null; complement?: string | null; reference?: string | null; neighborhood?: string | null; lat?: number | null; lng?: number | null };
type Order = {
  id: string; number: number; status: string; payment_method: PaymentMethod; total_cents: number; change_for_cents: number | null;
  card_kind: string | null; on_delivery_holder: string | null;
  partner_amount_cents: number | null; partner_at_store_at: string | null; partner_at_customer_at: string | null;
  address_snapshot: Address | null; notes: string | null; delivery_code_required: boolean;
  stores: { name: string; address: string | null; cities: { name: string; state: string } | null } | null;
  order_items: { quantity: number; product_snapshot: { name?: string } }[];
};
type Customer = { name: string; phone: string | null };
type Live = { sharing: boolean; lat?: number; lng?: number; updated_at?: string; meters_from_address?: number | null; age_s?: number };

function distanceText(m: number) {
  return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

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
  const [goalPrize, setGoalPrize] = useState(0);
  const codeRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const unread = useChatUnread(id ?? null, "entregador");

  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let active = true;
    supabase.from("orders").select(`id, number, status, payment_method, total_cents, change_for_cents, card_kind, on_delivery_holder,
      partner_amount_cents, partner_at_store_at, partner_at_customer_at, address_snapshot, notes, delivery_code_required,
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

  // localização ao vivo do cliente (só quando ele liga, com o pedido a caminho)
  const [live, setLive] = useState<Live | null>(null);
  const enRoute = order?.status === "coletado";
  const photo = useDeliveryPhoto(id, enRoute);
  useEffect(() => {
    if (!enRoute) return;
    let active = true;
    const read = () => supabase.rpc("order_live_location", { order_id: id }).then(({ data }) => {
      if (!active) return;
      const l = (data as Live | null) ?? null;
      setLive(l?.updated_at ? { ...l, age_s: Math.max(0, Math.round((Date.now() - new Date(l.updated_at).getTime()) / 1000)) } : l);
    });
    void read();
    const t = setInterval(read, 15000);
    return () => { active = false; clearInterval(t); };
  }, [id, enRoute]);

  // Pontos do mapa: onde estou, a loja e a casa do cliente (a mesma função da lista de várias entregas)
  const [points, setPoints] = useState<{ here: MapPoint | null; store: MapPoint | null; dest: MapPoint | null } | null>(null);
  const [noMap, setNoMap] = useState(false);
  const mapOff = useCallback(() => setNoMap(true), []);
  useEffect(() => {
    let active = true;
    supabase.rpc("partner_route").then(({ data }) => {
      if (!active || !data) return;
      const r = data as unknown as { here: MapPoint | null; orders: { id: string; store_point: MapPoint | null; dest_point: MapPoint | null }[] };
      const mine = r.orders?.find((o) => o.id === id);
      setPoints({ here: r.here ?? null, store: mine?.store_point ?? null, dest: mine?.dest_point ?? null });
    });
    return () => { active = false; };
  }, [id, version]);

  useEffect(() => {
    const stop = listenLive(supabase, liveTopic.order(id), () => { void load(); });
    const t = setInterval(load, 20000);
    return () => { clearInterval(t); stop(); };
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
  const liveOn = enRoute && live?.sharing && live.lat != null && live.lng != null;
  const liveMaps = liveOn ? mapsLinks("", live!.lat, live!.lng) : null;
  const liveAgo = liveOn ? live!.age_s ?? null : null;
  const maps = step < 2 ? storeMaps : customerMaps;
  const mapView = routeMapView(step, { ...points, live: liveOn ? { lat: live!.lat!, lng: live!.lng! } : null });
  const next = home?.active_orders.find((o) => o.id !== order.id);
  const needPhoto = step === 3 && Boolean(photo.state?.required) && !photo.state?.photo;

  async function act() {
    setError(null);
    setBusy(true);
    let res: { error: { message: string } | null };
    if (step === 0) res = await supabase.rpc("partner_arrived", { order_id: order!.id, place: "loja" });
    else if (step === 1) res = await supabase.rpc("partner_pickup_order", { order_id: order!.id });
    else if (step === 2) res = await supabase.rpc("partner_arrived", { order_id: order!.id, place: "cliente" });
    else {
      const needCode = order!.delivery_code_required;
      if (needPhoto) { setBusy(false); return setError("Tire a foto do pedido entregue antes de finalizar"); }
      if (needCode && !/^\d{4}$/.test(code)) { setBusy(false); return setError("Digite os 4 números que aparecem no app do cliente"); }
      res = deliveryCodeResult(await supabase.rpc("complete_order", { order_id: order!.id, code: needCode ? code : "" }));
      if (!res.error) {
        setDone(true); buzz("sucesso");
        // Meta batida com esta entrega: o prêmio entra na carteira na mesma hora e aparece junto
        const since = new Date(Date.now() - 2 * 60_000).toISOString();
        void supabase.from("wallet_entries").select("amount_cents").eq("kind", "meta").gte("created_at", since)
          .then(({ data }) => setGoalPrize((data ?? []).reduce((t, w) => t + w.amount_cents, 0)));
      }
    }
    setBusy(false);
    if (res.error) return setError(friendly(res.error));
    load();
    await refreshHome();
  }

  const atStore = step < 2;
  const place = atStore
    ? { icon: "storefront" as const, name: order.stores?.name ?? "Loja", line: order.stores?.address ?? "" }
    : { icon: "home" as const, name: customer?.name ?? "Cliente", line: `${customerAddress}${a.neighborhood ? ` · ${a.neighborhood}` : ""}` };

  if (step === 4) {
    return (
      <SafeAreaView style={[s.screen, { justifyContent: "center" }]}>
        <Confetti />
        <SlideUp style={{ alignItems: "center", gap: 14 }}>
          <Ring size={150} stroke={10} progress={1} color={theme.greenText}>
            <Icon name="checkmark" size={64} color={theme.greenText} />
          </Ring>
          <T v="h1">Entrega concluída!</T>
          <T v="muted">Pedido #{order.number} · {order.stores?.name}</T>
          <View style={s.earned}>
            <T v="small" style={{ color: theme.greenSoft, fontFamily: fonts.bold }}>NA SUA CARTEIRA</T>
            <CountUp value={order.partner_amount_cents ?? 0} format={(n) => `+ ${formatBRL(n)}`} style={{ color: theme.greenText }} />
            {goalPrize > 0 ? <T v="title" style={{ color: theme.greenText }}>+ {formatBRL(goalPrize)} da meta batida!</T> : null}
            {home ? <T v="small">Hoje: {formatBRL(home.earned_today_cents)} · {home.deliveries_today} {home.deliveries_today === 1 ? "entrega" : "entregas"}</T> : null}
          </View>
        </SlideUp>
        <View style={{ gap: 10, marginTop: 28 }}>
          {next && (home?.active_orders.length ?? 0) > 2 ? (
            <Button label={`Ver as ${(home?.active_orders.length ?? 1) - 1} entregas que faltam`} onPress={() => router.replace("/entregas")} />
          ) : next ? (
            <Button label={`Próxima entrega: #${next.number}`} onPress={() => router.replace({ pathname: "/rota/[id]", params: { id: next.id } })} />
          ) : (
            <Button label="Voltar e receber mais pedidos" kind="green" onPress={() => router.replace("/")} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}>
        <BackHeader title={`Pedido #${order.number}`} subtitle={`Etapa ${Math.min(step + 1, 4)} de 4 · ${formatBRL(order.partner_amount_cents ?? 0)} pela corrida`} onBack={() => router.replace("/")}
          right={!cancelled ? (
          <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Conversa, ${unread} novas` : "Conversa"} style={s.round}
            onPress={() => router.push({ pathname: "/chat/[id]", params: { id: order.id, como: "entregador" } })}>
            <Icon name="chatbubble-ellipses-outline" />
            {unread ? <View style={s.unread}><Text allowFontScaling={false} numberOfLines={1} style={{ color: theme.onColor, fontSize: 11, lineHeight: 14, includeFontPadding: false, fontFamily: fonts.bold }}>{unread > 9 ? "9+" : unread}</Text></View> : null}
          </Pressable>
        ) : null} />
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        {cancelled ? (
          <Card><T v="title" style={{ color: theme.danger }}>Pedido cancelado</T><T v="muted">Não precisa mais buscar este pedido.</T></Card>
        ) : null}

        {/* Para onde ir agora */}
        {!cancelled ? (
          <FadeIn key={step}>
            <View style={s.now}>
              <View style={s.nowHead}>
                <Breathe><View style={s.nowIcon}><Icon name={place.icon} size={24} color={theme.onColor} /></View></Breathe>
                <View style={{ flex: 1 }}>
                  <T v="small" style={{ color: theme.accentSoft, fontFamily: fonts.bold }}>{ROUTE_STEPS[step].title.toUpperCase()}</T>
                  <T v="h2" lines={1}>{place.name}</T>
                  <T v="small" lines={2}>{place.line}</T>
                </View>
              </View>
              {mapView.target && !noMap ? (
                <RouteMap target={mapView.target} targetKind={mapView.targetKind} me={mapView.me} height={190} onUnavailable={mapOff}
                  targetLabel={mapView.targetKind === "loja" ? order.stores?.name ?? "Loja" : "Cliente"} />
              ) : null}
              {mapView.target && !noMap && mapView.meters != null ? (
                <T v="small">{mapView.meters < 60 ? "Você está no local" : `Faltam ${distanceText(mapView.meters)} em linha reta`}</T>
              ) : null}
              {step === 0 || step === 2 ? (
                <View style={s.nav}>
                  <Pressable style={s.navBtn} onPress={() => Linking.openURL(maps.google)} accessibilityRole="link">
                    <Icon name="map-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Google Maps</T>
                  </Pressable>
                  <Pressable style={s.navBtn} onPress={() => Linking.openURL(maps.waze)} accessibilityRole="link">
                    <Icon name="navigate-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Waze</T>
                  </Pressable>
                </View>
              ) : null}
              {step === 1 ? (
                <View style={s.items}>
                  <T v="small">{order.status === "pronto" ? "Pedido pronto · confira com a loja" : "A loja está preparando · confira com a loja"}</T>
                  {order.order_items.map((i, n) => (
                    <View key={n} style={s.itemRow}><View style={s.qty}><T v="title" style={{ fontSize: font.sm }}>{i.quantity}×</T></View><T v="body" style={{ flex: 1 }}>{i.product_snapshot?.name ?? "Item"}</T></View>
                  ))}
                </View>
              ) : null}
              {step >= 2 ? (
                <>
                  <View style={s.pinTag}>
                    <Icon name={a.lat != null ? "location" : "alert-circle-outline"} size={16} color={a.lat != null ? theme.greenSoft : theme.gold} />
                    <T v="small" style={{ flex: 1 }}>{a.lat != null ? "Ponto marcado no mapa pelo cliente: o Google Maps e o Waze levam até ele." : "Sem ponto no mapa: vá pela rua e pela referência."}</T>
                  </View>
                  {enRoute ? (
                    <View style={s.pinTag}>
                      <Icon name="eye-outline" size={16} color={theme.greenSoft} />
                      <T v="small" style={{ flex: 1 }}>O cliente acompanha você no mapa até a entrega. Some quando você entrega.</T>
                    </View>
                  ) : null}
                  {a.complement ? <T v="small">Complemento: {a.complement}</T> : null}
                  {a.reference ? <T v="small">Referência: {a.reference}</T> : null}
                  {order.notes ? <T v="small">Obs.: {order.notes}</T> : null}
                </>
              ) : null}
              <View style={s.pay}>
                <Icon name={order.payment_method.endsWith("online") ? "checkmark-circle" : "cash-outline"} size={18} color={order.payment_method.endsWith("online") ? theme.greenSoft : theme.gold} />
                <T v="small" style={{ color: theme.text, flex: 1 }}>{collectInstruction(order.payment_method, order.total_cents, order.change_for_cents, order.card_kind)}{cashDestination(order.payment_method, order.on_delivery_holder) ? `. ${cashDestination(order.payment_method, order.on_delivery_holder)}` : ""}</T>
              </View>
            </View>
          </FadeIn>
        ) : null}

        {/* Cliente compartilhando onde está agora */}
        {liveOn && liveMaps && step >= 2 && !cancelled ? (
          <View style={s.live}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Breathe><View style={s.liveDot} /></Breathe>
              <View style={{ flex: 1 }}>
                <T v="title">O cliente está compartilhando onde está</T>
                <T v="small">
                  {live!.meters_from_address != null && live!.meters_from_address > 50 ? `A ${distanceText(live!.meters_from_address)} do endereço do pedido. ` : "Perto do endereço do pedido. "}
                  {liveAgo != null ? (liveAgo < 60 ? "Atualizado agora." : `Atualizado há ${Math.round(liveAgo / 60)} min.`) : ""}
                </T>
              </View>
            </View>
            <View style={s.nav}>
              <Pressable style={s.navBtn} onPress={() => Linking.openURL(liveMaps.google)} accessibilityRole="link">
                <Icon name="map-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Ir até o cliente</T>
              </Pressable>
              <Pressable style={s.navBtn} onPress={() => Linking.openURL(liveMaps.waze)} accessibilityRole="link">
                <Icon name="navigate-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Waze</T>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Código do cliente em 4 quadradinhos */}
        {step === 3 && !cancelled && !order.delivery_code_required ? (
          <Card style={{ gap: 6 }}>
            <T v="title">Este pedido não precisa de código</T>
            <T v="small">{photo.state?.required ? "Entregue na mão do cliente, tire a foto e deslize para finalizar." : "Entregue na mão do cliente e deslize para finalizar."}</T>
          </Card>
        ) : null}
        {step === 3 && !cancelled && order.delivery_code_required ? (
          <Card style={{ gap: 10 }}>
            <T v="title">Peça o código ao cliente</T>
            <T v="small">São 4 números que aparecem no app do cliente</T>
            <Pressable onPress={() => codeRef.current?.focus()} style={s.codeRow} accessibilityRole="button" accessibilityLabel="Digitar o código">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={[s.codeBox, code.length === i && s.codeBoxOn, code[i] ? s.codeBoxFilled : null]}>
                  <T v="h1" style={{ fontSize: font.x3 }}>{code[i] ?? ""}</T>
                </View>
              ))}
            </Pressable>
            <TextInput ref={codeRef} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" autoFocus
              maxLength={4} style={s.hiddenInput} accessibilityLabel="Código de entrega" />
            {/* Código errado aparece aqui, junto das caixas: lá embaixo ficava fora da tela */}
            {step === 3 ? <ErrorText>{error}</ErrorText> : null}
          </Card>
        ) : null}
        {step === 3 && !cancelled ? (
          <DeliveryPhotoCard orderId={order.id} state={photo.state} onChange={photo.reload} needCode={order.delivery_code_required} />
        ) : null}

        {/* As 4 etapas */}
        <Card style={{ gap: 0 }}>
          {ROUTE_STEPS.slice(0, 4).map((st, i) => {
            const isDone = i < step, isNow = i === step && !cancelled;
            return (
              <View key={i} style={s.tl}>
                <View style={s.tlRail}>
                  <View style={[s.tlDot, isDone && { backgroundColor: theme.greenText, borderColor: theme.greenText }, isNow && { borderColor: theme.accent, backgroundColor: theme.accent }]}>
                    {isDone ? <Icon name="checkmark" size={12} color={theme.background} /> : null}
                  </View>
                  {i < 3 ? <View style={[s.tlLine, isDone && { backgroundColor: theme.greenText }]} /> : null}
                </View>
                <T v={isNow ? "title" : "body"} style={[{ paddingBottom: 14, flex: 1 }, !isNow && !isDone && { color: theme.muted }]}>{st.title}</T>
                {i === 1 && order.partner_at_store_at ? <T v="small">{new Date(order.partner_at_store_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}</T> : null}
              </View>
            );
          })}
        </Card>

        {!cancelled ? <PartnerProblem orderId={order.id} /> : null}
        {step !== 3 || !order.delivery_code_required ? <ErrorText>{error}</ErrorText> : null}
      </ScrollView>

      {!cancelled ? (
        <SwipeButton label={step === 3 ? (needPhoto ? "Tire a foto acima" : code.length === 4 || !order.delivery_code_required ? "Deslize para finalizar" : "Digite o código acima") : `Deslize: ${ROUTE_STEPS[step].button.toLowerCase()}`}
          color={step === 3 ? theme.green : theme.accent} onConfirm={() => void act()} busy={busy} disabled={step === 3 && (needPhoto || (order.delivery_code_required && code.length < 4))} />
      ) : (
        <Button label="Voltar ao início" kind="secondary" onPress={() => router.replace("/")} />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, paddingBottom: 12, gap: 10 },
  top: { paddingTop: 8 },
  round: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  unread: { position: "absolute", top: -4, right: -4, minWidth: 20, height: 20, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  now: { backgroundColor: theme.surface, borderRadius: radius.xl, padding: 16, gap: 12, borderWidth: 1.5, borderColor: theme.accent },
  nowHead: { flexDirection: "row", gap: 14, alignItems: "center" },
  nowIcon: { width: 52, height: 52, borderRadius: radius.lg, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  nav: { flexDirection: "row", gap: 8 },
  navBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, borderRadius: radius.md, backgroundColor: theme.surface2 },
  items: { gap: 8 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  qty: { minWidth: 36, height: 30, borderRadius: radius.sm, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  pinTag: { flexDirection: "row", alignItems: "center", gap: 8 },
  live: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 12, borderWidth: 1.5, borderColor: theme.greenText },
  liveDot: { width: 14, height: 14, borderRadius: radius.pill, backgroundColor: theme.greenText },
  pay: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12 },
  codeRow: { flexDirection: "row", gap: 10, justifyContent: "center" },
  codeBox: { width: 62, height: 72, borderRadius: radius.lg, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "transparent" },
  codeBoxOn: { borderColor: theme.accent },
  codeBoxFilled: { borderColor: theme.green },
  hiddenInput: { position: "absolute", opacity: 0, width: 1, height: 1 },
  tl: { flexDirection: "row", gap: 12 },
  tlRail: { alignItems: "center", width: 20 },
  tlDot: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.border, alignItems: "center", justifyContent: "center" },
  tlLine: { flex: 1, width: 2, backgroundColor: theme.border, marginVertical: 2 },
  earned: { alignItems: "center", gap: 4, backgroundColor: theme.greenBg, borderRadius: radius.xl, paddingVertical: 16, paddingHorizontal: 28, marginTop: 6 },
});

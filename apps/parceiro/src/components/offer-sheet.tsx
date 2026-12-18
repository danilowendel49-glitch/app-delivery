// Oferta de pedido em tela cheia, com contagem regressiva (protótipo Oferta.dc.html).
// Antes de aceitar: valor, distâncias, bairro e forma de pagamento. Nada do cliente.
import { formatBRL, formatKm, secondsLeft } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePartner, type OfferDetails } from "../lib/partner";
import { theme } from "../theme";
import { MapArt } from "./map-art";
import { Button, Chip, ErrorText, Progress, T } from "./ui";

export function OfferSheet() {
  const { offers, accept, decline, error, home } = usePartner();
  const activeCount = home?.active_orders.length ?? 0;
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"aceitar" | "recusar" | null>(null);
  const first = offers[0];

  useEffect(() => {
    if (!first) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [first]);

  if (!first) return null;
  const total = Math.max(1, Math.round((new Date(first.expires_at).getTime() - new Date(first.sent_at).getTime()) / 1000));
  const left = secondsLeft(first.expires_at, now);
  if (left <= 0 && !busy) return null;

  const details = offers.map((o) => o.details as unknown as OfferDetails);
  const d = details[0]!;
  const amount = offers.reduce((s, o) => s + o.amount_cents, 0);
  const km = details.reduce((s, x) => s + Number(x.delivery_km ?? 0), Number(d.pickup_km ?? 0));
  const minutes = details.reduce((s, x) => Math.max(s, x.minutes), 0) + (offers.length - 1) * 5;
  const collect = details.reduce((s, x) => s + x.collect_cents, 0);
  const items = details.reduce((n, x) => n + x.items, 0);

  async function onAccept() {
    setBusy("aceitar");
    const orderId = await accept(first!.id);
    setBusy(null);
    if (orderId) router.navigate({ pathname: "/rota/[id]", params: { id: orderId } });
  }
  async function onDecline() {
    setBusy("recusar");
    await decline(first!.id);
    setBusy(null);
  }

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]} accessibilityViewIsModal>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} bounces={false}>
        <MapArt height={260} route>
          <SafeAreaView edges={["top"]} style={s.mapTop}>
            <View style={s.tag}><T v="title" style={{ fontSize: 13 }}>{offers.length > 1 ? `${offers.length} pedidos na mesma rota` : "Novo pedido"}</T></View>
            <View style={[s.tag, { backgroundColor: left <= 10 ? theme.danger : theme.accent }]}>
              <T v="title" style={{ fontSize: 13, color: "#fff" }}>{left} s para aceitar</T>
            </View>
          </SafeAreaView>
        </MapArt>

        <View style={s.sheet}>
          <Progress percent={(left / total) * 100} color={left <= 10 ? theme.danger : theme.accent} />

          <View style={s.moneyRow}>
            <View>
              <T v="muted" style={{ fontFamily: "PlusJakartaSans_700Bold" }}>Você ganha</T>
              <T v="big">{formatBRL(amount)}</T>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <T v="muted"><T v="title" style={{ fontSize: 13 }}>{formatKm(km)}</T> no total</T>
              <T v="muted">cerca de {minutes} min</T>
            </View>
          </View>

          <View style={s.stops}>
            <View style={s.stop}>
              <View style={[s.pin, { backgroundColor: "#fff" }]}><T v="title" style={{ fontSize: 12, color: theme.accent }}>A</T></View>
              <View style={{ flex: 1, gap: 1 }}>
                <T v="small">Coleta · {formatKm(d.pickup_km)} de você</T>
                <T v="title">{d.store_name}</T>
                <T v="small">{d.ready_in_minutes > 0 ? `Pedido pronto em ${d.ready_in_minutes} min` : "Pedido pronto"}</T>
              </View>
            </View>
            {details.map((x, i) => (
              <View style={s.stop} key={i}>
                <View style={[s.pin, { backgroundColor: theme.accent }]}><T v="title" style={{ fontSize: 12, color: "#fff" }}>{String.fromCharCode(66 + i)}</T></View>
                <View style={{ flex: 1, gap: 1 }}>
                  <T v="small">Entrega · {formatKm(x.delivery_km)} da loja</T>
                  <T v="title">Bairro {x.neighborhood ?? "—"}</T>
                  <T v="small">Endereço completo aparece ao aceitar</T>
                </View>
              </View>
            ))}
          </View>

          <View style={s.chips}>
            {collect ? <Chip tone="gold" icon="cash-outline" label={`Cobrar ${formatBRL(collect)} na entrega`} />
              : <Chip tone="green" icon="checkmark-circle-outline" label="Pago pelo app" />}
            <Chip icon="bag-handle-outline" label={items === 1 ? "1 item" : `${items} itens`} />
            <Chip tone="gold" icon="trophy-outline" label="Conta para a meta" />
            {activeCount > 0 ? <Chip tone="accent" icon="layers-outline" label="Junto com a entrega que você já tem" /> : null}
          </View>
          <ErrorText>{error}</ErrorText>

          <View style={s.actions}>
            <Button label="Recusar" kind="secondary" style={{ flex: 1, minHeight: 58 }} onPress={onDecline} busy={busy === "recusar"} disabled={busy === "aceitar"} />
            <Button label="Aceitar pedido" style={{ flex: 2, minHeight: 58 }} onPress={onAccept} busy={busy === "aceitar"} disabled={busy === "recusar"} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  mapTop: { position: "absolute", top: 0, left: 16, right: 16, paddingTop: 12, flexDirection: "row", justifyContent: "space-between" },
  tag: { backgroundColor: theme.background, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  sheet: { flexGrow: 1, marginTop: -28, backgroundColor: theme.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 20, gap: 16 },
  moneyRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  stops: { backgroundColor: theme.surface, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, gap: 14 },
  stop: { flexDirection: "row", gap: 12 },
  pin: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actions: { flexDirection: "row", gap: 10, marginTop: "auto" },
});

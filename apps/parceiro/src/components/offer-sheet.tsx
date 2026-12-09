// Oferta de pedido em tela cheia, com contagem regressiva (protótipo Oferta.dc.html).
// Antes de aceitar: valor, distâncias, bairro e forma de pagamento. Nada do cliente.
import { formatBRL, formatKm, secondsLeft } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePartner, type OfferDetails } from "../lib/partner";
import { theme } from "../theme";
import { Button, ErrorText, Icon, Progress, T } from "./ui";

export function OfferSheet() {
  const { offers, accept, decline, error } = usePartner();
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

  async function onAccept() {
    setBusy("aceitar");
    const orderId = await accept(first!.id);
    setBusy(null);
    if (orderId) router.push({ pathname: "/rota/[id]", params: { id: orderId } });
  }
  async function onDecline() {
    setBusy("recusar");
    await decline(first!.id);
    setBusy(null);
  }

  return (
    <View style={StyleSheet.absoluteFill}>
      <SafeAreaView style={s.screen} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 12 }}>
          <View style={s.head}>
            <T v="h2">{offers.length > 1 ? `${offers.length} pedidos na mesma rota` : "Novo pedido"}</T>
            <T v="accent">{left} s para aceitar</T>
          </View>
          <Progress percent={(left / total) * 100} />

          <View style={s.money}>
            <T v="muted">Você ganha</T>
            <T v="big">{formatBRL(amount)}</T>
            <View style={s.row}>
              <T v="title">{formatKm(km)}</T><T v="muted"> no total · cerca de {minutes} min</T>
            </View>
          </View>

          <View style={s.stop}>
            <View style={s.pin}><T v="title">A</T></View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="small">Coleta · {formatKm(d.pickup_km)} de você</T>
              <T v="title">{d.store_name}</T>
              <T v="muted">{d.ready_in_minutes > 0 ? `Pedido pronto em ${d.ready_in_minutes} min` : "Pedido pronto"}</T>
            </View>
          </View>
          {details.map((x, i) => (
            <View style={s.stop} key={i}>
              <View style={[s.pin, { backgroundColor: theme.accent }]}><T v="title">{String.fromCharCode(66 + i)}</T></View>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="small">Entrega · {formatKm(x.delivery_km)} da loja</T>
                <T v="title">Bairro {x.neighborhood ?? "—"}</T>
                <T v="muted">Endereço completo aparece ao aceitar</T>
              </View>
            </View>
          ))}

          <View style={s.chips}>
            <View style={s.chip}>
              <Icon name={collect ? "cash-outline" : "checkmark-circle-outline"} size={16} color={collect ? theme.gold : theme.greenText} />
              <T v="small" style={{ color: theme.text }}>{collect ? `Cobrar ${formatBRL(collect)} na entrega` : "Pago pelo app"}</T>
            </View>
            <View style={s.chip}>
              <Icon name="bag-handle-outline" size={16} color={theme.muted} />
              <T v="small" style={{ color: theme.text }}>{details.reduce((n, x) => n + x.items, 0)} itens</T>
            </View>
            <View style={s.chip}>
              <Icon name="trophy-outline" size={16} color={theme.gold} />
              <T v="small" style={{ color: theme.text }}>Conta para a meta</T>
            </View>
          </View>
          <ErrorText>{error}</ErrorText>
        </ScrollView>
        <View style={s.actions}>
          <Button label="Recusar" kind="secondary" style={{ flex: 1 }} onPress={onDecline} busy={busy === "recusar"} disabled={busy === "aceitar"} />
          <Button label="Aceitar pedido" kind="green" style={{ flex: 2 }} onPress={onAccept} busy={busy === "aceitar"} disabled={busy === "recusar"} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 12 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  money: { backgroundColor: theme.surface, borderRadius: 20, padding: 18, gap: 2 },
  row: { flexDirection: "row", alignItems: "baseline" },
  stop: { flexDirection: "row", gap: 12, backgroundColor: theme.surface, borderRadius: 16, padding: 14 },
  pin: { width: 32, height: 32, borderRadius: 16, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  actions: { flexDirection: "row", gap: 10 },
});

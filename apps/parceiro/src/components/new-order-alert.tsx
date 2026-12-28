// Pedido novo em tela cheia (como no gestor de pedidos dos apps grandes): não dá para não ver.
// O anel mostra quanto falta para a central ser avisada (3 minutos); aceitar é um toque.
import { formatBRL, storePaymentText } from "@app/shared";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { itemsSummary, type StoreOrder } from "../lib/store";
import { theme, font, fonts, radius } from "../theme";
import { SlideUp, TimerRing } from "./motion";
import { Button, Icon, Ripple, T } from "./ui";

const LIMIT = 180;

export function NewOrderAlert({ order, waitedSec, more, busy, onAccept, onOpen, onLater }: {
  order: StoreOrder; waitedSec: number; more: number; busy: boolean;
  onAccept: () => void; onOpen: () => void; onLater: () => void;
}) {
  const pay = storePaymentText(order);
  const left = Math.max(0, LIMIT - waitedSec);
  const mm = `${Math.floor(waitedSec / 60)}:${String(waitedSec % 60).padStart(2, "0")}`;
  return (
    <View style={[StyleSheet.absoluteFill, s.backdrop]} accessibilityViewIsModal>
      <SafeAreaView style={{ flex: 1 }}>
        <SlideUp style={s.sheet}>
          <View style={s.top}>
            <View style={s.tag}><Icon name="notifications" size={14} color={theme.onColor} /><T v="small" style={{ color: theme.onColor, fontFamily: fonts.bold }}>Pedido novo</T></View>
            <View style={{ flex: 1 }} />
            <Pressable onPress={onLater} accessibilityRole="button" style={s.later}><T v="small" style={{ color: theme.text }}>Ver depois</T></Pressable>
          </View>

          <View style={{ alignItems: "center", gap: 6 }}>
            <TimerRing size={210} stroke={10} left={left} total={LIMIT}>
              <Ripple color={theme.accent} size={64}><View style={s.bell}><Icon name="restaurant" size={28} color={theme.onColor} /></View></Ripple>
              <T v="h1" style={{ fontSize: font.x3, marginTop: 6 }}>#{order.number}</T>
              <T v="small">esperando há {mm}</T>
            </TimerRing>
            <T v="h1" style={{ fontSize: font.x4, marginTop: 6 }}>{formatBRL(order.total_cents)}</T>
            <View style={s.chips}>
              <View style={s.chip}><Icon name={order.type === "entrega" ? "bicycle" : "bag-handle-outline"} size={15} /><T v="small" style={{ color: theme.text }}>{order.type === "entrega" ? "Entrega" : "Retirada no balcão"}</T></View>
              <View style={[s.chip, { backgroundColor: pay.paid ? theme.greenBg : theme.goldBg }]}>
                <Icon name={pay.paid ? "checkmark-circle" : "cash-outline"} size={15} color={pay.paid ? theme.greenSoft : theme.gold} />
                <T v="small" style={{ color: pay.paid ? theme.greenSoft : theme.gold }}>{pay.paid ? "Pago no app" : "Cobrar na entrega"}</T>
              </View>
            </View>
          </View>

          <ScrollView style={s.items} contentContainerStyle={{ gap: 8, padding: 14 }}>
            {order.order_items.map((i) => (
              <View key={i.id} style={s.item}>
                <View style={s.qty}><T v="title" style={{ fontSize: font.sm }}>{i.quantity}×</T></View>
                <View style={{ flex: 1 }}>
                  <T v="body">{i.product_snapshot?.name ?? "Item"}</T>
                  {i.options_snapshot?.length ? <T v="small" lines={2}>{i.options_snapshot.map((o) => o.name).join(", ")}</T> : null}
                </View>
              </View>
            ))}
            {order.order_items.length === 0 ? <T v="body">{itemsSummary(order)}</T> : null}
            {order.notes ? <T v="small" style={{ color: theme.gold }}>Obs.: {order.notes}</T> : null}
          </ScrollView>

          <View style={{ flex: 1 }} />
          {more > 0 ? <T v="small" style={{ textAlign: "center" }}>+ {more} {more === 1 ? "pedido esperando" : "pedidos esperando"} depois deste</T> : null}
          <Button label="Aceitar pedido" kind="green" busy={busy} onPress={onAccept} />
          <Pressable onPress={onOpen} accessibilityRole="button" style={s.open}><T v="title" style={{ color: theme.muted, fontSize: font.md }}>Ver detalhes ou recusar</T></Pressable>
        </SlideUp>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { backgroundColor: theme.background, zIndex: 50 },
  sheet: { flex: 1, padding: 16, gap: 14 },
  top: { flexDirection: "row", alignItems: "center" },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.accent, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
  bell: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  later: { paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderRadius: radius.pill, backgroundColor: theme.surface },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap", justifyContent: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.surface, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7 },
  items: { flexGrow: 0, maxHeight: 260, backgroundColor: theme.surface, borderRadius: radius.lg },
  item: { flexDirection: "row", gap: 10, alignItems: "center" },
  qty: { minWidth: 36, height: 30, borderRadius: radius.sm, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  open: { alignItems: "center", minHeight: 44, justifyContent: "center" },
});

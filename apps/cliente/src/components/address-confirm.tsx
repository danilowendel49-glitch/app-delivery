// Conferência do lugar da entrega no pagamento (pedido do Danilo, 22/12):
// - o cartão "Entregar em" mostra o ponto no mapa e avisa quando o cliente está longe do endereço;
// - ao tocar em Fazer pedido, a tela "A entrega é aqui mesmo?" mostra o mapa e pede a confirmação.
// A localização do cliente só é lida se ele já deu permissão (ou se ele tocar em "Ver onde estou").
import * as Location from "expo-location";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addressLine, addressPoint, type Address } from "../lib/address";
import { distanceText, FAR_FROM_ADDRESS_M, metersBetween, type LatLng } from "../lib/geo";
import { theme, radius } from "../theme";
import { PinMap } from "./pin-map";
import { Button, Icon, T } from "./ui";

/** Onde o cliente está agora; pergunta a permissão só quando ask = true. */
export function useMyPosition() {
  const [me, setMe] = useState<LatLng | null>(null);
  useEffect(() => {
    let active = true;
    void readPosition(false).then((p) => { if (active && p) setMe(p); });
    return () => { active = false; };
  }, []);
  const ask = useCallback(async () => { const p = await readPosition(true); if (p) setMe(p); }, []);
  return { me, ask };
}

async function readPosition(ask: boolean): Promise<LatLng | null> {
  try {
    const perm = ask ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
    if (perm.status !== "granted") return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
    const pos = last ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null; // sem localização: a conferência segue só pelo mapa
  }
}

/** Quantos metros o cliente está do endereço, quando dá para saber. */
export function farFrom(address: Address | null, me: LatLng | null): number | null {
  const p = address ? addressPoint(address) : null;
  if (!p || !me) return null;
  const m = metersBetween(p, me);
  return m > FAR_FROM_ADDRESS_M ? m : null;
}

/** Mapa pequeno no cartão "Entregar em". */
export function AddressMapPreview({ address, me, scheduled }: { address: Address; me: LatLng | null; scheduled: boolean }) {
  const p = addressPoint(address);
  const far = scheduled ? null : farFrom(address, me);
  // sem mapa (sem chave ou sem internet), a caixa cinza só ocupava espaço: o endereço escrito já basta
  const [noMap, setNoMap] = useState(false);
  if (p && noMap && !far) return null;
  return (
    <View style={{ gap: 8 }}>
      {p ? (
        noMap ? null : <PinMap center={p} pin={p} extra={me} height={120} label={`Ponto da entrega: ${addressLine(address)}`} onUnavailable={() => setNoMap(true)} />
      ) : (
        <Pressable style={s.noPin} onPress={() => router.push("/enderecos")} accessibilityRole="button">
          <Icon name="location-outline" color={theme.accent} />
          <T v="small" style={{ flex: 1 }}>Este endereço ainda não tem ponto no mapa. Toque para marcar e o entregador ir direto.</T>
        </Pressable>
      )}
      {far ? (
        <View style={s.far}>
          <Icon name="alert-circle" size={18} color={theme.warn} />
          <T v="small" style={{ flex: 1, color: theme.warn }}>Você está a {distanceText(far)} deste endereço. Se a entrega for onde você está, troque o endereço.</T>
        </View>
      ) : null}
    </View>
  );
}

/** "A entrega é aqui mesmo?": aparece ao tocar em Fazer pedido, antes de enviar. */
export function ConfirmPlace({ address, visible, scheduled, me, onAskMe, onConfirm, onClose }: {
  address: Address; visible: boolean; scheduled: boolean; me: LatLng | null; onAskMe: () => void; onConfirm: () => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const p = addressPoint(address);
  const far = scheduled ? null : farFrom(address, me);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={[s.sheet, { paddingBottom: 18 + insets.bottom }]}>
          <T v="h2">{scheduled ? "A entrega vai ser aqui?" : "A entrega é aqui mesmo?"}</T>
          {p ? <PinMap center={p} pin={p} extra={me} height={220} label="Ponto da entrega no mapa" /> : null}
          <View style={{ gap: 2 }}>
            <T v="title">{address.label ? `${address.label} · ` : ""}{addressLine(address)}</T>
            {address.complement || address.reference ? <T v="small">{[address.complement, address.reference].filter(Boolean).join(" · ")}</T> : null}
          </View>
          {!p ? (
            <View style={s.far}>
              <Icon name="alert-circle" size={18} color={theme.warn} />
              <T v="small" style={{ flex: 1, color: theme.warn }}>Sem ponto no mapa: o entregador vai procurar pela rua e pela referência.</T>
            </View>
          ) : null}
          {far ? (
            <View style={s.far}>
              <Icon name="alert-circle" size={18} color={theme.warn} />
              <T v="small" style={{ flex: 1, color: theme.warn }}>Você está a {distanceText(far)} daqui. Confira se o pedido é para este endereço.</T>
            </View>
          ) : null}
          {p && !me && !scheduled ? (
            <Pressable onPress={onAskMe} accessibilityRole="button" style={s.link}>
              <Icon name="locate" size={18} color={theme.accent} /><T v="accent">Ver onde estou no mapa</T>
            </Pressable>
          ) : null}
          <Button label="Sim, entregar aqui" onPress={onConfirm} />
          <Button secondary label="Não, trocar o endereço" onPress={() => { onClose(); router.push("/enderecos"); }} />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  noPin: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: theme.accent, backgroundColor: theme.tint },
  far: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: radius.md, backgroundColor: theme.warnSoft },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: { backgroundColor: theme.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 18, gap: 12, width: "100%", maxWidth: 560, alignSelf: "center" },
  link: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40 },
});

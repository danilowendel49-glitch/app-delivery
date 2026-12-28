import { formatBRL, storeEtaText } from "@app/shared";
import { useBusyExtra } from "../lib/busy";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { theme, font, fonts, radius } from "../theme";
import { Placeholder, T } from "./ui";

export type StoreSummary = {
  id: string; name: string; cover_url: string | null; logo_url: string | null; rating: number | null; prep_minutes: number;
  segmentName: string | null; open: boolean; openingText: string | null; minFeeCents: number | null; /** a taxa é a do bairro do endereço escolhido (e não a mais barata da cidade) */ feeIsMine?: boolean; cashbackBp?: number; favorite?: boolean;
  /** frete grátis acima deste valor (null = sem frete grátis) */
  freeAboveCents?: number | null;
  /** ordem definida pela cidade (null = depois, por nome) */
  position?: number | null;
  /** fixada no alto pela cidade */
  featured?: boolean;
  /** metros até o endereço do cliente (null quando não sabemos) */
  distanceM?: number | null;
};

/** Cartão de loja da vitrine (protótipo 1-app-cliente/Main). */
export function StoreCard({ store }: { store: StoreSummary }) {
  const busy = useBusyExtra();
  const info = [
    store.rating ? `★ ${store.rating.toFixed(1).replace(".", ",")}` : null,
    store.segmentName,
    storeEtaText(store.prep_minutes, busy),
    store.minFeeCents == null ? null : store.minFeeCents === 0 ? "Grátis" : store.feeIsMine ? formatBRL(store.minFeeCents) : `a partir de ${formatBRL(store.minFeeCents)}`,
  ].filter(Boolean).join(" · ");
  return (
    <Pressable onPress={() => router.push({ pathname: "/loja/[id]", params: { id: store.id } })} style={[s.card, !store.open && { opacity: 0.6 }]} accessibilityRole="link" accessibilityLabel={store.favorite ? `${store.name}, favorita` : store.name}>
        {store.cover_url ? <Image source={store.cover_url} style={s.cover} contentFit="cover" /> : <Placeholder label="Foto de capa da loja" style={s.cover} />}
        {store.cashbackBp ? (
          <View style={s.cashback}><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>{(store.cashbackBp / 100).toLocaleString("pt-BR")}% de cashback</T></View>
        ) : null}
        <View style={s.row}>
          {store.logo_url ? <Image source={store.logo_url} style={s.logo} /> : <Placeholder label="Logo" style={s.logo} />}
          <View style={{ flex: 1 }}>
            <T v="title" lines={1}>{store.favorite ? "♥ " : ""}{store.name}</T>
            <T v="small" lines={1}>{info}</T>
          </View>
          {!store.open && <T v="small" style={s.closed}>{store.openingText ?? "Fechada"}</T>}
        </View>
      </Pressable>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, overflow: "hidden" },
  cover: { height: 120, width: "100%" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
  logo: { width: 44, height: 44, borderRadius: radius.md },
  cashback: { position: "absolute", top: 10, left: 10, backgroundColor: theme.successDeep, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  closed: { fontFamily: fonts.bold },
});

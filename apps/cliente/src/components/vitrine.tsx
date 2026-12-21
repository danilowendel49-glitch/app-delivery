import { formatBRL } from "@app/shared";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Animated, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { theme } from "../theme";
import type { StoreSummary } from "./store-card";
import { T } from "./ui";

/** Animação nativa quando existe (celular); no navegador o Animated roda em JS, sem aviso. */
const native = Platform.OS !== "web";

/** Toque com resposta: o cartão "afunda" um pouco enquanto o dedo está em cima. */
export function Tap({ onPress, style, children, label, role = "button", disabled }: {
  onPress: () => void; style?: StyleProp<ViewStyle>; children: ReactNode; label?: string; role?: "button" | "link"; disabled?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole={role} accessibilityLabel={label}
      style={({ pressed }) => [style, pressed && { transform: [{ scale: 0.97 }], opacity: 0.92 }]}>
      {children}
    </Pressable>
  );
}

/** Aparece subindo de leve (lista de lojas, cartões). `delay` escalona os itens. */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 280, delay: Math.min(delay, 400), useNativeDriver: native }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Bloco cinza que pulsa enquanto carrega (no lugar de "Carregando…"). */
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 650, useNativeDriver: native }),
      Animated.timing(v, { toValue: 0.5, duration: 650, useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={[{ backgroundColor: "#E7E7EC", borderRadius: 12, opacity: v }, style]} />;
}

export function StoreListSkeleton() {
  return (
    <View style={{ gap: 18 }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Skeleton style={{ width: 64, height: 64, borderRadius: 16 }} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton style={{ height: 14, width: "60%" }} />
            <Skeleton style={{ height: 12, width: "80%" }} />
          </View>
        </View>
      ))}
    </View>
  );
}

const isUrl = (v: string | null | undefined): v is string => !!v && (v.startsWith("/") || v.startsWith("http"));

/** Ícone de cada tipo de loja quando não há foto da categoria. */
const SEGMENT_ICONS: Record<string, ComponentProps<typeof Ionicons>["name"]> = {
  burger: "fast-food", pizza: "pizza", acai: "ice-cream", cart: "cart", pill: "medkit", flame: "flame",
};

/** Categorias da cidade em bolinhas com foto, como nos apps de delivery mais usados. */
export function CategoryRail({ items, selected, onSelect }: {
  items: { id: string; name: string; icon: string | null }[]; selected: string | null; onSelect: (id: string | null) => void;
}) {
  return (
    <View style={s.rail}>
      {items.map((it) => {
        const on = selected === it.id;
        return (
          <Pressable key={it.id} onPress={() => onSelect(on ? null : it.id)} style={s.railItem}
            accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={it.name}>
            <View style={[s.railCircle, on && s.railCircleOn]}>
              {isUrl(it.icon)
                ? <Image source={it.icon} style={s.railImg} contentFit="cover" transition={150} />
                : <Ionicons name={SEGMENT_ICONS[it.icon ?? ""] ?? "storefront"} size={26} color={theme.accent} />}
            </View>
            <T v="small" lines={1} style={[s.railLabel, on && { color: theme.accent }]}>{it.name}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Logo da loja; sem logo, a inicial do nome num quadrado colorido (nunca o texto "Logo"). */
export function StoreLogo({ uri, name, size = 64 }: { uri: string | null; name: string; size?: number }) {
  const r = size * 0.26;
  if (uri) return <Image source={uri} style={[s.logo, { width: size, height: size, borderRadius: r }]} contentFit="cover" transition={150} />;
  return (
    <View style={[s.logo, { width: size, height: size, borderRadius: r, backgroundColor: "#FDE7DF", alignItems: "center", justifyContent: "center" }]}>
      <T v="h2" style={{ color: theme.accent, fontSize: size * 0.4 }}>{name.trim().charAt(0).toUpperCase()}</T>
    </View>
  );
}

function feeText(st: StoreSummary) {
  if (st.minFeeCents == null) return null;
  return st.minFeeCents === 0 ? "Entrega grátis" : formatBRL(st.minFeeCents);
}

const rating = (r: number | null) => (r ? r.toFixed(1).replace(".", ",") : null);
const cleanName = (n: string) => n.replace(/\s*\(teste\)\s*$/, "");

/** Loja em linha (lista principal): logo, nome, nota, tempo e entrega. */
export function StoreRow({ store, index = 0 }: { store: StoreSummary; index?: number }) {
  const fee = feeText(store);
  return (
    <FadeIn delay={index * 40}>
      <Tap role="link" label={store.name} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: store.id } })} style={[s.row, !store.open && { opacity: 0.55 }]}>
        <StoreLogo uri={store.logo_url} name={store.name} />
        <View style={{ flex: 1, gap: 3 }}>
          <T v="title" lines={1} style={{ fontSize: 16 }}>{store.favorite ? "♥ " : ""}{cleanName(store.name)}</T>
          <View style={s.meta}>
            {store.rating ? <><Ionicons name="star" size={13} color="#F5A524" /><T v="small" style={s.rate}>{rating(store.rating)}</T><T v="small">·</T></> : null}
            <T v="small" lines={1}>{store.segmentName}</T>
          </View>
          <View style={s.meta}>
            {store.open ? (
              <>
                <T v="small">{store.prep_minutes}–{store.prep_minutes + 10} min</T>
                {fee ? <><T v="small">·</T><T v="small" style={store.minFeeCents === 0 ? s.free : undefined}>{fee}</T></> : null}
              </>
            ) : <T v="small" style={s.closed}>{store.openingText ?? "Fechada agora"}</T>}
          </View>
        </View>
        {store.cashbackBp ? (
          <View style={s.cashback}><T v="small" style={s.cashbackText}>{(store.cashbackBp / 100).toLocaleString("pt-BR")}% de volta</T></View>
        ) : null}
      </Tap>
    </FadeIn>
  );
}

/** Loja em destaque (carrossel do topo): foto grande com o logo por cima. */
export function FeaturedStore({ store }: { store: StoreSummary }) {
  const fee = feeText(store);
  return (
    <Tap role="link" label={store.name} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: store.id } })} style={s.feat}>
      <View>
        {store.cover_url
          ? <Image source={store.cover_url} style={s.featImg} contentFit="cover" transition={200} />
          : <View style={[s.featImg, { backgroundColor: "#F1EFEA" }]} />}
        <View style={s.featLogo}><StoreLogo uri={store.logo_url} name={store.name} size={44} /></View>
      </View>
      <View style={{ padding: 12, paddingTop: 10, gap: 2 }}>
        <T v="title" lines={1}>{cleanName(store.name)}</T>
        <View style={s.meta}>
          {store.rating ? <><Ionicons name="star" size={12} color="#F5A524" /><T v="small" style={s.rate}>{rating(store.rating)}</T><T v="small">·</T></> : null}
          <T v="small">{store.prep_minutes}–{store.prep_minutes + 10} min</T>
          {fee ? <><T v="small">·</T><T v="small" style={store.minFeeCents === 0 ? s.free : undefined} lines={1}>{fee}</T></> : null}
        </View>
      </View>
    </Tap>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
      <T v="h2" style={{ fontSize: 19, letterSpacing: -0.2 }}>{title}</T>
      {hint ? <T v="small">{hint}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  rail: { flexDirection: "row", justifyContent: "space-between", gap: 4 },
  railItem: { alignItems: "center", gap: 6, flex: 1, minWidth: 60, maxWidth: 84 },
  railCircle: { width: 62, height: 62, borderRadius: 31, backgroundColor: "#FDE7DF", alignItems: "center", justifyContent: "center", overflow: "hidden", borderWidth: 2, borderColor: "transparent" },
  railCircleOn: { borderColor: theme.accent },
  railImg: { width: "100%", height: "100%" },
  railLabel: { fontFamily: "PlusJakartaSans_700Bold", color: theme.text, fontSize: 12 },
  logo: { borderWidth: 1, borderColor: "#EEEEF2", backgroundColor: theme.surface },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 10 },
  meta: { flexDirection: "row", alignItems: "center", gap: 4 },
  rate: { color: "#B7791F", fontFamily: "PlusJakartaSans_700Bold" },
  free: { color: "#15803D", fontFamily: "PlusJakartaSans_700Bold" },
  closed: { fontFamily: "PlusJakartaSans_700Bold", color: theme.muted },
  cashback: { alignSelf: "flex-start", backgroundColor: "#E7F6EC", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, marginTop: 4 },
  cashbackText: { color: "#15803D", fontFamily: "PlusJakartaSans_700Bold", fontSize: 11 },
  feat: { width: 236, backgroundColor: theme.surface, borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: "#EEEEF2" },
  featImg: { width: "100%", height: 118 },
  featLogo: { position: "absolute", left: 10, bottom: -18, borderRadius: 14, padding: 2, backgroundColor: theme.surface },
});

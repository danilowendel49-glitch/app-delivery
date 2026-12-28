import { formatBRL, storeEtaText } from "@app/shared";
import { useBusyExtra } from "../lib/busy";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Animated, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { distanceText } from "../lib/geo";
import { theme, font, fonts, radius, fs } from "../theme";
import type { StoreSummary } from "./store-card";
import { HScroll } from "./hscroll";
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
  return <Animated.View style={[{ backgroundColor: theme.dark ? theme.soft : theme.border, borderRadius: radius.md, opacity: v }, style]} />;
}

export function StoreListSkeleton() {
  return (
    <View style={{ gap: 18 }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Skeleton style={{ width: 64, height: 64, borderRadius: radius.lg }} />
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
export function CategoryRail({ items, selected, onSelect, onAccent }: {
  items: { id: string; name: string; icon: string | null }[]; selected: string | null; onSelect: (id: string | null) => void;
  /** Em cima do topo laranja: bolinhas com borda branca e nomes em branco */
  onAccent?: boolean;
}) {
  // Até 5 segmentos cabem inteiros na tela do celular; com mais, a faixa rola para o lado e o sexto aparece
  // um pouquinho na borda, para o cliente ver que tem mais
  const scroll = items.length > 5;
  const Box = scroll ? RailScroll : RailRow;
  return (
    <Box>
      {items.map((it) => {
        const on = selected === it.id;
        return (
          <Pressable key={it.id} onPress={() => onSelect(on ? null : it.id)} style={scroll ? s.railItemFixed : s.railItem}
            accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={it.name}>
            <View style={[s.railCircle, onAccent && s.railCircleAccent, on && (onAccent ? s.railCircleOnAccent : s.railCircleOn)]}>
              {isUrl(it.icon)
                ? <Image source={it.icon} style={s.railImg} contentFit="cover" transition={150} />
                : <Ionicons name={SEGMENT_ICONS[it.icon ?? ""] ?? "storefront"} size={26} color={theme.accent} />}
            </View>
            <T v="small" lines={1} style={[s.railLabel, onAccent && { color: theme.onColor }, on && !onAccent && { color: theme.accentText }]}>{it.name}</T>
          </Pressable>
        );
      })}
    </Box>
  );
}

/**
 * Faixa compacta dos segmentos, presa no alto da tela inicial quando o cliente rola até a lista de lojas:
 * a lupa da busca e os segmentos com foto pequena, para trocar de segmento sem voltar ao começo.
 */
export function StickyRail({ items, selected, onSelect, onSearch }: {
  items: { id: string; name: string; icon: string | null }[]; selected: string | null; onSelect: (id: string | null) => void; onSearch: () => void;
}) {
  return (
    <View style={s.sticky}>
      <Pressable onPress={onSearch} style={s.stickySearch} accessibilityRole="search" accessibilityLabel="Buscar lojas e produtos" hitSlop={4}>
        <Ionicons name="search" size={20} color={theme.text} />
      </Pressable>
      <HScroll contentContainerStyle={s.stickyRow} style={{ flex: 1 }}>
        {items.map((it) => {
          const on = selected === it.id;
          return (
            <Pressable key={it.id} onPress={() => onSelect(on ? null : it.id)} style={[s.stickyChip, on && s.stickyChipOn]}
              accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={it.name}>
              <View style={s.stickyPic}>
                {isUrl(it.icon)
                  ? <Image source={it.icon} style={s.railImg} contentFit="cover" transition={150} />
                  : <Ionicons name={SEGMENT_ICONS[it.icon ?? ""] ?? "storefront"} size={16} color={theme.accent} />}
              </View>
              <T v="title" lines={1} style={{ fontSize: font.sm, color: on ? theme.onColor : theme.text }}>{it.name}</T>
              {on ? <Ionicons name="close" size={14} color={theme.onColor} /> : null}
            </Pressable>
          );
        })}
      </HScroll>
    </View>
  );
}

function RailRow({ children }: { children: ReactNode }) {
  return <View style={s.rail}>{children}</View>;
}

function RailScroll({ children }: { children: ReactNode }) {
  return <HScroll style={{ marginHorizontal: -16 }} contentContainerStyle={s.railScroll}>{children}</HScroll>;
}

/** Logo da loja; sem logo, a inicial do nome num quadrado colorido (nunca o texto "Logo"). */
export function StoreLogo({ uri, name, size = 64 }: { uri: string | null; name: string; size?: number }) {
  const r = size * 0.26;
  if (uri) return <Image source={uri} style={[s.logo, { width: size, height: size, borderRadius: r }]} contentFit="cover" transition={150} />;
  return (
    <View style={[s.logo, { width: size, height: size, borderRadius: r, backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" }]}>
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
  const busy = useBusyExtra();
  const fee = feeText(store);
  return (
    <FadeIn delay={index * 40}>
      <Tap role="link" label={store.name} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: store.id } })} style={[s.row, !store.open && { opacity: 0.55 }]}>
        <StoreLogo uri={store.logo_url} name={store.name} />
        <View style={{ flex: 1, gap: 3 }}>
          <T v="title" lines={1} style={{ fontSize: font.base }}>{store.favorite ? "♥ " : ""}{cleanName(store.name)}</T>
          <View style={s.meta}>
            {store.rating ? <><Ionicons name="star" size={13} color={theme.star} /><T v="small" style={s.rate}>{rating(store.rating)}</T><T v="small">·</T></> : null}
            <T v="small" lines={1}>{store.segmentName}</T>
          </View>
          <View style={s.meta}>
            {store.open ? (
              // Tempo e entrega num texto só, numa linha: com a letra maior nada quebra no meio ("R$" sozinho)
              <T v="small" lines={1} style={{ flexShrink: 1 }}>
                {storeEtaText(store.prep_minutes, busy)}
                {fee ? <>{" · "}<T v="small" style={store.minFeeCents === 0 ? s.free : undefined}>{fee}</T></> : null}
              </T>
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

/** Loja em destaque: foto, logo por cima, nome inteiro (até 2 linhas), nota, tempo e entrega. Ocupa a largura que a fileira der. */
export function FeaturedStore({ store, rank }: { store: StoreSummary; rank?: number }) {
  const busy = useBusyExtra();
  const fee = feeText(store);
  return (
    <Tap role="link" label={store.name} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: store.id } })} style={s.feat}>
      <View>
        {store.cover_url
          ? <Image source={store.cover_url} style={s.featImg} contentFit="cover" transition={200} />
          : <View style={[s.featImg, { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" }]}><Ionicons name="storefront" size={32} color={theme.tintIcon} /></View>}
        {rank ? <View style={s.rank}><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>{rank}º</T></View> : null}
        {store.rating ? <View style={[s.ratePill, s.featRate]}><Ionicons name="star" size={11} color={theme.star} /><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>{rating(store.rating)}</T></View> : null}
        <View style={s.featLogo}><StoreLogo uri={store.logo_url} name={store.name} size={40} /></View>
      </View>
      <View style={{ paddingHorizontal: 12, paddingTop: 26, paddingBottom: 12, gap: 4 }}>
        <T v="title" lines={2} style={{ fontSize: font.base, lineHeight: fs(20) }}>{cleanName(store.name)}</T>
        <View style={s.meta}>
          <Ionicons name="time-outline" size={13} color={theme.muted} />
          <T v="small">{storeEtaText(store.prep_minutes, busy)}</T>
        </View>
        {fee ? <View style={s.meta}><Ionicons name="bicycle-outline" size={13} color={store.minFeeCents === 0 ? theme.success : theme.muted} /><T v="small" style={store.minFeeCents === 0 ? s.free : undefined} lines={1}>{fee}</T></View> : null}
      </View>
    </Tap>
  );
}

export type PickerTab = { key: string; label: string; icon: ComponentProps<typeof Ionicons>["name"]; stores: StoreSummary[]; hint: (st: StoreSummary) => string | null };

/**
 * Escolher loja logo abaixo do topo: abas (Abertas, Com desconto, Cashback, Frete grátis)
 * e as melhores lojas de cada uma. Ajuda o cliente a decidir sem rolar a tela toda.
 */
export function StorePicker({ tabs, onSeeAll }: { tabs: PickerTab[]; onSeeAll: (key: string) => void }) {
  const busy = useBusyExtra();
  const visible = tabs.filter((t) => t.stores.length > 0);
  const [key, setKey] = useState(visible[0]?.key);
  const tab = visible.find((t) => t.key === key) ?? visible[0];
  if (!tab) return null;
  const list = tab.stores.slice(0, 4);
  return (
    <View style={s.open}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Pulse><View style={s.liveDot} /></Pulse>
        <View style={{ flex: 1 }}>
          <T v="h2" style={{ fontSize: font.lg }}>{tabs[0].stores.length === 0 ? "Lojas da cidade" : "Onde pedir agora"}</T>
          <T v="small">{tabs[0].stores.length === 0 ? "Nenhuma loja aberta agora. Veja quem abre primeiro" : `${tabs[0].stores.length} ${tabs[0].stores.length === 1 ? "loja aberta" : "lojas abertas"} recebendo pedidos`}</T>
        </View>
      </View>
      <HScroll horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs} accessibilityRole="tablist">
        {visible.map((t) => {
          const on = t.key === tab.key;
          return (
            <Pressable key={t.key} onPress={() => setKey(t.key)} style={[s.tab, on && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <T v="title" lines={1} style={{ fontSize: font.sm, color: on ? theme.onColor : theme.text }}>{t.label}</T>
              <View style={[s.tabCount, on && { backgroundColor: "rgba(255,255,255,0.25)" }]}>
                <T v="title" style={{ fontSize: font.xs, color: on ? theme.onColor : theme.muted }}>{t.stores.length}</T>
              </View>
            </Pressable>
          );
        })}
      </HScroll>
      <View>
        {list.map((st, i) => {
          const hint = tab.hint(st);
          return (
            <FadeIn key={`${tab.key}-${st.id}`} delay={i * 60}>
              <Tap role="link" label={st.name} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: st.id } })} style={[s.openRow, i > 0 && s.openSep, !st.open && { opacity: 0.6 }]}>
                <View>
                  {st.cover_url ? <Image source={st.cover_url} style={s.openImg} contentFit="cover" transition={200} />
                    : <View style={[s.openImg, { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" }]}><Ionicons name="storefront" size={22} color={theme.tintIcon} /></View>}
                  <View style={s.openLogo}><StoreLogo uri={st.logo_url} name={st.name} size={30} /></View>
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <T v="title" lines={1} style={{ fontSize: font.base }}>{st.favorite ? "♥ " : ""}{cleanName(st.name)}</T>
                  <View style={s.meta}>
                    {st.rating ? <><Ionicons name="star" size={13} color={theme.star} /><T v="small" style={s.rate}>{rating(st.rating)}</T><T v="small">·</T></> : null}
                    <T v="small" lines={1}>{st.segmentName}</T>
                  </View>
                  {st.open ? (
                    <View style={s.meta}>
                      <Ionicons name="time-outline" size={13} color={theme.muted} />
                      <T v="small">{storeEtaText(st.prep_minutes, busy)}</T>
                      {feeText(st) ? <><T v="small">·</T><T v="small" style={st.minFeeCents === 0 ? s.free : undefined} lines={1}>{feeText(st)}</T></> : null}
                    </View>
                  ) : <T v="small" style={s.closed}>{st.openingText ?? "Fechada agora"}</T>}
                  {hint ? <View style={s.hint}><T v="title" style={{ fontSize: font.xs, color: theme.success }}>{hint}</T></View> : null}
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.muted} />
              </Tap>
            </FadeIn>
          );
        })}
      </View>
      {tab.stores.length > list.length ? (
        <Tap onPress={() => onSeeAll(tab.key)} style={s.openAll} label={`Ver todas: ${tab.label}`}>
          <T v="title" style={{ color: theme.accentText }}>Ver todas ({tab.stores.length})</T>
          <Ionicons name="arrow-forward" size={16} color={theme.accent} />
        </Tap>
      ) : null}
    </View>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
      <T v="h2" style={{ fontSize: font.lg, letterSpacing: -0.2 }}>{title}</T>
      {hint ? <T v="small">{hint}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  open: { backgroundColor: theme.surface, borderRadius: radius.xl, padding: 16, gap: 8, borderWidth: 1, borderColor: theme.line,
    shadowColor: theme.shadow, shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  liveDot: { width: 12, height: 12, borderRadius: radius.pill, backgroundColor: theme.successStrong, borderWidth: 3, borderColor: theme.successLine },
  openRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
  openSep: { borderTopWidth: 1, borderTopColor: theme.line },
  openImg: { width: 76, height: 76, borderRadius: radius.lg },
  openLogo: { position: "absolute", right: -6, bottom: -6, borderRadius: radius.sm, padding: 2, backgroundColor: theme.surface },
  tabs: { flexGrow: 1, flexDirection: "row", gap: 6, marginTop: 4 },
  tab: { flexGrow: 1, flexShrink: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: radius.pill, paddingHorizontal: 14, minHeight: 38, backgroundColor: theme.soft },
  tabOn: { backgroundColor: theme.inverse },
  tabCount: { backgroundColor: theme.soft, borderRadius: radius.pill, paddingHorizontal: 6, paddingVertical: 1 },
  hint: { alignSelf: "flex-start", backgroundColor: theme.successSoft, borderRadius: radius.xs, paddingHorizontal: 6, paddingVertical: 2, marginTop: 2 },
  openAll: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: theme.tint, borderRadius: radius.md, minHeight: 48 },
  rail: { flexDirection: "row", justifyContent: "space-between", gap: 4 },
  railScroll: { flexDirection: "row", gap: 6, paddingHorizontal: 16 },
  sticky: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 12, paddingVertical: 8, backgroundColor: theme.background,
    borderBottomWidth: 1, borderBottomColor: theme.line },
  stickySearch: { width: 44, height: 44, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  stickyRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 12 },
  stickyChip: { flexDirection: "row", alignItems: "center", gap: 6, height: 44, paddingLeft: 4, paddingRight: 12, borderRadius: radius.pill,
    backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  stickyChipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
  stickyPic: { width: 34, height: 34, borderRadius: radius.pill, overflow: "hidden", backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  railItemFixed: { alignItems: "center", gap: 6, width: 66 },
  railItem: { alignItems: "center", gap: 6, flex: 1, minWidth: 60, maxWidth: 84 },
  railCircle: { width: 62, height: 62, borderRadius: radius.pill, backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center", overflow: "hidden", borderWidth: 2, borderColor: "transparent" },
  railCircleOn: { borderColor: theme.accent },
  railCircleAccent: { backgroundColor: theme.onColor, borderColor: "rgba(255,255,255,0.6)" },
  railCircleOnAccent: { borderColor: theme.ink, borderWidth: 3 },
  railImg: { width: "100%", height: "100%" },
  railLabel: { fontFamily: fonts.bold, color: theme.text, fontSize: font.xs },
  logo: { borderWidth: 1, borderColor: theme.line, backgroundColor: theme.surface },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 10 },
  meta: { flexDirection: "row", alignItems: "center", gap: 4 },
  rate: { color: theme.warn, fontFamily: fonts.bold },
  free: { color: theme.success, fontFamily: fonts.bold },
  closed: { fontFamily: fonts.bold, color: theme.muted },
  cashback: { alignSelf: "flex-start", backgroundColor: theme.successSoft, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3, marginTop: 4 },
  cashbackText: { color: theme.success, fontFamily: fonts.bold, fontSize: font.xs },
  feat: { flex: 1, backgroundColor: theme.surface, borderRadius: radius.lg, overflow: "hidden", borderWidth: 1, borderColor: theme.line },
  featImg: { width: "100%", height: 112 },
  featRate: { position: "absolute", top: 8, right: 8, backgroundColor: "rgba(27,27,31,0.8)" },
  rank: { position: "absolute", top: 8, left: 8, backgroundColor: theme.accent, borderRadius: radius.sm, paddingHorizontal: 7, paddingVertical: 2 },
  cardName: { fontSize: font.base, lineHeight: fs(20), minHeight: 40 },
  big: { backgroundColor: theme.surface, borderRadius: radius.xl, overflow: "hidden", borderWidth: 1, borderColor: theme.line,
    shadowColor: theme.shadow, shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  bigImg: { width: "100%", height: 150 },
  bigLogo: { position: "absolute", left: 14, bottom: -24, borderRadius: radius.lg, padding: 3, backgroundColor: theme.surface },
  bigClosed: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(27,27,31,0.55)", flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" },
  featTag: { position: "absolute", top: 12, right: 12, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: theme.accent, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
  bigTag: { position: "absolute", top: 12, left: 12, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: theme.success, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
  ratePill: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: theme.ink, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 },
  deal: { flex: 1, backgroundColor: theme.surface, borderRadius: radius.lg, overflow: "hidden", borderWidth: 1, borderColor: theme.line },
  dealImg: { width: "100%", height: 132 },
  dealOff: { position: "absolute", top: 8, left: 8, flexDirection: "row", alignItems: "center", gap: 2, backgroundColor: theme.dangerStrong, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3 },
  dealAdd: { position: "absolute", right: 8, bottom: -18, width: 36, height: 36, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center", borderWidth: 3, borderColor: theme.surface },
  save: { alignSelf: "flex-start", backgroundColor: theme.dangerSoft, borderRadius: radius.xs, paddingHorizontal: 6, paddingVertical: 2, marginTop: 4 },
  featLogo: { position: "absolute", left: 10, bottom: -20, borderRadius: radius.md, padding: 2, backgroundColor: theme.surface },
});

/** Loja em cartão grande: capa com foto, logo por cima, nota, tempo e entrega. */
export function StoreBigCard({ store, index = 0 }: { store: StoreSummary; index?: number }) {
  const busy = useBusyExtra();
  const fee = feeText(store);
  return (
    <FadeIn delay={index * 50}>
      <Tap role="link" label={store.name} onPress={() => router.push({ pathname: "/loja/[id]", params: { id: store.id } })} style={s.big}>
        <View>
          {store.cover_url
            ? <Image source={store.cover_url} style={s.bigImg} contentFit="cover" transition={200} />
            : <View style={[s.bigImg, { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" }]}><Ionicons name="storefront" size={40} color={theme.tintIcon} /></View>}
          {!store.open && (
            <View style={s.bigClosed}><Ionicons name="moon" size={14} color={theme.onColor} /><T v="title" style={{ color: theme.onColor, fontSize: font.sm }}>{store.openingText ?? "Fechada agora"}</T></View>
          )}
          {store.featured && store.open ? (
            <View style={s.featTag}><Ionicons name="ribbon" size={12} color={theme.onColor} /><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>Destaque</T></View>
          ) : null}
          {store.cashbackBp ? (
            <View style={s.bigTag}><Ionicons name="wallet" size={12} color={theme.onColor} /><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>{(store.cashbackBp / 100).toLocaleString("pt-BR")}% de volta</T></View>
          ) : null}
          <View style={s.bigLogo}><StoreLogo uri={store.logo_url} name={store.name} size={52} /></View>
        </View>
        <View style={{ paddingHorizontal: 14, paddingTop: 30, paddingBottom: 14, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <T v="title" lines={1} style={{ fontSize: font.lg, flex: 1 }}>{store.favorite ? "♥ " : ""}{cleanName(store.name)}</T>
            {store.rating ? <View style={s.ratePill}><Ionicons name="star" size={12} color={theme.onColor} /><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>{rating(store.rating)}</T></View> : null}
          </View>
          <View style={s.meta}>
            <T v="small">{store.segmentName}</T>
            <T v="small">·</T>
            <Ionicons name="time-outline" size={13} color={theme.muted} />
            <T v="small">{storeEtaText(store.prep_minutes, busy)}</T>
            {fee ? <><T v="small">·</T><T v="small" style={store.minFeeCents === 0 ? s.free : undefined}>{fee}</T></> : null}
            {store.distanceM != null ? <><T v="small">·</T><T v="small">{distanceText(store.distanceM)}</T></> : null}
          </View>
        </View>
      </Tap>
    </FadeIn>
  );
}

export type Deal = { id: string; name: string; price_cents: number; original_price_cents: number; photo_url: string | null; storeName: string };

/** Contagem até o fim do dia (horário de Brasília), atualizada a cada segundo. */
export function useEndOfDayCountdown() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sp = new Date(new Date(now).toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const left = Math.max(0, (23 - sp.getHours()) * 3600 + (59 - sp.getMinutes()) * 60 + (59 - sp.getSeconds()));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(left / 3600))}:${two(Math.floor((left % 3600) / 60))}:${two(left % 60)}`;
}

/** Ofertas relâmpago: foto grande, desconto em destaque, nome inteiro (até 2 linhas) e o preço "de/por". Ocupa a largura que a fileira der. */
export function DealCard({ deal }: { deal: Deal }) {
  const off = Math.round((1 - deal.price_cents / deal.original_price_cents) * 100);
  const save = deal.original_price_cents - deal.price_cents;
  return (
    <Tap role="link" label={`${deal.name}, ${off}% de desconto`} onPress={() => router.push({ pathname: "/produto/[id]", params: { id: deal.id } })} style={s.deal}>
      <View>
        {deal.photo_url ? <Image source={deal.photo_url} style={s.dealImg} contentFit="cover" transition={200} /> : <View style={[s.dealImg, { backgroundColor: theme.soft }]} />}
        <View style={s.dealOff}><Ionicons name="flash" size={11} color={theme.onColor} /><T v="title" style={{ color: theme.onColor, fontSize: font.sm }}>-{off}%</T></View>
        <View style={s.dealAdd}><Ionicons name="add" size={22} color={theme.onColor} /></View>
      </View>
      <View style={{ padding: 12, gap: 3 }}>
        <T v="title" lines={2} style={s.cardName}>{deal.name}</T>
        <T v="small" lines={1}>{cleanName(deal.storeName)}</T>
        <T v="small" style={{ textDecorationLine: "line-through", marginTop: 4 }}>{formatBRL(deal.original_price_cents)}</T>
        <T v="price" style={{ color: theme.success, fontSize: font.lg }}>{formatBRL(deal.price_cents)}</T>
        <View style={s.save}><T v="title" style={{ color: theme.danger, fontSize: font.xs }}>Economize {formatBRL(save)}</T></View>
      </View>
    </Tap>
  );
}

/** Pulsa devagar (para o relógio das ofertas chamar o olho). */
export function Pulse({ children }: { children: ReactNode }) {
  const [v] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1.08, duration: 600, useNativeDriver: native }),
      Animated.timing(v, { toValue: 1, duration: 600, useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={{ transform: [{ scale: v }] }}>{children}</Animated.View>;
}


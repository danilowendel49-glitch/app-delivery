// Peças da tela inicial mais limpa (modelo H): Pedir de novo em um cartão por vez, ofertas em cartões pequenos
// de puxar para o lado e o botão "Me surpreenda" com destaque.
import { formatBRL } from "@app/shared";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { theme, font, fonts, radius } from "../theme";
import { HScroll } from "./hscroll";
import { Icon, T } from "./ui";
import { PromoEnd, StoreLogo, Tap, type Deal } from "./vitrine";

const native = Platform.OS !== "web";
// Laranja mais escuro para fundo com letra branca (contraste)
const FILL = theme.accentDeep;
const clean = (name: string | null | undefined) => (name ?? "").replace(/\s*\(teste\)\s*$/, "");

/** Quem pediu ao aparelho para reduzir os movimentos não vê as animações de enfeite. */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (active) setReduce(v); }, () => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => { active = false; sub.remove(); };
  }, []);
  return reduce;
}

export type AgainOrder = { id: string; storeName: string | null; logo: string | null; items: string };

/**
 * Pedir de novo: um pedido por vez, inteiro na tela (nada cortado na borda). Os outros vêm puxando para o lado
 * e os pontinhos mostram quantos são.
 */
export function AgainPager({ orders, busyId, onRepeat }: { orders: AgainOrder[]; busyId: string | null; onRepeat: (id: string) => void }) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const reduce = useReduceMotion();
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    const a = Animated.timing(spin, { toValue: 1, duration: 700, delay: 500, easing: Easing.out(Easing.cubic), useNativeDriver: native });
    a.start();
    return () => a.stop();
  }, [spin, reduce]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  return (
    <View style={{ gap: 12 }}>
      <View style={s.head}>
        <T v="h2" style={s.h2}>Pedir de novo</T>
        {orders.length > 1 ? (
          <View style={s.dots} accessibilityLabel={`Pedido ${page + 1} de ${orders.length}. Puxe para o lado para ver os outros`}>
            {orders.map((o, i) => <View key={o.id} style={[s.dot, i === page && s.dotOn]} />)}
          </View>
        ) : null}
      </View>
      <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
        {width > 0 ? (
          <HScroll pagingEnabled pageWidth={width} scrollEventThrottle={32}
            onScroll={(e) => setPage(Math.max(0, Math.min(orders.length - 1, Math.round(e.nativeEvent.contentOffset.x / width))))}>
            {orders.map((o, i) => (
              <View key={o.id} style={{ width }}>
                <View style={s.again}>
                  <StoreLogo uri={o.logo} name={o.storeName ?? ""} size={52} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <T v="small" style={s.eyebrow} lines={1}>{i === 0 ? "SEU ÚLTIMO PEDIDO" : "VOCÊ JÁ PEDIU"}</T>
                    <T v="title" style={{ fontSize: font.base, fontFamily: fonts.heavy }} lines={1}>{clean(o.storeName)}</T>
                    <T v="small" lines={1}>{o.items}</T>
                  </View>
                  <Pressable onPress={() => onRepeat(o.id)} disabled={busyId === o.id} style={({ pressed }) => [s.repeat, pressed && { opacity: 0.85 }]}
                    accessibilityRole="button" accessibilityLabel={`Repetir o pedido em ${clean(o.storeName)}`}>
                    <Animated.View style={i === 0 ? { transform: [{ rotate }] } : undefined}><Icon name="refresh" size={16} color={theme.onColor} /></Animated.View>
                    <T v="title" style={s.repeatText}>{busyId === o.id ? "Montando…" : "Repetir"}</T>
                  </Pressable>
                </View>
              </View>
            ))}
          </HScroll>
        ) : <View style={{ height: 78 }} />}
      </View>
    </View>
  );
}

/** Ofertas em cartões pequenos, de puxar para o lado. O último leva para a lista inteira. */
export function DealStrip({ deals, max = 8 }: { deals: Deal[]; max?: number }) {
  const shown = deals.slice(0, max);
  // No celular cabem dois cartões inteiros por vez (nenhum cortado na borda) e a faixa encaixa de dois em dois
  const { width: screen } = useWindowDimensions();
  const phone = screen < 700;
  // O espaço entre os cartões é igual à margem da tela: assim o terceiro começa exatamente fora da borda
  const gap = phone ? 16 : 10;
  const card = phone ? (screen - 32 - gap) / 2 : 150;
  return (
    <HScroll style={{ marginHorizontal: -16 }} contentContainerStyle={{ flexDirection: "row", gap, paddingHorizontal: 16 }}
      {...(phone ? { snapToInterval: (card + gap) * 2, decelerationRate: "fast" as const, pageWidth: (card + gap) * 2 } : {})}>
      {shown.map((d) => {
        const off = Math.round((1 - d.price_cents / d.original_price_cents) * 100);
        return (
          <Tap key={d.id} role="link" label={`${d.name}, ${off}% de desconto, por ${formatBRL(d.price_cents)}`} style={[s.deal, { width: card }]}
            onPress={() => router.push({ pathname: "/produto/[id]", params: { id: d.id } })}>
            <View>
              {d.photo_url ? <Image source={d.photo_url} style={s.dealImg} contentFit="cover" transition={150} /> : <View style={[s.dealImg, s.dealBlank]}><Icon name="fast-food-outline" size={32} color={theme.accent} /></View>}
              <View style={s.dealOff}><T v="title" style={{ color: theme.onColor, fontSize: font.xs }}>-{off}%</T></View>
              <PromoEnd endsAt={d.promo_ends_at} style={s.dealEnd} />
            </View>
            <View style={{ padding: 10, gap: 2 }}>
              <T v="title" style={s.dealName} lines={2}>{d.name}</T>
              <T v="small" lines={1}>{clean(d.storeName)}</T>
              {/* Preço numa linha só (com a letra maior, o preço antigo é que se encolhe, nunca o "R$" sozinho) */}
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 2 }}>
                <T v="price" lines={1} style={{ color: theme.success, fontSize: font.base, flexShrink: 0 }}>{formatBRL(d.price_cents)}</T>
                <T v="small" lines={1} style={{ fontSize: font.xs, textDecorationLine: "line-through", flexShrink: 1 }}>{formatBRL(d.original_price_cents)}</T>
              </View>
            </View>
          </Tap>
        );
      })}
      {deals.length > shown.length ? (
        <Tap role="link" label="Ver todas as ofertas" style={[s.deal, s.dealMore, phone && { width: card }]} onPress={() => router.push("/promocoes")}>
          <View style={s.moreIcon}><Icon name="arrow-forward" size={20} color={theme.accentText} /></View>
          <T v="title" style={{ fontSize: font.md, textAlign: "center" }}>Ver todas as ofertas</T>
        </Tap>
      ) : null}
    </HScroll>
  );
}

/** "Me surpreenda" em destaque: botão laranja cheio; o brilho em volta pulsa devagar e o dado balança de tempos em tempos. */
export function SurpriseButton() {
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(2600),
      Animated.timing(v, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: native }),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: native }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v, reduce]);
  const haloScale = v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] });
  const haloOpacity = v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.55, 0] });
  const rotate = v.interpolate({ inputRange: [0, 0.2, 0.45, 0.7, 1], outputRange: ["0deg", "-18deg", "16deg", "-8deg", "0deg"] });
  return (
    <View>
      <Animated.View pointerEvents="none" style={[s.halo, { opacity: haloOpacity, transform: [{ scale: haloScale }] }]} />
      <Pressable onPress={() => router.push("/sugestao")} style={({ pressed }) => [s.surprise, pressed && { opacity: 0.88 }]}
        accessibilityRole="button" accessibilityLabel="Me surpreenda. Sortear uma sugestão para você">
        <Animated.View style={{ transform: [{ rotate }] }}><Icon name="dice" size={18} color={theme.onColor} /></Animated.View>
        <T v="title" style={{ color: theme.onColor, fontSize: font.sm, fontFamily: fonts.heavy }} lines={1}>Me surpreenda</T>
      </Pressable>
    </View>
  );
}

/** Título de faixa com alguma coisa à direita (botão, pontinhos). */
export function HeadRow({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={s.head}>
      <T v="h2" style={[s.h2, { flexShrink: 1 }]} lines={1}>{title}</T>
      {right}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 28 },
  h2: { fontSize: font.lg, letterSpacing: -0.2 },
  dots: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: radius.pill, backgroundColor: theme.border },
  dotOn: { width: 16, backgroundColor: theme.accent },
  again: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: radius.lg, backgroundColor: theme.surface, borderWidth: 1.5, borderColor: theme.tintStrong },
  eyebrow: { fontSize: font.xs, letterSpacing: 0.4, color: theme.accentText, fontFamily: fonts.heavy },
  repeat: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 46, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: FILL },
  repeatText: { fontSize: font.md, color: theme.onColor, fontFamily: fonts.heavy },
  deal: { width: 150, backgroundColor: theme.surface, borderRadius: radius.lg, overflow: "hidden", borderWidth: 1, borderColor: theme.line },
  dealImg: { width: "100%", height: 92 },
  dealBlank: { backgroundColor: theme.tintStrong, alignItems: "center", justifyContent: "center" },
  // Sempre a altura de duas linhas: os cartões ficam alinhados e o nome não é cortado
  dealName: { fontSize: font.md, lineHeight: Math.round(font.md * 1.3), minHeight: Math.round(font.md * 1.3) * 2 },
  dealOff: { position: "absolute", top: 6, left: 6, backgroundColor: theme.accentDeep, borderRadius: radius.xs, paddingHorizontal: 6, paddingVertical: 1 },
  dealEnd: { position: "absolute", left: 6, bottom: 6, maxWidth: "92%" },
  dealMore: { alignItems: "center", justifyContent: "center", gap: 8, padding: 12, width: 120 },
  moreIcon: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  surprise: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: FILL,
    shadowColor: theme.shadow, shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 4 },
  halo: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.xl, backgroundColor: FILL },
});

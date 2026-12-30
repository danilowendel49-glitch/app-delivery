// Retrospectiva do ano ("Seu 2026"): o ano do cliente contado em telas cheias, como os stories.
// Toque na direita para avançar, na esquerda para voltar; segure para parar. No fim dá para compartilhar.
import { BRAND_NAME, formatBRL, plural, yearReviewShareText, yearReviewSlides, type YearReview, type YearSlide } from "@app/shared";
import * as Clipboard from "expo-clipboard";
import { Image } from "../components/photo";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, Share, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Confetti, Glow, Gradient, PopIn, useReduceMotion } from "../components/game-fx";
import { Button, Icon, Loading, LoginPrompt, T } from "../components/ui";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { goBack } from "../lib/nav";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius, fs, decor } from "../theme";

const native = Platform.OS !== "web";
const SLIDE_MS = 6000;

// Cada tela tem o seu par de cores; todas escuras o bastante para letra branca
const LOOK: Record<YearSlide["key"], { from: string; to: string; glow: string }> = decor.stories;

export default function Retrospectiva() {
  const { session } = useSession();
  const { city } = useCity();
  const [review, setReview] = useState<YearReview | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [shared, setShared] = useState<string | null>(null);
  const { width, fontScale } = useWindowDimensions();
  const reduce = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const paused = useRef(false);

  useEffect(() => {
    if (!session) return;
    let on = true;
    void supabase.rpc("my_year_review").then(({ data, error }) => {
      if (!on) return;
      if (error || !data) return setFailed(true);
      setReview(data as unknown as YearReview);
    });
    return () => { on = false; };
  }, [session]);

  const slides = review ? yearReviewSlides(review, BRAND_NAME, city?.name) : [];
  const last = slides.length - 1;
  const slide = slides[index];

  // A barrinha da tela atual enche sozinha e passa para a próxima; na última, fica parada
  useEffect(() => {
    if (!slide) return;
    progress.setValue(0);
    if (reduce || index >= last) { progress.setValue(index >= last ? 1 : 0); return; }
    const a = Animated.timing(progress, { toValue: 1, duration: SLIDE_MS, easing: Easing.linear, useNativeDriver: false });
    a.start(({ finished }) => { if (finished && !paused.current) setIndex((i) => Math.min(i + 1, last)); });
    return () => a.stop();
  }, [index, last, reduce, progress, slide]);

  if (!session) {
    return (
      <SafeAreaView style={[s.screen, { backgroundColor: theme.background, justifyContent: "center", padding: 16 }]}>
        <LoginPrompt title="Sua retrospectiva" text="Entre para ver como foi o seu ano de pedidos." next="/retrospectiva" icon="sparkles-outline" />
      </SafeAreaView>
    );
  }
  if (failed) {
    return (
      <SafeAreaView style={[s.screen, s.center, { backgroundColor: theme.background }]}>
        <Icon name="cloud-offline-outline" size={40} color={theme.muted} />
        <T v="title">Não deu para montar sua retrospectiva agora</T>
        <Button label="Voltar" onPress={() => goBack()} secondary />
      </SafeAreaView>
    );
  }
  if (!review) return <Loading />;
  if (!slide) {
    return (
      <View style={s.screen}>
        <Gradient from={decor.stories.resumo.from} to={decor.stories.resumo.to} />
        <SafeAreaView style={[s.center, { flex: 1 }]}>
          <Icon name="sparkles" size={44} color={theme.onColor} />
          <T v="h1" style={s.emptyTitle}>Seu {review.year} começa agora</T>
          <T v="body" style={s.emptyText}>Você ainda não tem pedido entregue este ano. Faça o primeiro e sua retrospectiva começa a ser escrita.</T>
          <Button label="Ver as lojas" onPress={() => router.replace("/")} style={{ backgroundColor: theme.onColor, alignSelf: "stretch" }} labelColor={theme.accent} />
        </SafeAreaView>
      </View>
    );
  }

  const look = LOOK[slide.key];
  const go = (step: number) => {
    const next = index + step;
    if (next < 0) return;
    if (next > last) return;
    setIndex(next);
  };
  const share = async () => {
    const message = yearReviewShareText(review, BRAND_NAME);
    try {
      if (Platform.OS === "web" && !(typeof navigator !== "undefined" && "share" in navigator)) throw new Error("sem compartilhar");
      await Share.share({ message });
      setShared(null);
    } catch {
      await Clipboard.setStringAsync(message);
      setShared("Texto copiado. É só colar no WhatsApp ou onde quiser.");
    }
  };

  return (
    <View style={s.screen}>
      <StatusBar style="light" />
      <Gradient from={look.from} to={look.to} />
      {slide.key === "loja" && slide.photo ? (
        <>
          <Image source={slide.photo} style={StyleSheet.absoluteFill} contentFit="cover" />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(15,15,18,0.62)" }]} />
        </>
      ) : null}
      <Glow size={420} color={look.glow} style={{ top: -140, right: -160 }} />
      <Glow size={360} color={look.glow} style={{ bottom: -150, left: -150 }} />
      {slide.key === "resumo" || slide.key === "posicao" ? <Confetti burst={index + 1} count={36} /> : null}

      {/* Toque: esquerda volta, direita avança; segurar para a contagem */}
      <View style={s.taps}>
        <Pressable style={{ flex: 1 }} onPress={() => go(-1)} accessibilityRole="button" accessibilityLabel="Tela anterior"
          onLongPress={() => { paused.current = true; progress.stopAnimation(); }} onPressOut={() => { paused.current = false; }} />
        <Pressable style={{ flex: 2 }} onPress={() => go(1)} accessibilityRole="button" accessibilityLabel="Próxima tela"
          onLongPress={() => { paused.current = true; progress.stopAnimation(); }} onPressOut={() => { paused.current = false; }} />
      </View>

      <SafeAreaView style={{ flex: 1 }} pointerEvents="box-none">
        <View style={s.bars} pointerEvents="none">
          {slides.map((sl, i) => (
            <View key={sl.key} style={s.bar}>
              <Animated.View style={[s.barFill, { width: i < index ? "100%" : i > index ? "0%" : progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} />
            </View>
          ))}
        </View>
        <View style={s.top} pointerEvents="box-none">
          <T v="title" style={{ color: "rgba(255,255,255,0.85)", fontSize: font.sm }}>{BRAND_NAME} · {review.year}</T>
          <Pressable onPress={() => goBack()} style={s.close} accessibilityRole="button" accessibilityLabel="Fechar retrospectiva" hitSlop={8}>
            <Icon name="close" size={20} color={theme.onColor} />
          </Pressable>
        </View>

        <FitBody key={slide.key}>
          {slide.key === "resumo" ? (
            <Summary review={review} cityName={city?.name} />
          ) : (
            <>
              <Rise delay={0}><T v="title" style={s.eyebrow}>{slide.eyebrow}</T></Rise>
              <PopIn delay={150}>
                {slide.countTo != null
                  ? <CountUp to={slide.countTo} style={[s.big, s.huge]} />
                  : <T v="h1" style={[s.big, fitBig(slide.big, Math.min(width, 600), fontScale)]}>{slide.big}</T>}
              </PopIn>
              <Rise delay={450}><T v="body" style={s.text}>{slide.text}</T></Rise>
            </>
          )}
        </FitBody>

        <View style={s.foot} pointerEvents="box-none">
          {index === last ? (
            <>
              {shared ? <T v="small" style={{ color: theme.onColor, textAlign: "center" }}>{shared}</T> : null}
              <Button label="Compartilhar" onPress={() => void share()} style={{ backgroundColor: theme.onColor }} labelColor={theme.accent} />
              <Pressable onPress={() => setIndex(0)} style={s.again} accessibilityRole="button"><T v="title" style={{ color: theme.onColor }}>Ver de novo</T></Pressable>
            </>
          ) : (
            <T v="small" style={s.hint}>Toque para continuar</T>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

/**
 * Trava de altura: se o conteúdo não couber entre o topo e o rodapé (celular pequeno ou letra grande),
 * ele encolhe até caber, em vez de passar por cima das barrinhas e do botão.
 */
function FitBody({ children }: { children: React.ReactNode }) {
  const [room, setRoom] = useState(0);
  const [need, setNeed] = useState(0);
  const scale = room > 0 && need > room ? room / need : 1;
  return (
    <View style={s.body} pointerEvents="none" onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
      <View style={[s.bodyInner, { transform: [{ scale }] }]} onLayout={(e) => setNeed(e.nativeEvent.layout.height)}>{children}</View>
    </View>
  );
}

/** Diminui a letra grande quando há uma palavra comprida, para ela não quebrar no meio. */
function fitBig(text: string, width: number, fontScale: number) {
  const longest = Math.max(...text.split(/\s+/).map((w) => w.length));
  // Largura que a palavra mais comprida pode ocupar neste celular, com a letra dele (cada letra ocupa uns 62% do tamanho)
  const byWidth = Math.floor((width - 56) / (Math.max(longest, 1) * 0.62) / fontScale);
  const size = Math.max(20, Math.min(50, Math.floor(520 / Math.max(longest, 1)), byWidth, text.length > 28 ? 34 : 50));
  return { fontSize: size, lineHeight: Math.round(size * 1.28) };
}

/** Cartão final: o ano inteiro num quadro só, do jeito que a pessoa vai querer tirar print. */
function Summary({ review, cityName }: { review: YearReview; cityName?: string | null }) {
  const rows: { icon: React.ComponentProps<typeof Icon>["name"]; label: string; value: string }[] = [
    { icon: "bag-handle", label: "Pedidos", value: plural(review.orders, "pedido", "pedidos") },
  ];
  if (review.top_store) rows.push({ icon: "storefront", label: "Loja do ano", value: review.top_store.name.replace(/\s*\(teste\)$/, "") });
  if (review.top_item && review.top_item.quantity > 1) rows.push({ icon: "heart", label: "Mais pedido", value: review.top_item.name });
  if ((review.saved_cents ?? 0) > 0) rows.push({ icon: "pricetag", label: "Economia", value: formatBRL(review.saved_cents ?? 0) });
  if (review.top_percent != null && review.top_percent <= 50) rows.push({ icon: "trophy", label: cityName ? `Em ${cityName}` : "Na cidade", value: `Top ${review.top_percent}%` });
  return (
    <PopIn style={s.card}>
      <T v="title" style={{ color: theme.accentText, fontSize: font.sm, letterSpacing: 1 }}>{BRAND_NAME.toUpperCase()}</T>
      <T v="h1" style={{ fontFamily: fonts.heavy, fontSize: font.x4, color: theme.ink }}>Meu {review.year}</T>
      <View style={{ gap: 12, marginTop: 6 }}>
        {rows.map((r) => (
          <View key={r.label} style={s.row}>
            <View style={s.rowIcon}><Icon name={r.icon} size={17} color={theme.accent} /></View>
            <View style={{ flex: 1 }}>
              <T v="small" style={{ color: theme.inkMuted }}>{r.label}</T>
              <T v="title" style={{ color: theme.ink, fontSize: font.base }} lines={1}>{r.value}</T>
            </View>
          </View>
        ))}
      </View>
    </PopIn>
  );
}

/** Texto que sobe e aparece. */
function Rise({ children, delay }: { children: React.ReactNode; delay: number }) {
  const reduce = useReduceMotion();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    const a = Animated.timing(v, { toValue: 1, duration: 420, delay, easing: Easing.out(Easing.cubic), useNativeDriver: native });
    a.start();
    return () => a.stop();
  }, [v, delay, reduce]);
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }}>{children}</Animated.View>;
}

/** Número que sobe de zero até o valor. */
function CountUp({ to, style }: { to: number; style: React.ComponentProps<typeof T>["style"] }) {
  const reduce = useReduceMotion();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const v = new Animated.Value(0);
    const id = v.addListener(({ value }) => setN(Math.round(value)));
    const a = Animated.timing(v, { toValue: to, duration: 1300, delay: 250, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    a.start();
    return () => { a.stop(); v.removeListener(id); };
  }, [to, reduce]);
  return <T v="h1" style={style}>{(reduce ? to : n).toLocaleString("pt-BR")}</T>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.ink, overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  taps: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row" },
  bars: { flexDirection: "row", gap: 4, paddingHorizontal: 12, paddingTop: 10 },
  bar: { flex: 1, height: 3, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.3)", overflow: "hidden" },
  barFill: { height: 3, backgroundColor: theme.onColor, borderRadius: radius.pill },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 12 },
  close: { width: 36, height: 36, borderRadius: radius.pill, backgroundColor: "rgba(0,0,0,0.28)", alignItems: "center", justifyContent: "center" },
  body: { flex: 1, justifyContent: "center", overflow: "hidden" },
  // flexShrink 0: mede a altura inteira do conteúdo, mesmo quando passa do espaço
  bodyInner: { flexShrink: 0, paddingHorizontal: 28, paddingVertical: 12, gap: 14 },
  eyebrow: { color: "rgba(255,255,255,0.85)", fontSize: font.lg },
  big: { color: theme.onColor, fontFamily: fonts.heavy, fontSize: font.display, lineHeight: Math.round(font.display * 1.28), letterSpacing: -1 },
  huge: { fontSize: fs(112), lineHeight: fs(136), letterSpacing: -4 },
  text: { color: theme.onColor, fontSize: font.lg, lineHeight: fs(27) },
  foot: { paddingHorizontal: 24, paddingBottom: 20, gap: 10, minHeight: 76, justifyContent: "flex-end" },
  hint: { color: "rgba(255,255,255,0.7)", textAlign: "center" },
  again: { alignItems: "center", justifyContent: "center", minHeight: 44 },
  card: { backgroundColor: theme.onColor, borderRadius: radius.xl, padding: 24, gap: 6, shadowColor: theme.shadow, shadowOpacity: 0.3, shadowRadius: 30, shadowOffset: { width: 0, height: 14 }, elevation: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowIcon: { width: 38, height: 38, borderRadius: radius.pill, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  emptyTitle: { color: theme.onColor, textAlign: "center", fontFamily: fonts.heavy, fontSize: font.x3 },
  emptyText: { color: theme.onColor, textAlign: "center", fontSize: font.base, lineHeight: fs(23), marginBottom: 8 },
});

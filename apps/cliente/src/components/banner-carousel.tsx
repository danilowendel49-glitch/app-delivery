import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View, type ScrollView } from "react-native";
import type { ComponentRef } from "react";
import { theme, font, fonts, radius, decor } from "../theme";
import { HScroll } from "./hscroll";
import { T } from "./ui";

export type Banner = { id: string; image_url: string | null; title: string | null; subtitle: string | null; cta_label: string | null; store_id: string | null; coupon_code: string | null };

const GAP = 12;

/**
 * Banners da cidade: um por vez, na largura da tela, encaixando no lugar ao soltar,
 * com as bolinhas embaixo dizendo em qual está. Antes o próximo banner aparecia cortado do lado.
 */
export function BannerCarousel({ banners, compact, hero, top }: { banners: Banner[]; compact?: boolean; hero?: boolean;
  /** Banner colado no topo da tela: altura, espaço livre em cima (câmera e botões) e embaixo (curva), e se o canto de baixo é reto */
  top?: { height: number; padTop: number; padBottom: number; flat?: boolean } }) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const gap = hero ? 0 : GAP;
  const step = width + gap;
  const touched = useRef(0);

  // Passa sozinho a cada 4 s; para por 8 s depois que o cliente mexe
  useEffect(() => {
    if (banners.length < 2 || width === 0) return;
    const t = setInterval(() => {
      if (Date.now() - touched.current < 8000) return;
      setIndex((i) => {
        const next = (i + 1) % banners.length;
        ref.current?.scrollTo({ x: next * step, animated: true });
        return next;
      });
    }, 4000);
    return () => clearInterval(t);
  }, [banners.length, width, step]);

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 10 }}>
      {width > 0 && (
        <HScroll
          ref={ref}
          pageWidth={step}
          // No navegador o encaixe é o "pagingEnabled" (cada banner tem a largura da tela); no celular, snapToInterval
          pagingEnabled={Platform.OS === "web"}
          snapToInterval={Platform.OS === "web" ? undefined : step}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          contentContainerStyle={{ gap }}
          scrollEventThrottle={32}
          onScrollBeginDrag={() => { touched.current = Date.now(); }}
          onTouchStart={() => { touched.current = Date.now(); }}
          onPointerDown={() => { touched.current = Date.now(); }}
          onScroll={(e) => setIndex(Math.max(0, Math.min(banners.length - 1, Math.round(e.nativeEvent.contentOffset.x / step))))}
        >
          {banners.map((b) => (
            <Pressable key={b.id} style={[s.banner, compact && s.compact, hero && s.hero, top && { height: top.height }, top?.flat && s.flat, { width }]} accessibilityRole="button"
              accessibilityLabel={[b.title, b.subtitle].filter(Boolean).join(". ") || "Promoção"}
              onPress={() => (b.store_id ? router.push({ pathname: "/loja/[id]", params: { id: b.store_id } }) : router.push("/buscar"))}>
              {b.image_url ? <Image source={b.image_url} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : null}
              {b.title || b.subtitle ? (
                <View style={[s.text, b.image_url ? s.shade : null, hero && s.heroText, top && { paddingTop: top.padTop, paddingBottom: top.padBottom + 22 }]}>
                  {b.title ? <T v="small" style={s.kicker}>{b.title}</T> : null}
                  {b.subtitle ? <T v="h2" style={{ color: theme.onColor, fontSize: hero ? 19 : compact ? 17 : 18 }} lines={2}>{b.subtitle.replace(/R\$ /g, "R$\u00a0")}</T> : null}
                  {b.coupon_code ? <T v="small" style={{ color: theme.onColor }}>Use o cupom {b.coupon_code}</T> : null}
                  {b.cta_label ? <View style={s.cta}><T v="title" style={{ color: theme.onColor, fontSize: font.sm }}>{b.cta_label}</T></View> : null}
                </View>
              ) : null}
            </Pressable>
          ))}
        </HScroll>
      )}
      {banners.length > 1 && (
        <View style={[s.dots, hero && s.heroDots, top && { bottom: top.padBottom + 6 }]} accessibilityRole="adjustable" accessibilityLabel={`Banner ${index + 1} de ${banners.length}`}>
          {banners.map((b, i) => (
            <Pressable key={b.id} style={s.dotHit} onPress={() => ref.current?.scrollTo({ x: i * step, animated: true })}
              accessibilityLabel={`Ir para o banner ${i + 1}`}>
              <View style={[s.dot, i === index && s.dotOn, hero && s.dotLight, hero && i === index && s.dotLightOn]} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  banner: { height: 156, borderRadius: radius.lg, overflow: "hidden", backgroundColor: decor.photoBack },
  // Banner menor que "flutua" sobre o topo laranja: fica na primeira tela, em destaque
  compact: { height: 176 },
  // Banner de ponta a ponta no topo, com endereço, busca e perfil por cima
  hero: { height: 228, borderRadius: 0, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  heroText: { justifyContent: "flex-end", paddingBottom: 30, paddingTop: 56, backgroundColor: "rgba(27,27,31,0.55)" },
  flat: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  heroDots: { position: "absolute", left: 0, right: 0, bottom: 12 },
  // Área de toque maior que a bolinha (no navegador o hitSlop não vale), sem mudar o desenho
  dotHit: { paddingHorizontal: 8, paddingVertical: 12, marginVertical: -12 },
  text: { flex: 1, padding: 18, gap: 4, justifyContent: "center" },
  shade: { backgroundColor: "rgba(27,27,31,0.55)" },
  kicker: { color: theme.onColor, fontFamily: fonts.bold, textTransform: "uppercase", letterSpacing: 0.4 },
  cta: { alignSelf: "flex-start", backgroundColor: theme.accent, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6, marginTop: 4 },
  dots: { flexDirection: "row", justifyContent: "center", marginHorizontal: -8 },
  dot: { width: 6, height: 6, borderRadius: radius.pill, backgroundColor: theme.control },
  dotOn: { width: 18, backgroundColor: theme.accent },
  dotLight: { backgroundColor: "rgba(255,255,255,0.45)" },
  dotLightOn: { backgroundColor: theme.onColor },
});

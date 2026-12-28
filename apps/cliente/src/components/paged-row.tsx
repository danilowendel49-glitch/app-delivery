import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View, type ScrollView } from "react-native";
import { theme, radius } from "../theme";
import { HScroll } from "./hscroll";

const GAP = 12;

/**
 * Fileira de cartões que rola para o lado mostrando sempre cartões INTEIROS
 * (2 por vez), encaixando no lugar ao soltar e com bolinhas embaixo.
 * Antes os cartões ficavam cortados na beira da tela e o nome com "…".
 */
export function PagedRow<T>({ items, render, keyOf, perView = 2, label }: {
  items: T[];
  render: (item: T, width: number) => ReactNode;
  keyOf: (item: T) => string;
  perView?: number;
  label: string;
}) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const cardW = width > 0 ? (width - GAP * (perView - 1)) / perView : 0;
  const step = cardW + GAP;
  const pageStep = step * perView;
  const pages = Math.ceil(items.length / perView);

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 10 }}>
      {width > 0 && (
        <HScroll
          ref={ref}
          pageWidth={pageStep}
          pagingEnabled={Platform.OS === "web"}
          snapToInterval={Platform.OS === "web" ? undefined : pageStep}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          contentContainerStyle={{ gap: GAP }}
          scrollEventThrottle={32}
          onScroll={(e) => setPage(Math.max(0, Math.min(pages - 1, Math.round(e.nativeEvent.contentOffset.x / pageStep))))}
        >
          {items.map((it) => (
            <View key={keyOf(it)} style={{ width: cardW }}>{render(it, cardW)}</View>
          ))}
        </HScroll>
      )}
      {pages > 1 && (
        <View style={s.dots} accessibilityRole="adjustable" accessibilityLabel={`${label}: página ${page + 1} de ${pages}`}>
          {Array.from({ length: pages }, (_, i) => (
            <Pressable key={i} hitSlop={8} onPress={() => ref.current?.scrollTo({ x: i * pageStep, animated: true })}
              accessibilityLabel={`Ir para a página ${i + 1}`}>
              <View style={[s.dot, i === page && s.dotOn]} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  dots: { flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: radius.pill, backgroundColor: theme.control },
  dotOn: { width: 18, backgroundColor: theme.accent },
});

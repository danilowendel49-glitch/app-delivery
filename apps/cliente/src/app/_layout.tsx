import { PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold, useFonts } from "@expo-google-fonts/plus-jakarta-sans";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { installWebFrame } from "@app/shared";
import { useEffect, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { startAnalytics } from "../lib/analytics";
import { CartProvider } from "../lib/cart";
import { CityProvider } from "../lib/city";
import { LiveOrderSync } from "../lib/live-order";
import { PushRegistrar } from "../lib/push";
import { SessionProvider } from "../lib/session";
import { APP_MAX_WIDTH, theme, radius } from "../theme";
import { withMonitoring } from "../lib/monitor";
import { WebTopBar } from "../components/web-top-bar";
import { NARROW_PAGE, useWide, WIDE_PAGE } from "../lib/wide";

installWebFrame();

function RootLayout() {
  const wide = useWide();
  const [loaded] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold });
  useEffect(() => { startAnalytics(); }, []);
  if (!loaded) return null;
  return (
    <SessionProvider>
      <PushRegistrar />
      <LiveOrderSync />
      <CityProvider>
        <CartProvider>
          {/* No celular ocupa a tela toda. No navegador do computador vira site: menu em cima e páginas largas */}
          <StatusBar style={theme.statusBar} />
          <View style={{ flex: 1, backgroundColor: wide ? theme.background : theme.page, alignItems: "center" }}>
          {wide ? <WebTopBar /> : null}
          <View style={{ flex: 1, width: "100%", maxWidth: wide ? undefined : APP_MAX_WIDTH, backgroundColor: theme.background, overflow: "hidden" }}>
          <Stack
            screenOptions={{ headerShown: false, contentStyle: { backgroundColor: wide ? "transparent" : theme.background } }}
            screenLayout={wide ? ({ route, children }) => <WideScreen name={route.name}>{children}</WideScreen> : undefined}
          >
            <Stack.Screen name="produto/[id]" options={{ presentation: wide ? "transparentModal" : "modal" }} />
            <Stack.Screen name="sacola" options={{ presentation: wide ? "transparentModal" : "modal" }} />
            <Stack.Screen name="checkout" options={{ presentation: "modal" }} />
            <Stack.Screen name="enderecos" options={{ presentation: wide ? "transparentModal" : "modal" }} />
            <Stack.Screen name="carteira" options={{ presentation: wide ? "transparentModal" : "modal" }} />
            <Stack.Screen name="premios" options={{ presentation: wide ? "transparentModal" : "modal" }} />
            <Stack.Screen name="sugestao" options={{ presentation: wide ? "transparentModal" : "modal" }} />
            <Stack.Screen name="assistente" />
            <Stack.Screen name="retrospectiva" options={{ presentation: "fullScreenModal", animation: "fade" }} />
          </Stack>
          {/* Sem botão de ajuda flutuante (cobria textos e botões em várias telas). Como nos apps grandes,
              a ajuda fica no Perfil ("Precisa de ajuda?") e dentro de cada pedido. */}
          </View>
          </View>
        </CartProvider>
      </CityProvider>
    </SessionProvider>
  );
}

/** Telas que no computador abrem numa janela no meio, por cima da página (como o produto no iFood). */
const DIALOGS = new Set(["produto/[id]", "enderecos", "carteira", "premios", "sugestao"]);
/** Telas que usam a largura toda do site; as outras ficam numa coluna de leitura no meio. */
const FULL = new Set(["(tabs)", "loja/[id]", "buscar", "retrospectiva"]);

/** Como cada tela aparece no computador: janela no meio, sacola na lateral direita ou página centralizada. */
function WideScreen({ name, children }: { name: string; children: ReactNode }) {
  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  if (DIALOGS.has(name) || name === "sacola") {
    const side = name === "sacola";
    return (
      <View style={[StyleSheet.absoluteFill, side ? w.sideWrap : w.dialogWrap]}>
        <Pressable style={[StyleSheet.absoluteFill, w.backdrop]} onPress={close} accessibilityRole="button" accessibilityLabel="Fechar" />
        <View style={side ? w.side : w.dialog} accessibilityViewIsModal>{children}</View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, alignItems: "center", backgroundColor: theme.background }}>
      <View style={{ flex: 1, width: "100%", maxWidth: FULL.has(name) ? WIDE_PAGE : NARROW_PAGE }}>{children}</View>
    </View>
  );
}

const w = StyleSheet.create({
  backdrop: { backgroundColor: "rgba(12,12,16,0.5)" },
  dialogWrap: { alignItems: "center", justifyContent: "center", padding: 24 },
  dialog: { width: "100%", maxWidth: 600, height: "92%", maxHeight: 860, borderRadius: radius.lg, overflow: "hidden", backgroundColor: theme.background,
    shadowColor: theme.shadow, shadowOpacity: 0.25, shadowRadius: 30, shadowOffset: { width: 0, height: 12 } },
  sideWrap: { alignItems: "flex-end" },
  side: { width: 440, height: "100%", backgroundColor: theme.background, shadowColor: theme.shadow, shadowOpacity: 0.2, shadowRadius: 24 },
});

export default withMonitoring(RootLayout);

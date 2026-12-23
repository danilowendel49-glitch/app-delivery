import { PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold, useFonts } from "@expo-google-fonts/plus-jakarta-sans";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { installWebFrame } from "@app/shared";
import { useEffect } from "react";
import { View } from "react-native";
import { startAnalytics } from "../lib/analytics";
import { CartProvider } from "../lib/cart";
import { CityProvider } from "../lib/city";
import { LiveOrderSync } from "../lib/live-order";
import { PushRegistrar } from "../lib/push";
import { SessionProvider } from "../lib/session";
import { APP_MAX_WIDTH, theme } from "../theme";
import { withMonitoring } from "../lib/monitor";
import { HelpButton } from "../components/help-button";

installWebFrame();

function RootLayout() {
  const [loaded] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold });
  useEffect(() => { startAnalytics(); }, []);
  if (!loaded) return null;
  return (
    <SessionProvider>
      <PushRegistrar />
      <LiveOrderSync />
      <CityProvider>
        <CartProvider>
          {/* No celular ocupa a tela toda; no computador fica do tamanho de um celular, no meio */}
          <StatusBar style={theme.statusBar} />
          <View style={{ flex: 1, backgroundColor: theme.page, alignItems: "center" }}>
          <View style={{ flex: 1, width: "100%", maxWidth: APP_MAX_WIDTH, backgroundColor: theme.background, overflow: "hidden" }}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}>
            <Stack.Screen name="produto/[id]" options={{ presentation: "modal" }} />
            <Stack.Screen name="sacola" options={{ presentation: "modal" }} />
            <Stack.Screen name="checkout" options={{ presentation: "modal" }} />
            <Stack.Screen name="enderecos" options={{ presentation: "modal" }} />
            <Stack.Screen name="carteira" options={{ presentation: "modal" }} />
            <Stack.Screen name="premios" options={{ presentation: "modal" }} />
            <Stack.Screen name="sugestao" options={{ presentation: "modal" }} />
            <Stack.Screen name="assistente" />
            <Stack.Screen name="retrospectiva" options={{ presentation: "fullScreenModal", animation: "fade" }} />
          </Stack>
          {/* "Precisa de ajuda?" em todas as telas */}
          <HelpButton />
          </View>
          </View>
        </CartProvider>
      </CityProvider>
    </SessionProvider>
  );
}

export default withMonitoring(RootLayout);

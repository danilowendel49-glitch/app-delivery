import { PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold, useFonts } from "@expo-google-fonts/plus-jakarta-sans";
import { installWebFrame } from "@app/shared";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { OfferSheet } from "../components/offer-sheet";
import { PartnerProvider } from "../lib/partner";
import { PushRegistrar } from "../lib/push";
import { SessionProvider } from "../lib/session";
import { StoreProvider } from "../lib/store";
import { APP_MAX_WIDTH, theme } from "../theme";
import { withMonitoring } from "../lib/monitor";

installWebFrame();

function RootLayout() {
  const [loaded] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold });
  if (!loaded) return null;
  return (
    <SessionProvider>
      <StoreProvider>
      <PartnerProvider>
        <StatusBar style={theme.statusBar} />
        <PushRegistrar />
        {/* No celular ocupa a tela toda; no computador fica do tamanho de um celular, no meio */}
        <View style={{ flex: 1, backgroundColor: theme.page, alignItems: "center" }}>
          <View style={{ flex: 1, width: "100%", maxWidth: APP_MAX_WIDTH, backgroundColor: theme.background, overflow: "hidden" }}>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }} />
            {/* A oferta aparece por cima de qualquer tela, até no meio de uma entrega (dá para pegar a 2ª) */}
            <OfferSheet />
          </View>
        </View>
      </PartnerProvider>
      </StoreProvider>
    </SessionProvider>
  );
}

export default withMonitoring(RootLayout);

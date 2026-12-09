import { PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, useFonts } from "@expo-google-fonts/plus-jakarta-sans";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { PartnerProvider } from "../lib/partner";
import { SessionProvider } from "../lib/session";
import { theme } from "../theme";

export default function RootLayout() {
  const [loaded] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_700Bold });
  if (!loaded) return null;
  return (
    <SessionProvider>
      <PartnerProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }} />
      </PartnerProvider>
    </SessionProvider>
  );
}

import { PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, useFonts } from "@expo-google-fonts/plus-jakarta-sans";
import { Stack } from "expo-router";
import { CartProvider } from "../lib/cart";
import { CityProvider } from "../lib/city";
import { SessionProvider } from "../lib/session";
import { theme } from "../theme";

export default function RootLayout() {
  const [loaded] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_700Bold });
  if (!loaded) return null;
  return (
    <SessionProvider>
      <CityProvider>
        <CartProvider>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}>
            <Stack.Screen name="produto/[id]" options={{ presentation: "modal" }} />
            <Stack.Screen name="sacola" options={{ presentation: "modal" }} />
            <Stack.Screen name="checkout" options={{ presentation: "modal" }} />
            <Stack.Screen name="enderecos" options={{ presentation: "modal" }} />
          </Stack>
        </CartProvider>
      </CityProvider>
    </SessionProvider>
  );
}

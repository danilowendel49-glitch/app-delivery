import { PlusJakartaSans_400Regular, PlusJakartaSans_700Bold, useFonts } from "@expo-google-fonts/plus-jakarta-sans";
import { Stack } from "expo-router";

export default function RootLayout() {
  const [loaded] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_700Bold });
  if (!loaded) return null;
  return <Stack screenOptions={{ headerShown: false }} />;
}

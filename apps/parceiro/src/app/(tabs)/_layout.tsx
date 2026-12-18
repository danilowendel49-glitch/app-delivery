import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { View } from "react-native";
import { OfferSheet } from "../../components/offer-sheet";
import { Loading } from "../../components/ui";
import { useSession } from "../../lib/session";
import { theme } from "../../theme";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => function TabIcon({ color }: { color: import("react-native").ColorValue }) {
  return <Ionicons name={name} size={22} color={color as string} />;
};

export default function TabsLayout() {
  const { session, loading } = useSession();
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/entrar" />;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.accentSoft,
          tabBarInactiveTintColor: theme.muted,
          tabBarLabelStyle: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 11 },
          tabBarStyle: { backgroundColor: theme.background, borderTopColor: theme.surface2, height: 72, paddingTop: 8, paddingBottom: 10 },
          sceneStyle: { backgroundColor: theme.background },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Mapa", tabBarIcon: icon("map-outline") }} />
        <Tabs.Screen name="carteira" options={{ title: "Carteira", tabBarIcon: icon("wallet-outline") }} />
        <Tabs.Screen name="metas" options={{ title: "Metas", tabBarIcon: icon("trophy-outline") }} />
        <Tabs.Screen name="perfil" options={{ title: "Perfil", tabBarIcon: icon("person-outline") }} />
      </Tabs>
      <OfferSheet />
    </View>
  );
}

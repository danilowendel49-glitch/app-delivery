import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { Loading } from "../../components/ui";
import { useCity } from "../../lib/city";
import { useSession } from "../../lib/session";
import { theme } from "../../theme";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => function TabIcon({ color }: { color: import("react-native").ColorValue }) {
  return <Ionicons name={name} size={22} color={color as string} />;
};

export default function TabsLayout() {
  const { session, loading } = useSession();
  const { status } = useCity();
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/entrar" />;
  if (status === "choose") return <Redirect href="/cidade" />;
  if (status === "loading") return <Loading />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.muted,
        tabBarLabelStyle: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 11 },
        tabBarStyle: { backgroundColor: theme.surface, borderTopColor: theme.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Início", tabBarIcon: icon("home-outline") }} />
      <Tabs.Screen name="buscar" options={{ title: "Buscar", tabBarIcon: icon("search-outline") }} />
      <Tabs.Screen name="pedidos" options={{ title: "Pedidos", tabBarIcon: icon("receipt-outline") }} />
      <Tabs.Screen name="perfil" options={{ title: "Perfil", tabBarIcon: icon("person-outline") }} />
    </Tabs>
  );
}

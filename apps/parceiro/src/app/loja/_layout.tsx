// Área da loja no app empresarial (para a loja que não usa computador).
import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { View } from "react-native";
import { Loading } from "../../components/ui";
import { useSession } from "../../lib/session";
import { useStore } from "../../lib/store";
import { theme } from "../../theme";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => function TabIcon({ color }: { color: import("react-native").ColorValue }) {
  return <Ionicons name={name} size={22} color={color as string} />;
};

export default function StoreLayout() {
  const { session, loading } = useSession();
  const { store } = useStore();
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/entrar" />;
  if (store === undefined) return <Loading />;
  if (store === null) return <Redirect href="/" />;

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
        <Tabs.Screen name="index" options={{ title: "Pedidos", tabBarIcon: icon("receipt-outline") }} />
        <Tabs.Screen name="conta" options={{ title: "Loja", tabBarIcon: icon("storefront-outline") }} />
      </Tabs>
    </View>
  );
}

// Área da loja no app empresarial (para a loja que não usa computador).
import { Ionicons } from "@expo/vector-icons";
import type { StoreScreen } from "@app/shared";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StoreNotices } from "../../components/store-notices";
import { Loading } from "../../components/ui";
import { useSession } from "../../lib/session";
import { useStore } from "../../lib/store";
import { theme, font, fonts } from "../../theme";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => function TabIcon({ color }: { color: import("react-native").ColorValue }) {
  return <Ionicons name={name} size={22} color={color as string} />;
};

export default function StoreLayout() {
  const { session, loading } = useSession();
  const { store } = useStore();
  // Espaço dos botões do Android (ou da barrinha do iPhone) somado à barra, para os nomes não ficarem por baixo deles
  const insets = useSafeAreaInsets();
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/entrar" />;
  if (store === undefined) return <Loading />;
  if (store === null) return <Redirect href="/" />;
  const can = (screen: StoreScreen) => store.screens.includes(screen);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.accentSoft,
          tabBarInactiveTintColor: theme.muted,
          tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: font.xs },
          tabBarAllowFontScaling: false,
          tabBarStyle: { backgroundColor: theme.background, borderTopColor: theme.surface2, height: 72 + insets.bottom, paddingTop: 8, paddingBottom: 10 + insets.bottom },
          sceneStyle: { backgroundColor: theme.background },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Pedidos", tabBarIcon: icon("receipt-outline") }} />
        {/* Cada aba aparece só para quem o dono liberou a tela em Equipe (o dono vê todas) */}
        <Tabs.Screen name="cardapio" options={{ title: "Cardápio", tabBarIcon: icon("fast-food-outline"), href: can("cardapio") ? undefined : null }} />
        <Tabs.Screen name="hoje" options={{ title: "Hoje", tabBarIcon: icon("stats-chart-outline"), href: can("numeros") || can("avaliacoes") ? undefined : null }} />
        <Tabs.Screen name="repasses" options={{ title: "Repasses", tabBarIcon: icon("wallet-outline"), href: can("repasses") ? undefined : null }} />
        <Tabs.Screen name="conta" options={{ title: "Loja", tabBarIcon: icon("storefront-outline") }} />
      </Tabs>
      <StoreNotices storeId={store.id} />
    </View>
  );
}

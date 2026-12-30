import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Loading } from "../../components/ui";
import { useSession } from "../../lib/session";
import { useStore } from "../../lib/store";
import { theme, font, fonts } from "../../theme";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => function TabIcon({ color }: { color: import("react-native").ColorValue }) {
  return <Ionicons name={name} size={22} color={color as string} />;
};

export default function TabsLayout() {
  const { session, loading } = useSession();
  const { store } = useStore();
  // Espaço dos botões do Android (ou da barrinha do iPhone) somado à barra, para os nomes não ficarem por baixo deles
  const insets = useSafeAreaInsets();
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/entrar" />;
  // Acesso de loja abre direto a área da loja; os outros seguem para as entregas
  if (store === undefined) return <Loading />;
  if (store) return <Redirect href="/loja" />;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.accentSoft,
          tabBarInactiveTintColor: theme.muted,
          tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: font.xs },
          tabBarAllowFontScaling: false,
          tabBarLabelPosition: "below-icon",
          tabBarStyle: { backgroundColor: theme.background, borderTopColor: theme.surface2, height: 72 + insets.bottom, paddingTop: 8, paddingBottom: 10 + insets.bottom },
          sceneStyle: { backgroundColor: theme.background },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Início", tabBarIcon: icon("home-outline") }} />
        {/* Escala retirada por enquanto (Danilo, 20/12): a tela continua no código, só não aparece na barra. */}
        <Tabs.Screen name="escala" options={{ href: null }} />
        <Tabs.Screen name="carteira" options={{ title: "Carteira", tabBarIcon: icon("wallet-outline") }} />
        <Tabs.Screen name="metas" options={{ title: "Metas", tabBarIcon: icon("trophy-outline") }} />
        <Tabs.Screen name="perfil" options={{ title: "Perfil", tabBarIcon: icon("person-outline") }} />
      </Tabs>
    </View>
  );
}

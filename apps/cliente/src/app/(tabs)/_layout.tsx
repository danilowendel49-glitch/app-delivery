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

/** Menu de baixo igual ao de hoje: Início, Promoções, Fidelidade e Pedidos. Quem só olha não precisa entrar. */
export default function TabsLayout() {
  const { loading, needsSignup } = useSession();
  const { status } = useCity();
  if (loading) return <Loading />;
  if (needsSignup) return <Redirect href="/entrar" />;
  if (status === "choose") return <Redirect href="/cidade" />;
  if (status === "loading") return <Loading />;

  return (
    <Tabs
      // Voltar do celular (e do navegador) passa pelas abas que o cliente abriu antes de sair do app
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accentText,
        tabBarInactiveTintColor: theme.muted,
        tabBarLabelStyle: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 12 },
        tabBarStyle: { backgroundColor: theme.surface, borderTopColor: theme.border, minHeight: 60 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Início", tabBarIcon: icon("home-outline") }} />
      <Tabs.Screen name="promocoes" options={{ title: "Promoções", tabBarIcon: icon("pricetags-outline") }} />
      <Tabs.Screen name="fidelidade" options={{ title: "Fidelidade", tabBarIcon: icon("wallet-outline") }} />
      <Tabs.Screen name="pedidos" options={{ title: "Pedidos", tabBarIcon: icon("receipt-outline") }} />
    </Tabs>
  );
}

import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { Loading } from "../../components/ui";
import { useCity } from "../../lib/city";
import { useSession } from "../../lib/session";
import { NARROW_PAGE, useWide } from "../../lib/wide";
import { theme, font, fonts } from "../../theme";
import { View } from "react-native";

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => function TabIcon({ color }: { color: import("react-native").ColorValue }) {
  return <Ionicons name={name} size={22} color={color as string} />;
};

/** Menu de baixo igual ao de hoje: Início, Promoções, Fidelidade e Pedidos. Quem só olha não precisa entrar. */
export default function TabsLayout() {
  const { loading, needsSignup } = useSession();
  const { status } = useCity();
  const wide = useWide();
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
        sceneStyle: { backgroundColor: theme.background },
        tabBarActiveTintColor: theme.accentText,
        tabBarInactiveTintColor: theme.muted,
        tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: font.xs },
        // Celular deitado: o rótulo continua embaixo do ícone (ao lado, "Promoções" ficava cortado)
        tabBarLabelPosition: "below-icon",
        tabBarStyle: wide ? { display: "none" } : { backgroundColor: theme.surface, borderTopColor: theme.border, minHeight: 60 },
      }}
      // No computador o menu fica em cima (WebTopBar); Fidelidade e Pedidos ficam numa coluna no meio
      screenLayout={wide ? ({ route, children }) => (route.name === "fidelidade" || route.name === "pedidos"
        ? <View style={{ flex: 1, width: "100%", maxWidth: NARROW_PAGE, alignSelf: "center" }}>{children}</View>
        : children) : undefined}
    >
      <Tabs.Screen name="index" options={{ title: "Início", tabBarIcon: icon("home-outline") }} />
      <Tabs.Screen name="promocoes" options={{ title: "Promoções", tabBarIcon: icon("pricetags-outline") }} />
      <Tabs.Screen name="fidelidade" options={{ title: "Fidelidade", tabBarIcon: icon("wallet-outline") }} />
      <Tabs.Screen name="pedidos" options={{ title: "Pedidos", tabBarIcon: icon("receipt-outline") }} />
    </Tabs>
  );
}

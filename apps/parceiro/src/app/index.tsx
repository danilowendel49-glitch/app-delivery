import { BRAND_NAME, formatBRL } from "@app/shared";
import { colors, radius, spacing } from "@app/ui";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

/** Tela provisória da etapa 1, no tema escuro do app do parceiro. */
export default function Home() {
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <Text style={styles.brand}>{BRAND_NAME} Parceiro</Text>
      <View style={styles.card}>
        <Text style={styles.title}>Você está offline</Text>
        <Text style={styles.body}>Ganhos hoje: {formatBRL(0)}</Text>
        <Text style={styles.body}>Ofertas e rotas entram na etapa 7.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.partnerBackground, padding: spacing.xl, gap: spacing.lg },
  brand: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 28, color: colors.accent },
  card: { backgroundColor: "#22242A", borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 20, color: colors.partnerText },
  body: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 15, color: "#A9AAB2" },
});

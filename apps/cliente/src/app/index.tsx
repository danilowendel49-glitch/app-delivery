import { BRAND_NAME, formatBRL } from "@app/shared";
import { colors, radius, spacing } from "@app/ui";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

/** Tela provisória da etapa 1: só prova que o app abre e usa os pacotes compartilhados. */
export default function Home() {
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <Text style={styles.brand}>{BRAND_NAME}</Text>
      <View style={styles.card}>
        <Text style={styles.title}>App do cliente</Text>
        <Text style={styles.body}>Base pronta. A vitrine entra na etapa 4.</Text>
        <Text style={styles.price}>Frete grátis acima de {formatBRL(4000)}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: spacing.xl, gap: spacing.lg },
  brand: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 28, color: colors.accent },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  title: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 20, color: colors.text },
  body: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 15, color: colors.muted },
  price: { fontFamily: "PlusJakartaSans_700Bold", fontSize: 15, color: colors.accent },
});

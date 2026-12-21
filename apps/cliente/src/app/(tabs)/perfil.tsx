import { BRAND_NAME, formatPhoneBR } from "@app/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, T } from "../../components/ui";
import { useCart } from "../../lib/cart";
import { useCity } from "../../lib/city";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

export default function Perfil() {
  const { session } = useSession();
  const { city } = useCity();
  const { clear } = useCart();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top"]}>
      <View style={{ padding: 16, gap: 12 }}>
        <T v="h1">Perfil</T>
        <View style={s.card}>
          <T v="title">{session?.user.phone ? formatPhoneBR(`+${session.user.phone}`) : "Sem telefone"}</T>
        </View>
        <Pressable onPress={() => router.push("/carteira")} style={[s.card, s.row]} accessibilityRole="button">
          <Icon name="wallet-outline" color={theme.accent} />
          <View style={{ flex: 1 }}>
            <T v="title">Carteira e cupons</T>
            <T v="small">Saldo de cashback, meus cupons e indique e ganhe</T>
          </View>
          <Icon name="chevron-forward" size={18} />
        </Pressable>
        <Pressable onPress={() => router.push("/premios")} style={[s.card, s.row]} accessibilityRole="button">
          <Icon name="gift-outline" color={theme.accent} />
          <View style={{ flex: 1 }}>
            <T v="title">Roleta e sorteios</T>
            <T v="small">Seus giros, seus números e os prêmios que você ganhou</T>
          </View>
          <Icon name="chevron-forward" size={18} />
        </Pressable>
        <Pressable onPress={() => router.push("/cidade")} style={[s.card, s.row]} accessibilityRole="button">
            <Icon name="location-outline" color={theme.accent} />
            <View style={{ flex: 1 }}>
              <T v="small">Cidade</T>
              <T v="title">{city ? `${city.name} · ${city.state}` : "Escolher"}</T>
            </View>
            <Icon name="chevron-forward" size={18} />
          </Pressable>
        <Button label="Sair" secondary onPress={() => { clear(); void supabase.auth.signOut(); }} />
        <T v="small" style={{ textAlign: "center" }}>{BRAND_NAME}</T>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});

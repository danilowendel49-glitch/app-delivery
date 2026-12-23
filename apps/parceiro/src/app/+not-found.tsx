import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, T } from "../components/ui";
import { theme } from "../theme";

/** Endereço que não existe (link antigo ou digitado errado): explica e leva para o começo. */
export default function NotFound() {
  return (
    <SafeAreaView style={s.screen}>
      <View style={s.box}>
        <Icon name="compass-outline" size={48} color={theme.accent} />
        <T v="h2" style={{ textAlign: "center" }}>Não achamos essa página</T>
        <T v="muted" style={{ textAlign: "center" }}>O link pode estar antigo ou incompleto.</T>
        <Button label="Ir para o começo" onPress={() => router.replace("/")} />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, justifyContent: "center", padding: 24 },
  box: { alignItems: "center", gap: 12 },
});

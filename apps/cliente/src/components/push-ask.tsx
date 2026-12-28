// Tela que explica os avisos antes de o celular perguntar (pesquisa: pedir na hora certa aumenta quem aceita).
// Aparece no acompanhamento do pedido, que é quando o cliente mais quer saber o que está acontecendo.
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { alreadyAsked, askPushPermission, usePushState } from "../lib/push";
import { theme, radius } from "../theme";
import { Button, Icon, T } from "./ui";

export function PushAsk({ context = "pedido" }: { context?: "pedido" | "avisos" }) {
  const [state, refresh] = usePushState();
  const [hidden, setHidden] = useState(context === "pedido");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (context === "pedido") void alreadyAsked().then((asked) => setHidden(asked));
  }, [context]);
  if (state !== "perguntar" || hidden) return null;

  const on = async () => {
    setBusy(true);
    await askPushPermission();
    setBusy(false);
    await refresh();
    setHidden(true);
  };
  return (
    <View style={s.card} accessibilityRole="summary">
      <View style={s.icon}><Icon name="notifications" size={22} color={theme.accent} /></View>
      <View style={{ flex: 1, gap: 6 }}>
        <T v="title">{context === "pedido" ? "Quer saber quando o pedido sair?" : "Ligue os avisos no celular"}</T>
        <T v="muted">Avisamos quando a loja aceitar, quando sair para entrega e quando o entregador estiver chegando. Promoções só se você quiser.</T>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 4 }}>
          <Button label="Ativar avisos" onPress={on} busy={busy} style={{ flex: 1, minHeight: 44 }} />
          {context === "pedido" ? (
            <Pressable onPress={() => setHidden(true)} accessibilityRole="button" hitSlop={8} style={{ padding: 8 }}>
              <T v="muted">Agora não</T>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: "row", gap: 12, backgroundColor: theme.tint, borderRadius: radius.lg, padding: 14 },
  icon: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
});

import { formatBRL } from "@app/shared";
import { StyleSheet, View } from "react-native";
import { theme, radius } from "../theme";
import { Icon, T } from "./ui";

/** Aviso contra o golpe da maquininha: o cliente sabe o valor exato antes de o entregador chegar. */
export function CardOnDeliveryAlert({ totalCents, ownDelivery }: { totalCents: number; ownDelivery?: boolean }) {
  return (
    <View style={s.box} accessibilityRole="alert">
      <Icon name="shield-checkmark-outline" size={22} color={theme.text} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title">{ownDelivery ? "O motoboy da loja" : "O entregador"} vai cobrar {formatBRL(totalCents)}</T>
        <T v="small">Confira o valor na tela da maquininha antes de aproximar o cartão ou digitar a senha. Não pague valor diferente e não passe o cartão duas vezes. Se pedirem, recuse e chame a ajuda do app.</T>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: "row", gap: 10, alignItems: "flex-start", backgroundColor: theme.warnSoft, borderRadius: radius.md, padding: 12 },
});

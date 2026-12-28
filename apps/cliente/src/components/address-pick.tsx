// Escolher um endereço salvo (encomenda e mototáxi). O que já está escolhido do outro lado fica apagado.
import { Pressable, StyleSheet, View } from "react-native";
import { addressLine, addressTitle, type Address } from "../lib/address";
import { theme, font, radius } from "../theme";
import { T } from "./ui";

export function AddressPick({ title, list, value, other, onChange }: { title: string; list: Address[] | null; value: string | null; other: string | null; onChange: (id: string) => void }) {
  return (
    <View style={s.card}>
      <T v="title">{title}</T>
      {list === null ? <T v="small">Carregando endereços…</T> : list.length === 0 ? <T v="small">Cadastre um endereço primeiro.</T> : (
        <View style={{ gap: 8 }}>
          {list.map((a) => (
            <Pressable key={a.id} style={[s.option, value === a.id && s.optionOn, other === a.id && { opacity: 0.45 }]} disabled={other === a.id}
              onPress={() => onChange(a.id)} accessibilityRole="radio" accessibilityState={{ checked: value === a.id, disabled: other === a.id }}>
              <View style={[s.radio, value === a.id && s.radioOn]} />
              <View style={{ flex: 1 }}>
                <T v="title" style={{ fontSize: font.md }}>{addressTitle(a)}</T>
                <T v="small" lines={1}>{addressLine(a)}</T>
              </View>
              {a.lat == null ? <T v="small">sem ponto no mapa</T> : null}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.soft },
  optionOn: { backgroundColor: theme.tint, borderWidth: 1.5, borderColor: theme.accent },
  radio: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderColor: theme.accent, borderWidth: 6 },
});

// Escolher um endereço (encomenda e mototáxi). O que já está escolhido do outro lado fica apagado.
// No mototáxi (`placeKind`), dá para usar um lugar qualquer na hora, sem cadastrar: os últimos ficam na lista por 30 dias.
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { addressLine, addressTitle, type Address } from "../lib/address";
import { theme, font, radius } from "../theme";
import { PlacePicker } from "./place-picker";
import { Icon, T } from "./ui";

const RECENT = 3;

export function AddressPick({ title, list, value, other, onChange, placeKind, onPlace, onForget }: {
  title: string; list: Address[] | null; value: string | null; other: string | null; onChange: (id: string) => void;
  placeKind?: "embarque" | "destino"; onPlace?: (a: Address) => void; onForget?: (id: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const saved = (list ?? []).filter((a) => !a.one_off);
  // Os últimos lugares usados, sem esconder o que está escolhido agora
  const places = placeKind ? (list ?? []).filter((a) => a.one_off).filter((a, i) => i < RECENT || a.id === value) : [];
  const row = (a: Address) => (
    <View key={a.id} style={[s.option, value === a.id && s.optionOn, other === a.id && { opacity: 0.45 }]}>
      <Pressable style={s.main} disabled={other === a.id} onPress={() => onChange(a.id)} accessibilityRole="radio"
        accessibilityState={{ checked: value === a.id, disabled: other === a.id }} accessibilityLabel={`${addressTitle(a)}, ${addressLine(a)}`}>
        <View style={[s.radio, value === a.id && s.radioOn]} />
        <View style={{ flex: 1 }}>
          <T v="title" style={{ fontSize: font.md }}>{addressTitle(a)}</T>
          <T v="small" lines={1}>{a.one_off && !a.label ? a.neighborhoods?.name ?? "Marcado no mapa" : addressLine(a)}</T>
          {a.lat == null ? <T v="small">Sem ponto no mapa</T> : null}
        </View>
      </Pressable>
      {a.one_off && onForget && other !== a.id ? (
        <Pressable onPress={() => onForget(a.id)} style={s.forget} accessibilityRole="button" accessibilityLabel={`Tirar ${addressTitle(a)} da lista`}>
          <Icon name="close" size={18} color={theme.muted} />
        </Pressable>
      ) : null}
    </View>
  );
  return (
    <View style={s.card}>
      <T v="title">{title}</T>
      {picking && placeKind ? (
        <PlacePicker kind={placeKind} onCancel={() => setPicking(false)} onDone={(a) => { setPicking(false); onPlace?.(a); }} />
      ) : (
        <>
          {list === null ? <T v="small">Carregando endereços…</T> : list.length === 0 && !placeKind ? <T v="small">Cadastre um endereço primeiro.</T> : null}
          {saved.length ? <View style={{ gap: 8 }}>{saved.map(row)}</View> : null}
          {places.length ? (
            <View style={{ gap: 8 }}>
              <T v="small">Últimos lugares (somem em 30 dias)</T>
              {places.map(row)}
            </View>
          ) : null}
          {placeKind && list !== null ? (
            <Pressable style={s.other} onPress={() => setPicking(true)} accessibilityRole="button">
              <Icon name="location-outline" size={20} color={theme.accentText} />
              <View style={{ flex: 1 }}>
                <T v="title" style={{ fontSize: font.md, color: theme.accentText }}>{placeKind === "destino" ? "Ir para outro lugar" : "Estou em outro lugar"}</T>
                <T v="small">Escreva ou marque, sem cadastrar</T>
              </View>
              <Icon name="chevron-forward" size={18} color={theme.muted} />
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  option: { flexDirection: "row", alignItems: "center", minHeight: 52, borderRadius: radius.md, backgroundColor: theme.soft },
  optionOn: { backgroundColor: theme.tint, borderWidth: 1.5, borderColor: theme.accent },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingHorizontal: 12, paddingVertical: 8 },
  forget: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  other: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: theme.border },
  radio: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderColor: theme.accent, borderWidth: 6 },
});

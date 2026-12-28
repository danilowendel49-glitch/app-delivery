// Paradas no caminho (até 3) e, na encomenda, ida e volta. Mesmo cartão e mesmas opções do AddressPick.
// Preço (decisões de 26/12): cada parada soma o valor fixo da cidade e os km a mais; a volta custa uma % da ida.
import { formatBRL } from "@app/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { addressLine, addressTitle, type Address } from "../lib/address";
import { theme, font, radius } from "../theme";
import { Icon, T } from "./ui";

export const MAX_STOPS = 3;

export function StopsPicker({ list, from, to, stops, onChange, stopCents, roundTrip, onRoundTrip, roundTripBp }: {
  list: Address[] | null; from: string | null; to: string | null; stops: string[]; onChange: (ids: string[]) => void;
  stopCents?: number | null; roundTrip?: boolean; onRoundTrip?: (v: boolean) => void; roundTripBp?: number | null;
}) {
  const [adding, setAdding] = useState(false);
  const byId = new Map((list ?? []).map((a) => [a.id, a]));
  const last = stops.length ? stops[stops.length - 1] : from;
  // Não deixa repetir o endereço anterior nem o destino como última parada
  const options = (list ?? []).filter((a) => a.id !== last && a.id !== to && a.lat != null);
  const add = (id: string) => { onChange([...stops, id]); setAdding(false); };
  return (
    <View style={s.card}>
      <View style={s.row}>
        <T v="title" style={{ flex: 1 }}>Paradas no caminho</T>
        <T v="small">{stops.length}/{MAX_STOPS}</T>
      </View>
      {stops.length === 0 && !adding ? (
        <T v="small">Precisa passar em outro lugar antes do destino?{stopCents ? ` Cada parada soma ${formatBRL(stopCents)} e os km a mais.` : ""}</T>
      ) : null}
      {stops.map((id, i) => {
        const a = byId.get(id);
        return (
          <View key={`${id}-${i}`} style={s.option}>
            <View style={s.num}><T v="title" style={{ fontSize: font.sm, color: theme.onColor }}>{i + 1}</T></View>
            <View style={{ flex: 1 }}>
              <T v="title" style={{ fontSize: font.md }}>{a ? addressTitle(a) : "Endereço"}</T>
              {a ? <T v="small" lines={1}>{addressLine(a)}</T> : null}
            </View>
            <Pressable onPress={() => onChange(stops.filter((_, j) => j !== i))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Tirar a parada ${i + 1}`} style={s.remove}>
              <Icon name="close" size={18} />
            </Pressable>
          </View>
        );
      })}
      {adding ? (
        <View style={{ gap: 8 }}>
          {options.length === 0 ? <T v="small">Cadastre outro endereço para usar como parada.</T> : options.map((a) => (
            <Pressable key={a.id} style={s.option} onPress={() => add(a.id)} accessibilityRole="button" accessibilityLabel={`Parar em ${a.label ?? addressLine(a)}`}>
              <Icon name="add-circle-outline" size={20} color={theme.accentText} />
              <View style={{ flex: 1 }}>
                <T v="title" style={{ fontSize: font.md }}>{addressTitle(a)}</T>
                <T v="small" lines={1}>{addressLine(a)}</T>
              </View>
            </Pressable>
          ))}
          <Pressable onPress={() => setAdding(false)} style={s.link} accessibilityRole="button"><T v="small" style={{ color: theme.text }}>Voltar</T></Pressable>
        </View>
      ) : stops.length < MAX_STOPS ? (
        <Pressable onPress={() => setAdding(true)} style={s.link} accessibilityRole="button" disabled={!from || !to}>
          <Icon name="add-circle-outline" size={18} color={theme.accentText} />
          <T v="accent">{from && to ? "Adicionar parada" : "Escolha de onde e para onde primeiro"}</T>
        </Pressable>
      ) : null}
      {onRoundTrip ? (
        <Pressable style={s.check} onPress={() => onRoundTrip(!roundTrip)} accessibilityRole="checkbox" accessibilityState={{ checked: !!roundTrip }}>
          <View style={[s.box, roundTrip && s.boxOn]}>{roundTrip ? <Icon name="checkmark" size={14} color={theme.onColor} /> : null}</View>
          <T v="small" style={{ flex: 1, color: theme.text }}>
            Ida e volta: o entregador volta para a coleta (documento assinado, troco, maquininha). A volta custa {(roundTripBp ?? 5000) / 100}% da ida.
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.soft },
  num: { width: 22, height: 22, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  remove: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  link: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40 },
  check: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  box: { width: 24, height: 24, borderRadius: radius.xs, borderWidth: 2, borderColor: theme.control, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: theme.accent, borderColor: theme.accent },
});

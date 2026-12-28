// Lista da casa: guarda um pedido entregue com um nome ("Água da casa", "Gás") para pedir de novo
// com um toque, e o app pode lembrar de repor a cada tantos dias. O preço é sempre o de hoje.
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";
import { Button, Icon, T } from "./ui";

export const REMIND_OPTIONS: { days: number; label: string }[] = [
  { days: 0, label: "Sem lembrete" },
  { days: 7, label: "Toda semana" },
  { days: 15, label: "A cada 15 dias" },
  { days: 30, label: "Todo mês" },
];

export function remindText(days: number | null): string {
  if (!days) return "Sem lembrete";
  return REMIND_OPTIONS.find((o) => o.days === days)?.label ?? `A cada ${days} dias`;
}

/** Escolha do lembrete, usada ao guardar e na tela das listas. */
export function RemindPicker({ value, onChange, disabled }: { value: number; onChange: (days: number) => void; disabled?: boolean }) {
  return (
    <View style={s.chips} accessibilityRole="radiogroup">
      {REMIND_OPTIONS.map((o) => {
        const on = o.days === value;
        return (
          <Pressable key={o.days} onPress={() => onChange(o.days)} disabled={disabled} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={[s.chip, on && s.chipOn]}>
            <T v="title" style={{ fontSize: font.sm, color: on ? theme.onColor : theme.text }}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** No pedido entregue: "Guardar como lista da casa". */
export function SaveHomeList({ orderId, storeName }: { orderId: string; storeName: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("save_home_list", { order_id: orderId, name: name.trim(), remind_days: days });
    setBusy(false);
    if (err) return setError(err.message);
    setSaved(true);
    setOpen(false);
  };

  if (saved) {
    return (
      <Pressable style={s.card} onPress={() => router.push("/listas")} accessibilityRole="button">
        <Icon name="checkmark-circle" color={theme.success} />
        <View style={{ flex: 1 }}>
          <T v="title">Lista guardada</T>
          <T v="small">{days ? `${remindText(days)} o app lembra você de repor.` : "Ela fica em Perfil, Listas da casa."} Toque para ver.</T>
        </View>
        <Icon name="chevron-forward" size={18} color={theme.muted} />
      </Pressable>
    );
  }
  if (!open) {
    return (
      <Pressable style={s.card} onPress={() => setOpen(true)} accessibilityRole="button">
        <Icon name="bookmark-outline" color={theme.accent} />
        <View style={{ flex: 1 }}>
          <T v="title">Guardar como lista da casa</T>
          <T v="small">Pede sempre isso? Guarde para pedir de novo com um toque e ser lembrado de repor.</T>
        </View>
        <Icon name="chevron-forward" size={18} color={theme.muted} />
      </Pressable>
    );
  }
  return (
    <View style={[s.card, { flexDirection: "column", alignItems: "stretch" }]}>
      <T v="title">Guardar como lista da casa</T>
      <T v="small">Os itens deste pedido em {storeName}. Na hora de pedir de novo vale o preço do dia.</T>
      <TextInput value={name} onChangeText={setName} placeholder="Nome da lista. Ex.: Água da casa" placeholderTextColor={theme.muted}
        maxLength={40} autoFocus style={s.input} accessibilityLabel="Nome da lista" />
      <T v="small">Lembrar de repor</T>
      <RemindPicker value={days} onChange={setDays} disabled={busy} />
      {error ? <T v="accent">{error}</T> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button secondary label="Agora não" onPress={() => setOpen(false)} style={{ flex: 1 }} />
        <Button label="Guardar" onPress={() => void save()} busy={busy} disabled={!name.trim()} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: theme.line },
  input: { backgroundColor: theme.soft, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 48, fontFamily: fonts.regular, fontSize: font.base, color: theme.text, marginTop: 6, marginBottom: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginVertical: 6 },
  chip: { paddingHorizontal: 12, minHeight: 40, borderRadius: radius.pill, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: theme.accent },
});

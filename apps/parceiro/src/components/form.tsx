// Campos grandes e simples para quem cadastra pelo celular (letra 16, área de toque de 52 px).
import { typedCents, typedCentsText, typedHour } from "@app/shared";
import { router, type Href } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View, type KeyboardTypeOptions } from "react-native";
import { theme, font, fonts, radius } from "../theme";
import { Icon, T } from "./ui";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <T v="title">{label}</T>
      {children}
      {hint ? <T v="small">{hint}</T> : null}
    </View>
  );
}

export function TextField({ value, onChange, placeholder, label, multiline, keyboard, maxLength, autoFocus }: {
  value: string; onChange: (v: string) => void; placeholder?: string; label: string; multiline?: boolean;
  keyboard?: KeyboardTypeOptions; maxLength?: number; autoFocus?: boolean;
}) {
  return (
    <TextInput style={[f.input, multiline && { minHeight: 96, paddingTop: 14, textAlignVertical: "top" }]} value={value} onChangeText={onChange}
      placeholder={placeholder} placeholderTextColor={theme.muted} accessibilityLabel={label} multiline={multiline}
      keyboardType={keyboard} maxLength={maxLength} autoFocus={autoFocus} />
  );
}

/** Dinheiro "de maquininha": só números, a vírgula entra sozinha. */
export function MoneyField({ value, onChange, label, placeholder = "0,00" }: { value: number | null; onChange: (c: number | null) => void; label: string; placeholder?: string }) {
  return (
    <View style={f.money}>
      <T v="title" style={{ color: theme.muted, fontSize: font.base }}>R$</T>
      <TextInput style={[f.input, { flex: 1, minWidth: 0, width: 40, borderWidth: 0, paddingHorizontal: 0, fontSize: font.xl, fontFamily: fonts.bold }]}
        value={typedCentsText(value)} onChangeText={(t) => onChange(typedCents(t))} placeholder={placeholder} placeholderTextColor={theme.muted}
        keyboardType="number-pad" accessibilityLabel={label} />
    </View>
  );
}

/** Hora só com números ("1830" vira 18:30 ao sair do campo). */
export function HourField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [text, setText] = useState(value);
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); setText(value); }
  const ok = typedHour(text) != null;
  return (
    <TextInput style={[f.input, f.hour, !ok && { borderColor: theme.danger }]} value={text} keyboardType="number-pad" maxLength={5}
      accessibilityLabel={label} placeholder="00:00" placeholderTextColor={theme.muted}
      onChangeText={setText} onBlur={() => { const h = typedHour(text); if (h) { setText(h); setLast(h); onChange(h); } else onChange(text); }} />
  );
}

/** Escolha entre poucas opções em botões grandes (no lugar de lista suspensa). */
export function Choice<K extends string>({ value, options, onChange, label }: { value: K; options: readonly (readonly [K, string])[]; onChange: (k: K) => void; label: string }) {
  return (
    <View style={f.choice} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(([k, text]) => (
        <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: value === k }} onPress={() => onChange(k)}
          style={[f.choiceItem, options.length === 4 && f.choiceHalf, value === k && f.choiceOn]}>
          <T v="title" style={{ fontSize: font.md, color: value === k ? theme.onColor : theme.text, textAlign: "center" }}>{text}</T>
        </Pressable>
      ))}
    </View>
  );
}

/** Linha de liga/desliga com explicação. */
export function SwitchRow({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value, disabled }} accessibilityLabel={label} disabled={disabled}
      onPress={() => onChange(!value)} style={[f.switchRow, disabled && { opacity: 0.5 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title">{label}</T>
        {hint ? <T v="small">{hint}</T> : null}
      </View>
      <View style={[f.switch, { backgroundColor: value ? theme.green : theme.control }]}><View style={[f.knob, { left: value ? 25 : 3 }]} /></View>
    </Pressable>
  );
}

/** Linha de menu grande: ícone, título, explicação curta e seta. */
export function MenuRow({ icon, title, hint, onPress, badge }: { icon: React.ComponentProps<typeof Icon>["name"]; title: string; hint?: string; onPress: () => void; badge?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [f.menuRow, pressed && { opacity: 0.85 }]}>
      <View style={f.menuIcon}><Icon name={icon} size={22} color={theme.accentSoft} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title" style={{ fontSize: font.base }}>{title}</T>
        {hint ? <T v="small" lines={2}>{hint}</T> : null}
      </View>
      {badge ? <View style={f.badge}><T v="small" style={{ color: theme.onColor, fontFamily: fonts.bold }}>{badge}</T></View> : null}
      <Icon name="chevron-forward" color={theme.muted} />
    </Pressable>
  );
}

/** Topo das telas internas: voltar, título e explicação curta. */
export function BackHeader({ title, subtitle, fallback = "/loja/conta", right, onBack }: {
  title: string; subtitle?: string; fallback?: Href; right?: ReactNode;
  /** Troca o que a seta faz (o padrão é voltar, ou ir para `fallback` quando não há tela anterior). */
  onBack?: () => void;
}) {
  return (
    <View style={f.head}>
      <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace(fallback)))} style={f.back}>
        <Icon name="chevron-back" size={22} />
      </Pressable>
      <View style={{ flex: 1, gap: 1 }}>
        <T v="h1" style={f.headTitle} lines={1}>{title}</T>
        {subtitle ? <T v="small" lines={2}>{subtitle}</T> : null}
      </View>
      {right}
    </View>
  );
}

export const f = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  headTitle: { fontSize: font.xl, lineHeight: 26 },
  back: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  input: { minWidth: 0, backgroundColor: theme.surface, color: theme.text, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 52, fontFamily: fonts.regular, fontSize: font.base, borderWidth: 1, borderColor: theme.border },
  money: { minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 56, borderWidth: 1, borderColor: theme.border },
  hour: { width: 92, textAlign: "center", fontFamily: fonts.bold },
  choice: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  // Quatro opções: duas por linha, para não sobrar uma sozinha embaixo
  choiceHalf: { flexBasis: "40%" },
  choiceItem: { flexGrow: 1, flexBasis: 100, minHeight: 48, borderRadius: radius.md, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  choiceOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, backgroundColor: theme.surface, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 },
  switch: { width: 52, height: 30, borderRadius: radius.pill },
  knob: { position: "absolute", top: 3, width: 24, height: 24, borderRadius: radius.pill, backgroundColor: theme.onColor },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, minHeight: 72 },
  menuIcon: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  badge: { backgroundColor: theme.accent, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
});

// Meta pessoal do entregador: quantas entregas ou quanto quer ganhar, no dia ou na semana.
// É só para ele acompanhar (como o marcador de meta de ganhos dos apps de entregador grandes):
// não paga bônus, não muda pagamento, pedidos, nível nem as metas da cidade.
import { formatBRL } from "@app/shared";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { font, fonts, radius, theme } from "../theme";
import { Ring } from "./motion";
import { Button, Card, ErrorText, Icon, T } from "./ui";

/** O mototaxista conta corridas; o entregador, entregas (a conta no banco soma as duas coisas). */
export type Noun = "entregas" | "corridas";
export type PersonalGoal = { kind: "entregas" | "ganhos"; period: "dia" | "semana"; target: number; done: number };

const QUICK: Record<PersonalGoal["kind"], Record<PersonalGoal["period"], number[]>> = {
  entregas: { dia: [10, 15, 20, 30], semana: [50, 80, 100, 150] },
  ganhos: { dia: [10000, 15000, 20000, 30000], semana: [50000, 80000, 100000, 150000] },
};

/** "3 de 10 entregas" ou "R$ 85,00 de R$ 150,00". */
export function goalText(g: PersonalGoal, noun: Noun = "entregas") {
  return g.kind === "entregas" ? `${Math.min(g.done, g.target)} de ${g.target} ${noun}` : `${formatBRL(g.done)} de ${formatBRL(g.target)}`;
}

/** "Faltam 7 entregas hoje" ou "Faltam R$ 65,00 na semana", ou a meta batida. */
export function goalLeft(g: PersonalGoal, noun: Noun = "entregas") {
  const left = g.target - g.done;
  const when = g.period === "dia" ? "hoje" : "nesta semana";
  if (left <= 0) return `Você bateu sua meta ${when}!`;
  return g.kind === "entregas" ? `Faltam ${left} ${left === 1 ? noun.slice(0, -1) : noun} ${when}` : `Faltam ${formatBRL(left)} ${when}`;
}

export function PersonalGoalCard({ goal, onChanged, noun = "entregas" }: { goal: PersonalGoal | null; onChanged: () => void; noun?: Noun }) {
  const Noun = noun === "corridas" ? "Corridas" : "Entregas";
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<PersonalGoal["kind"]>(goal?.kind ?? "entregas");
  const [period, setPeriod] = useState<PersonalGoal["period"]>(goal?.period ?? "dia");
  const [value, setValue] = useState(goal ? String(goal.kind === "ganhos" ? Math.round(goal.target / 100) : goal.target) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setKind(goal?.kind ?? "entregas");
    setPeriod(goal?.period ?? "dia");
    setValue(goal ? String(goal.kind === "ganhos" ? Math.round(goal.target / 100) : goal.target) : "");
    setError(null);
    setEditing(true);
  };
  const target = () => {
    const n = Number(value.replace(/\D/g, ""));
    return kind === "ganhos" ? n * 100 : n;
  };
  const save = async () => {
    const t = target();
    if (!t) return setError(kind === "entregas" ? `Diga quantas ${noun}` : "Diga quanto quer ganhar");
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("partner_set_personal_goal", { kind, period, target: t });
    setBusy(false);
    if (e) return setError(friendly(e));
    setEditing(false);
    onChanged();
  };
  const clear = async () => {
    setBusy(true);
    const { error: e } = await supabase.rpc("partner_clear_personal_goal");
    setBusy(false);
    if (e) return setError(friendly(e));
    setEditing(false);
    onChanged();
  };

  if (editing) {
    return (
      <Card style={{ gap: 12 }}>
        <T v="title">{goal ? "Mudar minha meta" : "Criar minha meta"}</T>
        <Segment value={kind} onChange={(k) => { setKind(k); setValue(""); }} options={[["entregas", Noun], ["ganhos", "Ganhos em R$"]]} label="Tipo da meta" />
        <Segment value={period} onChange={setPeriod} options={[["dia", "Hoje"], ["semana", "Na semana"]]} label="Período" />
        <View style={s.inputRow}>
          {kind === "ganhos" ? <T v="h2">R$</T> : null}
          <TextInput value={value} onChangeText={(t) => setValue(t.replace(/\D/g, "").slice(0, kind === "ganhos" ? 5 : 3))} keyboardType="number-pad"
            placeholder={kind === "ganhos" ? "150" : "10"} placeholderTextColor={theme.muted} style={s.input}
            accessibilityLabel={kind === "ganhos" ? "Quanto quer ganhar, em reais" : `Quantas ${noun}`} />
          {kind === "entregas" ? <T v="muted">{noun}</T> : null}
        </View>
        <View style={s.quick}>
          {QUICK[kind][period].map((n) => {
            const shown = kind === "ganhos" ? String(n / 100) : String(n);
            const on = value === shown;
            return (
              <Pressable key={n} onPress={() => setValue(shown)} accessibilityRole="button" style={[s.chip, on && s.chipOn]}>
                <T v="title" style={{ fontSize: font.sm, color: on ? theme.onColor : theme.text }}>{kind === "ganhos" ? formatBRL(n).replace(",00", "") : n}</T>
              </Pressable>
            );
          })}
        </View>
        <T v="small">A meta é só sua, para acompanhar. Não muda pagamento, bônus, pedidos nem as metas da cidade.</T>
        <ErrorText>{error}</ErrorText>
        <Button label="Salvar minha meta" busy={busy} onPress={() => void save()} />
        {goal ? <Button label="Tirar minha meta" kind="secondary" disabled={busy} onPress={() => void clear()} /> : null}
        <Button label="Voltar" kind="secondary" disabled={busy} onPress={() => setEditing(false)} />
      </Card>
    );
  }

  if (!goal) {
    return (
      <Card style={{ gap: 10 }}>
        <View style={s.head}>
          <View style={s.icon}><Icon name="flag-outline" color={theme.accentSoft} /></View>
          <View style={{ flex: 1 }}>
            <T v="title">Minha meta</T>
            <T v="small">Quantas {noun} ou quanto você quer ganhar hoje ou na semana. O app mostra quanto falta.</T>
          </View>
        </View>
        <Button label="Criar minha meta" onPress={open} />
      </Card>
    );
  }

  const done = goal.done >= goal.target;
  return (
    <Card style={{ gap: 12 }}>
      <View style={s.head}>
        <Ring size={84} stroke={8} progress={Math.min(1, goal.done / goal.target)} color={done ? theme.greenText : theme.accent}>
          {done ? <Icon name="checkmark" size={30} color={theme.greenText} /> : <T v="title">{Math.floor(Math.min(1, goal.done / goal.target) * 100)}%</T>}
        </Ring>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="small" style={{ fontFamily: fonts.bold }}>MINHA META {goal.period === "dia" ? "DE HOJE" : "DA SEMANA"}</T>
          <T v="h2">{goalText(goal, noun)}</T>
          <T v="small" style={{ color: done ? theme.greenSoft : theme.muted }}>{goalLeft(goal, noun)}</T>
        </View>
      </View>
      <Button label="Mudar minha meta" kind="secondary" onPress={open} />
    </Card>
  );
}

function Segment<K extends string>({ value, onChange, options, label }: { value: K; onChange: (k: K) => void; options: [K, string][]; label: string }) {
  return (
    <View style={s.segment} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(([k, text]) => {
        const on = k === value;
        return (
          <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={[s.seg, on && s.segOn]}>
            <T v="title" style={{ fontSize: font.sm, color: on ? theme.background : theme.muted }}>{text}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 14 },
  icon: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  segment: { flexDirection: "row", backgroundColor: theme.surface2, borderRadius: radius.md, padding: 4, gap: 4 },
  seg: { flex: 1, minHeight: 40, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: theme.text },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  input: { flex: 1, minWidth: 0, minHeight: 52, borderRadius: radius.md, backgroundColor: theme.surface2, paddingHorizontal: 14, color: theme.text,
    fontFamily: fonts.heavy, fontSize: font.xl },
  quick: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderRadius: radius.pill, backgroundColor: theme.surface2 },
  chipOn: { backgroundColor: theme.accent },
});

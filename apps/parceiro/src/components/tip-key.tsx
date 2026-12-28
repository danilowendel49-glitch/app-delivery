// Gorjeta por Pix: o entregador cadastra uma chave só para gorjetas. O cliente paga direto nela, sem passar pelo app.
import { TIP_KEY_TYPES, formatBRL, normalizeTipKey, tipKeyLabel, tipKeyType, type TipKeyType } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";
import { Button, Card, ErrorText, T } from "./ui";

const PLACEHOLDER: Record<TipKeyType, string> = {
  aleatoria: "Cole a chave aleatória do seu banco",
  celular: "(62) 99999-1234",
  email: "seu@email.com",
  cpf: "000.000.000-00",
};

type TipRow = { order_id: string; amount_cents: number; created_at: string };
const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

export function TipKey({ partnerId }: { partnerId: string }) {
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  const [tips, setTips] = useState<TipRow[]>([]);
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState<TipKeyType>("aleatoria");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    void supabase.from("partners").select("tip_pix_key").eq("id", partnerId).maybeSingle().then(({ data }) => setSaved(data?.tip_pix_key ?? null));
    void supabase.from("order_tips").select("order_id, amount_cents, created_at").eq("partner_id", partnerId)
      .order("created_at", { ascending: false }).limit(5).then(({ data }) => setTips((data ?? []) as TipRow[]));
  }, [partnerId]);
  useEffect(load, [load]);

  const store = async (key: string | null) => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.from("partners").update({ tip_pix_key: key }).eq("id", partnerId);
    setBusy(false);
    if (e) return setError("Não deu para salvar. Confira a chave e tente de novo.");
    setEditing(false);
    setValue("");
    setSaved(key);
  };
  const save = () => {
    const key = normalizeTipKey(type, value);
    if (!key) return setError("Essa chave não parece certa para o tipo escolhido.");
    void store(key);
  };
  const edit = () => {
    setType(saved ? tipKeyType(saved) : "aleatoria");
    setValue("");
    setError(null);
    setEditing(true);
  };

  if (saved === undefined) return null;
  return (
    <Card style={{ gap: 10 }}>
      <T v="title">Gorjeta por Pix</T>
      {editing ? (
        <>
          <T v="muted">O cliente que quiser dar gorjeta paga direto nesta chave. Ele vê a chave na hora de pagar, por isso a chave aleatória é a mais reservada.</T>
          <View style={s.chips}>
            {TIP_KEY_TYPES.map(([k, label]) => (
              <Pressable key={k} onPress={() => { setType(k); setValue(""); setError(null); }} accessibilityRole="radio"
                accessibilityState={{ selected: type === k }} accessibilityLabel={label} style={[s.chip, type === k && s.chipOn]}>
                <T v="title" style={{ fontSize: font.sm, color: type === k ? theme.onColor : theme.text }}>{label}</T>
              </Pressable>
            ))}
          </View>
          <TextInput style={s.input} value={value} onChangeText={setValue} placeholder={PLACEHOLDER[type]} placeholderTextColor={theme.muted}
            autoCapitalize="none" autoCorrect={false} accessibilityLabel="Chave Pix para gorjeta"
            keyboardType={type === "celular" || type === "cpf" ? "number-pad" : type === "email" ? "email-address" : "default"} />
          <ErrorText>{error}</ErrorText>
          <Button label="Salvar chave" busy={busy} disabled={!value.trim()} onPress={save} />
          <Button label="Voltar" kind="secondary" onPress={() => setEditing(false)} />
        </>
      ) : saved ? (
        <>
          <T v="muted">Depois da entrega, o cliente pode mandar gorjeta direto para você. O valor é todo seu e não entra no repasse.</T>
          <T v="body">{tipKeyLabel(saved)}</T>
          <ErrorText>{error}</ErrorText>
          <Button label="Trocar chave" kind="secondary" onPress={edit} />
          <Button label="Parar de receber gorjeta" kind="secondary" busy={busy} onPress={() => void store(null)} />
        </>
      ) : (
        <>
          <T v="muted">Cadastre uma chave Pix para receber gorjeta dos clientes. O valor cai direto na sua conta e é todo seu.</T>
          <Button label="Cadastrar chave para gorjeta" onPress={edit} />
        </>
      )}
      {tips.length > 0 && !editing ? (
        <View style={{ gap: 6 }}>
          <T v="small">Gorjetas avisadas pelos clientes (confira no seu banco)</T>
          {tips.map((t) => (
            <View key={t.order_id} style={s.tip}>
              <T v="muted">{day.format(new Date(t.created_at))}</T>
              <T v="title" style={{ fontSize: font.md }}>{formatBRL(t.amount_cents)}</T>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.surface2, paddingHorizontal: 14, minHeight: 48, justifyContent: "center" },
  chipOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  input: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.surface2, backgroundColor: theme.surface2, paddingHorizontal: 14, minHeight: 48, color: theme.text },
  tip: { flexDirection: "row", justifyContent: "space-between" },
});

// Chave Pix do repasse de segunda. Trocar pede aprovação da central (decisão do Danilo, 21/12):
// até a central aprovar, o Pix continua indo para a chave antiga.
import { TIP_KEY_TYPES, normalizeTipKey, payoutKeyLabel, type TipKeyType } from "@app/shared";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme, font, radius } from "../theme";
import { Button, Card, ErrorText, T } from "./ui";

const PLACEHOLDER: Record<TipKeyType, string> = {
  aleatoria: "Cole a chave aleatória do seu banco",
  celular: "(62) 99999-1234",
  email: "seu@email.com",
  cpf: "000.000.000-00",
};
type Req = { id: string; new_key: string; status: string; review_note: string | null; reviewed_at: string | null };

export function PayoutPix({ partnerId, current, onChanged }: { partnerId: string; current: string | null; onChanged: () => void }) {
  const [last, setLast] = useState<Req | null | undefined>(undefined);
  const [refused, setRefused] = useState(false);
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState<TipKeyType>("celular");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    void supabase.from("partner_pix_requests").select("id, new_key, status, review_note, reviewed_at").eq("partner_id", partnerId)
      .neq("status", "cancelada").order("created_at", { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => {
        const r = (data as Req | null) ?? null;
        setLast(r);
        // Recusa recente (últimos 7 dias) aparece para o entregador saber o motivo
        setRefused(r?.status === "recusada" && !!r.reviewed_at && Date.now() - new Date(r.reviewed_at).getTime() < 7 * 86_400_000);
      });
  }, [partnerId]);
  useEffect(load, [load]);

  const request = async () => {
    const key = normalizeTipKey(type, value);
    if (!key) return setError("Essa chave não parece certa para o tipo escolhido.");
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("partner_request_pix", { new_key: key });
    setBusy(false);
    if (e) return setError(friendly(e));
    setEditing(false);
    setValue("");
    load();
    onChanged();
  };
  const cancel = async () => {
    setBusy(true);
    const { error: e } = await supabase.rpc("partner_cancel_pix_request");
    setBusy(false);
    if (e) return setError(friendly(e));
    load();
  };

  if (last === undefined) return null;
  const pending = last?.status === "pendente";

  return (
    <Card style={{ gap: 10 }}>
      <T v="title">Chave Pix do repasse</T>
      <T v="body">{current ? payoutKeyLabel(current) : "Nenhuma chave"}</T>
      <T v="small">É para onde vai o Pix de segunda. Para sua segurança, a troca só vale depois que a central aprovar.</T>
      {pending ? (
        <View style={s.box}>
          <T v="title" style={{ color: theme.gold, fontSize: font.md }}>Troca esperando a central</T>
          <T v="small" style={{ color: theme.text }}>Nova chave: {payoutKeyLabel(last.new_key)}. Até a aprovação, o Pix continua na chave atual.</T>
          <Button label="Desistir da troca" kind="secondary" busy={busy} onPress={() => void cancel()} />
        </View>
      ) : refused && last ? (
        <View style={s.box}>
          <T v="title" style={{ color: theme.danger, fontSize: font.md }}>A central não aprovou a troca</T>
          {last.review_note ? <T v="small" style={{ color: theme.text }}>Motivo: {last.review_note}</T> : null}
        </View>
      ) : null}
      {editing ? (
        <>
          <View style={s.chips}>
            {TIP_KEY_TYPES.map(([k, label]) => (
              <Pressable key={k} onPress={() => { setType(k); setValue(""); setError(null); }} accessibilityRole="radio"
                accessibilityState={{ selected: type === k }} accessibilityLabel={label} style={[s.chip, type === k && s.chipOn]}>
                <T v="title" style={{ fontSize: font.sm, color: type === k ? theme.onColor : theme.text }}>{label}</T>
              </Pressable>
            ))}
          </View>
          <TextInput style={s.input} value={value} onChangeText={setValue} placeholder={PLACEHOLDER[type]} placeholderTextColor={theme.muted}
            autoCapitalize="none" autoCorrect={false} accessibilityLabel="Nova chave Pix do repasse"
            keyboardType={type === "celular" || type === "cpf" ? "number-pad" : type === "email" ? "email-address" : "default"} />
          <T v="small">Use uma chave no seu nome. A central confere antes de aprovar.</T>
          <ErrorText>{error}</ErrorText>
          <Button label="Pedir a troca" busy={busy} disabled={!value.trim()} onPress={() => void request()} />
          <Button label="Voltar" kind="secondary" onPress={() => setEditing(false)} />
        </>
      ) : (
        <>
          <ErrorText>{error}</ErrorText>
          <Button label={pending ? "Pedir outra chave" : "Trocar chave"} kind="secondary" onPress={() => { setEditing(true); setError(null); }} />
        </>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12, gap: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.surface2, paddingHorizontal: 14, minHeight: 48, justifyContent: "center" },
  chipOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  input: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.surface2, backgroundColor: theme.surface2, paddingHorizontal: 14, minHeight: 48, color: theme.text },
});

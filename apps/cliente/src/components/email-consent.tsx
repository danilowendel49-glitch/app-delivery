// Aceite de propaganda por e-mail: separado do aceite de notificação e WhatsApp, e sempre desligado até o cliente ligar.
import { isValidEmail } from "@app/shared";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Button, Field, T } from "./ui";

export function EmailConsent({ profileId }: { profileId: string }) {
  const [state, setState] = useState<{ email: string | null; on: boolean } | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.from("profiles").select("email, marketing_email_consent").eq("id", profileId).single()
      .then(({ data }) => { if (active && data) setState({ email: data.email, on: data.marketing_email_consent }); });
    return () => { active = false; };
  }, [profileId]);

  if (!state) return null;

  const save = async (on: boolean, email: string | null) => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.from("profiles").update({ email, marketing_email_consent: on }).eq("id", profileId);
    setBusy(false);
    if (e) return setError("Não deu para salvar. Tente de novo.");
    setState({ email, on });
    setTyping(null);
  };
  const toggle = () => {
    if (busy) return;
    if (state.on) return void save(false, state.email);
    if (!state.email) return setTyping("");
    void save(true, state.email);
  };
  const confirmEmail = () => {
    const v = (typing ?? "").trim().toLowerCase();
    if (!isValidEmail(v)) return setError("E-mail inválido");
    void save(true, v);
  };

  return (
    <>
      <Pressable style={s.row} onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: state.on }} accessibilityLabel="Receber promoções por e-mail">
        <View style={{ flex: 1 }}>
          <T v="title">Receber promoções por e-mail</T>
          <T v="small">{state.on && state.email ? `Em ${state.email}. Você pode desligar quando quiser.` : "Só mandamos se você ligar aqui. Todo e-mail tem o link para sair."}</T>
        </View>
        <View style={[s.sw, state.on && s.swOn]}><View style={[s.knob, state.on && { left: 21 }]} /></View>
      </Pressable>
      {typing !== null ? (
        <View style={{ gap: 8 }}>
          <Field label="Qual é o seu e-mail?" value={typing} onChange={setTyping} keyboard="email-address" placeholder="voce@exemplo.com" maxLength={254} />
          <Button label="Salvar e receber promoções" busy={busy} disabled={!typing.trim()} onPress={confirmEmail} />
          <Button secondary label="Agora não" onPress={() => { setTyping(null); setError(null); }} />
        </View>
      ) : null}
      {error ? <T v="accent">{error}</T> : null}
    </>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  sw: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: theme.control },
  swOn: { backgroundColor: theme.success },
  knob: { position: "absolute", top: 3, left: 3, width: 20, height: 20, borderRadius: radius.pill, backgroundColor: theme.onColor },
});

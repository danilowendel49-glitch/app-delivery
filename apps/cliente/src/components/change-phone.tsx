// Trocar de telefone (briefing seção 22): primeiro o código que chega no número ATUAL, depois o código no número NOVO.
// O banco só aceita a troca com os dois passos; quem perdeu o número antigo resolve com a central.
import { formatPhoneBR, loginBlockedMessage, normalizePhoneBR, parseLoginGuard, wrongCodeMessage } from "@app/shared";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";
import { Button, T } from "./ui";

type Step = "fechado" | "codigo-atual" | "numero-novo" | "codigo-novo" | "pronto";

export function ChangePhone({ currentPhone }: { currentPhone: string | null | undefined }) {
  const [step, setStep] = useState<Step>("fechado");
  const [code, setCode] = useState("");
  const [input, setInput] = useState("");
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Conta sem telefone (demonstração, que entra por e-mail) não tem o que trocar.
  if (!currentPhone) return null;
  const current = currentPhone.startsWith("+") ? currentPhone : `+${currentPhone}`;
  const close = () => { setStep("fechado"); setCode(""); setInput(""); setNext(null); setError(null); };

  const sendToCurrent = async () => {
    setBusy(true);
    setError(null);
    const guard = parseLoginGuard((await supabase.rpc("login_status", { phone: current })).data);
    if (guard.locked) { setBusy(false); return setError(loginBlockedMessage(guard)); }
    const { error: err } = await supabase.auth.signInWithOtp({ phone: current, options: { shouldCreateUser: false } });
    setBusy(false);
    if (err) return setError("Não conseguimos enviar o código agora. Tente de novo em instantes.");
    setCode("");
    setStep("codigo-atual");
  };

  const confirmCurrent = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.verifyOtp({ phone: current, token: code.trim(), type: "sms" });
    if (err) {
      const refused = typeof err.status === "number" && err.status >= 400 && err.status < 500 && err.status !== 429;
      const guard = refused ? parseLoginGuard((await supabase.rpc("login_failed", { phone: current })).data) : null;
      setBusy(false);
      setCode("");
      return setError(guard ? wrongCodeMessage(guard) : "Sem conexão. Confira a internet e tente de novo.");
    }
    void supabase.rpc("login_ok");
    setBusy(false);
    setCode("");
    setStep("numero-novo");
  };

  const sendToNew = async () => {
    const normalized = normalizePhoneBR(input);
    if (!normalized) return setError("Confira o número com DDD. Ex.: (62) 99999-1234");
    setBusy(true);
    setError(null);
    const { error: startError } = await supabase.rpc("phone_change_start", { new_phone: normalized });
    if (startError) { setBusy(false); return setError(startError.message); }
    const { error: err } = await supabase.auth.updateUser({ phone: normalized });
    setBusy(false);
    if (err) return setError("Não conseguimos enviar o código para o número novo. Confira o número e tente de novo.");
    setNext(normalized);
    setCode("");
    setStep("codigo-novo");
  };

  const confirmNew = async () => {
    if (!next) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.verifyOtp({ phone: next, token: code.trim(), type: "phone_change" });
    setBusy(false);
    if (err) { setCode(""); return setError("Código errado ou vencido. Confira e tente de novo."); }
    setStep("pronto");
  };

  const codeInput = (
    <TextInput style={[s.input, s.code]} value={code} onChangeText={setCode} placeholder="000000" placeholderTextColor={theme.muted}
      keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} accessibilityLabel="Código de 6 números" />
  );

  return (
    <View style={s.card}>
      <T v="title">Trocar telefone</T>
      {step === "fechado" ? (
        <>
          <T v="muted">Seu número de entrada é {formatPhoneBR(current)}. Para trocar, você confirma um código no número atual e outro no número novo.</T>
          <Button secondary label="Trocar meu telefone" busy={busy} onPress={() => void sendToCurrent()} />
          <T v="small">Não tem mais o número atual? Fale com a central da sua cidade.</T>
        </>
      ) : null}
      {step === "codigo-atual" ? (
        <>
          <T v="muted">Passo 1 de 2. Digite o código que mandamos para {formatPhoneBR(current)}.</T>
          {codeInput}
          <Button label="Confirmar" busy={busy} disabled={code.trim().length < 6} onPress={() => void confirmCurrent()} />
          <Button secondary label="Cancelar" onPress={close} />
        </>
      ) : null}
      {step === "numero-novo" ? (
        <>
          <T v="muted">Passo 2 de 2. Qual é o número novo? Vamos mandar um código para ele.</T>
          <TextInput style={s.input} value={input} onChangeText={setInput} placeholder="(62) 99999-1234" placeholderTextColor={theme.muted}
            keyboardType="phone-pad" autoComplete="tel" accessibilityLabel="Número novo com DDD" />
          <Button label="Receber código no número novo" busy={busy} disabled={!input.trim()} onPress={() => void sendToNew()} />
          <Button secondary label="Cancelar" onPress={close} />
        </>
      ) : null}
      {step === "codigo-novo" && next ? (
        <>
          <T v="muted">Digite o código que mandamos para {formatPhoneBR(next)}.</T>
          {codeInput}
          <Button label="Trocar telefone" busy={busy} disabled={code.trim().length < 6} onPress={() => void confirmNew()} />
          <Button secondary label="Cancelar" onPress={close} />
        </>
      ) : null}
      {step === "pronto" && next ? (
        <T v="body">Pronto! Agora você entra com {formatPhoneBR(next)}.</T>
      ) : null}
      {error ? <T v="accent">{error}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 8 },
  input: { borderWidth: 1, borderColor: theme.border, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 48, fontSize: font.base, color: theme.text },
  code: { letterSpacing: 8, textAlign: "center", fontFamily: fonts.bold, fontSize: font.xl },
});

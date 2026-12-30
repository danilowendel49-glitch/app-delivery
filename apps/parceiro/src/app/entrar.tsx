import { BRAND_NAME, DEMO_PASSWORD, demoAccountsFor, formatPhoneBR, loginBlockedMessage, normalizePhoneBR, parseLoginGuard, wrongCodeMessage, type DemoAccount } from "@app/shared";
import { Redirect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "../lib/session";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

const DEMO = process.env.EXPO_PUBLIC_DEMO === "1";

/** Login por telefone: digita o número, recebe um código de 6 números e entra. Sem senha. */
export default function Entrar() {
  const { session } = useSession();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session) return <Redirect href="/" />;

  async function sendCode() {
    setError(null);
    const normalized = normalizePhoneBR(phoneInput);
    if (!normalized) return setError("Confira o número com DDD. Ex.: (62) 99999-1234");
    setBusy(true);
    const guard = parseLoginGuard((await supabase.rpc("login_status", { phone: normalized })).data);
    if (guard.locked) { setBusy(false); return setError(loginBlockedMessage(guard)); }
    const { error: err } = await supabase.auth.signInWithOtp({ phone: normalized });
    setBusy(false);
    if (err) return setError("Não conseguimos enviar o código agora. Tente de novo em instantes.");
    setPhone(normalized);
    setStep("code");
  }

  async function confirmCode() {
    if (!phone) return;
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.auth.verifyOtp({ phone, token: code.trim(), type: "sms" });
    if (err) {
      // Só código recusado conta como erro (queda de internet não). No terceiro, o banco bloqueia por 15 minutos.
      const refused = typeof err.status === "number" && err.status >= 400 && err.status < 500 && err.status !== 429;
      const guard = refused ? parseLoginGuard((await supabase.rpc("login_failed", { phone })).data) : null;
      setBusy(false);
      if (guard?.locked) setCode("");
      return setError(guard ? wrongCodeMessage(guard) : "Sem conexão. Confira a internet e tente de novo.");
    }
    void supabase.rpc("login_ok");
    setBusy(false);
  }

  async function demoLogin(account: DemoAccount) {
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithPassword({ email: account.email, password: DEMO_PASSWORD });
    setBusy(false);
    if (err) setError("Não deu para entrar na demonstração. Confira se o banco de demonstração foi carregado.");
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style={theme.statusBar} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>{theme.title}</Text>
        {!supabaseConfigured && (
          <Text style={styles.error}>Falta configurar o servidor no arquivo .env (veja o README).</Text>
        )}
        {step === "phone" ? (
          <View style={styles.card}>
            <Text style={styles.h1}>Entre com seu celular</Text>
            <Text style={styles.muted}>Vamos mandar um código de 6 números. Não precisa de senha.</Text>
            <TextInput
              style={styles.input}
              placeholder="(62) 99999-1234"
              placeholderTextColor={theme.muted}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              value={phoneInput}
              onChangeText={setPhoneInput}
              onSubmitEditing={sendCode}
            />
            <Button label="Receber código" onPress={sendCode} busy={busy} />
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.h1}>Digite o código</Text>
            <Text style={styles.muted}>Enviamos para {phone ? formatPhoneBR(phone) : ""}.</Text>
            <TextInput
              style={[styles.input, styles.code]}
              placeholder="000000"
              placeholderTextColor={theme.muted}
              keyboardType="number-pad"
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              maxLength={6}
              value={code}
              onChangeText={setCode}
              onSubmitEditing={confirmCode}
            />
            <Button label="Entrar" onPress={confirmCode} busy={busy} disabled={code.trim().length < 6} />
            <Pressable onPress={() => { setStep("phone"); setCode(""); setError(null); }}>
              <Text style={styles.link}>Trocar número</Text>
            </Pressable>
          </View>
        )}
        {error && <Text style={styles.error}>{error}</Text>}
        {DEMO && step === "phone" && (
          <View style={styles.card}>
            <Text style={styles.h1}>Demonstração</Text>
            <Text style={styles.muted}>Entre com um toque, sem código. Os dados são de teste.</Text>
            {demoAccountsFor("parceiro").map((a) => (
              <Pressable key={a.email} accessibilityRole="button" disabled={busy} onPress={() => demoLogin(a)} style={styles.demo}>
                <Text style={styles.demoLabel}>{a.label}</Text>
                <Text style={[styles.muted, { flexShrink: 1, textAlign: "right" }]}>{a.hint}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Text style={styles.footer}>Ao entrar você aceita os termos de uso e a política de privacidade do {BRAND_NAME}.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Button({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy || disabled}
      style={[styles.button, (busy || disabled) && styles.buttonOff]}
    >
      {busy ? <ActivityIndicator color={theme.onColor} /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  // Rola quando não cabe (celular pequeno ou letra grande)
  body: { flexGrow: 1, padding: 24, gap: 16, justifyContent: "center" },
  brand: { fontFamily: fonts.bold, fontSize: font.x2, color: theme.accent },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 20, gap: 12 },
  h1: { fontFamily: fonts.bold, fontSize: font.xl, color: theme.text },
  muted: { fontFamily: fonts.regular, fontSize: font.md, color: theme.muted },
  input: {
    fontFamily: fonts.regular, fontSize: font.lg, color: theme.text, borderWidth: 1,
    borderColor: theme.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12,
  },
  code: { letterSpacing: 8, textAlign: "center", fontFamily: fonts.bold },
  button: { backgroundColor: theme.accent, borderRadius: radius.md, paddingVertical: 14, alignItems: "center" },
  buttonOff: { opacity: 0.5 },
  buttonText: { fontFamily: fonts.bold, fontSize: font.base, color: theme.onColor },
  link: { fontFamily: fonts.bold, fontSize: font.md, color: theme.accent, textAlign: "center" },
  error: { fontFamily: fonts.bold, fontSize: font.md, color: theme.dangerStrong },
  demo: {
    borderWidth: 1, borderColor: theme.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12,
    flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8,
  },
  demoLabel: { fontFamily: fonts.bold, fontSize: font.base, color: theme.text },
  footer: { fontFamily: fonts.regular, fontSize: font.xs, color: theme.muted, textAlign: "center" },
});

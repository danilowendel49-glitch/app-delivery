import { BRAND_NAME, DEMO_PASSWORD, demoAccountsFor, formatPhoneBR, loginBlockedMessage, normalizePhoneBR, parseLoginGuard, wrongCodeMessage, type DemoAccount } from "@app/shared";
import { Redirect, router, useLocalSearchParams, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "../lib/session";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { theme, font, fonts, radius, fs } from "../theme";

const DEMO = process.env.EXPO_PUBLIC_DEMO === "1";

/** Login por telefone: digita o número, recebe um código de 6 números e entra. Sem senha. */
export default function Entrar() {
  const { session, needsSignup, signup } = useSession();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const target = (next && next.startsWith("/") ? next : "/") as Href;
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!sentAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sentAt]);
  const waitResend = sentAt ? Math.max(0, 30 - Math.floor((now - sentAt) / 1000)) : 0;
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session && !signup) return <View style={styles.screen}><ActivityIndicator color={theme.accent} style={{ marginTop: 80 }} /></View>;
  if (session && signup && !needsSignup) return <Redirect href={target} />;
  if (session && needsSignup) return <FirstAccess target={target} />;

  async function sendCode() {
    setError(null);
    const normalized = step === "code" && phone ? phone : normalizePhoneBR(phoneInput);
    if (!normalized) return setError("Confira o número com DDD. Ex.: (62) 99999-1234");
    setBusy(true);
    const guard = parseLoginGuard((await supabase.rpc("login_status", { phone: normalized })).data);
    if (guard.locked) { setBusy(false); return setError(loginBlockedMessage(guard)); }
    const { error: err } = await supabase.auth.signInWithOtp({ phone: normalized });
    setBusy(false);
    if (err) return setError("Não conseguimos enviar o código agora. Tente de novo em instantes.");
    setPhone(normalized);
    setSentAt(Date.now());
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
            <Text style={styles.muted}>{next === "/checkout"
              ? "Para acompanhar o pedido e salvar o endereço. Sua sacola continua guardada."
              : "Vamos mandar um código de 6 números. Não precisa de senha."}</Text>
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
            <Pressable onPress={() => (next || !router.canGoBack() ? router.replace("/") : router.back())} style={styles.linkBox} accessibilityRole="button">
              <Text style={styles.link}>Continuar olhando sem entrar</Text>
            </Pressable>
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
            <Pressable onPress={() => void sendCode()} disabled={busy || waitResend > 0} style={styles.linkBox} accessibilityRole="button">
              <Text style={[styles.link, waitResend > 0 && { color: theme.muted }]}>
                {waitResend > 0 ? `Não chegou? Reenviar em ${waitResend} s` : "Não chegou? Reenviar código"}
              </Text>
            </Pressable>
            <Pressable onPress={() => { setStep("phone"); setCode(""); setError(null); }} style={styles.linkBox} accessibilityRole="button">
              <Text style={styles.link}>Trocar número</Text>
            </Pressable>
          </View>
        )}
        {error && <Text style={styles.error}>{error}</Text>}
        {DEMO && step === "phone" && (
          <View style={styles.card}>
            <Text style={styles.h1}>Demonstração</Text>
            <Text style={styles.muted}>Entre com um toque, sem código. Os dados são de teste.</Text>
            {demoAccountsFor("cliente").map((a) => (
              <Pressable key={a.email} accessibilityRole="button" disabled={busy} onPress={() => demoLogin(a)} style={styles.demo}>
                <Text style={styles.demoLabel}>{a.label}</Text>
                <Text style={[styles.muted, { flexShrink: 1, textAlign: "right" }]}>{a.hint}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Text style={styles.footer}>No primeiro acesso você lê e aceita os termos de uso e a política de privacidade do {BRAND_NAME}.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Primeiro acesso: nome (o que a loja e o entregador veem) e aceite dos termos. Propaganda é escolha à parte, depois. */
function FirstAccess({ target }: { target: Href }) {
  const { signup, refreshSignup } = useSession();
  const [name, setName] = useState(signup?.needs_name ? "" : signup?.full_name ?? "");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    if (name.trim().length < 2) return setError("Informe seu nome");
    if (!accept) return setError("Para continuar, marque que leu e aceita os termos");
    setBusy(true);
    const { error: err } = await supabase.rpc("complete_signup", { full_name: name.trim(), accept_terms: true });
    if (err) {
      setBusy(false);
      return setError(err.message);
    }
    await refreshSignup();
    setBusy(false);
    router.replace(target);
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>{theme.title}</Text>
        <View style={styles.card}>
          <Text style={styles.h1}>{signup?.needs_name ? "Como podemos te chamar?" : "Antes de continuar"}</Text>
          {signup?.needs_name ? (
            <>
              <Text style={styles.muted}>É o nome que a loja e o entregador veem.</Text>
              <TextInput style={styles.input} placeholder="Seu nome" placeholderTextColor={theme.muted} autoComplete="name"
                textContentType="name" autoCapitalize="words" maxLength={80} value={name} onChangeText={setName} accessibilityLabel="Seu nome" />
            </>
          ) : null}
          <Pressable onPress={() => setAccept(!accept)} accessibilityRole="checkbox" accessibilityState={{ checked: accept }} style={styles.check}>
            <Text style={[styles.box, accept && styles.boxOn]}>{accept ? "✓" : ""}</Text>
            <Text style={[styles.muted, { flex: 1, fontSize: font.base, color: theme.text }]}>Li e aceito os termos de uso e a política de privacidade.</Text>
          </Pressable>
          <Pressable onPress={() => router.push("/termos")} accessibilityRole="link" style={styles.linkBox}>
            <Text style={styles.link}>Ler os termos e a política de privacidade</Text>
          </Pressable>
          <Button label="Continuar" onPress={save} busy={busy} />
        </View>
        {error && <Text style={styles.error}>{error}</Text>}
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
  brand: { fontFamily: fonts.bold, fontSize: font.x3, color: theme.accent },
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
  linkBox: { minHeight: 44, justifyContent: "center" },
  check: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  box: { width: 26, height: 26, borderRadius: radius.xs, borderWidth: 2, borderColor: theme.border, textAlign: "center", lineHeight: fs(22), color: theme.onColor, fontFamily: fonts.bold },
  boxOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  link: { fontFamily: fonts.bold, fontSize: font.md, color: theme.accentText, textAlign: "center" },
  error: { fontFamily: fonts.bold, fontSize: font.md, color: theme.danger },
  demo: {
    borderWidth: 1, borderColor: theme.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12,
    flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8,
  },
  demoLabel: { fontFamily: fonts.bold, fontSize: font.base, color: theme.text },
  footer: { fontFamily: fonts.regular, fontSize: font.xs, color: theme.muted, textAlign: "center" },
});

import { BRAND_NAME, formatPhoneBR } from "@app/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChangePhone } from "../components/change-phone";
import { HelpSheet } from "../components/help-button";
import { Button, Icon, LoginPrompt, T, ScreenHeader } from "../components/ui";
import { currentMode, saveMode, type AppearanceMode } from "../lib/appearance";
import { useCart } from "../lib/cart";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { endAllLiveOrders } from "../lib/live-order";
import { forgetPushToken } from "../lib/push";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

/** Perfil: dados da conta, atalhos, termos, sair e excluir a conta (briefing seção 22). */
export default function Perfil() {
  const { session, signup } = useSession();
  const { city } = useCity();
  const { clear } = useCart();
  const [help, setHelp] = useState(false);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <ScreenHeader title="Perfil" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {session ? (
          <View style={s.hero}>
            <View style={s.avatar}>
              <T v="h1" style={{ color: "#fff", fontSize: 24 }}>{initials(signup?.full_name)}</T>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="h2" style={{ fontSize: 20 }} lines={1}>{signup?.full_name ?? "Sem nome"}</T>
              <T v="muted" style={{ fontSize: 14 }}>{session.user.phone ? formatPhoneBR(`+${session.user.phone}`) : "Sem telefone"}</T>
            </View>
          </View>
        ) : (
          <LoginPrompt title="Você ainda não entrou" text="Dá para ver as lojas e montar a sacola sem conta. Para pagar e acompanhar o pedido, entre com seu celular." next="/" />
        )}
        {session ? (
          <Row icon="sparkles-outline" title="Minha retrospectiva" text="Seu ano de pedidos: loja preferida, o que mais pediu e mais" onPress={() => router.push("/retrospectiva")} />
        ) : null}
        {session ? (
          <Row icon="gift-outline" title="Roleta e sorteios" text="Seus giros, seus números e os prêmios que você ganhou" onPress={() => router.push("/premios")} />
        ) : null}
        {session ? (
          <Row icon="notifications-outline" title="Notificações" text="Avisos do pedido, promoções e lembretes" onPress={() => router.push("/notificacoes")} />
        ) : null}
        {session ? (
          <Row icon="bookmark-outline" title="Listas da casa" text="Suas compras de sempre, com lembrete de repor" onPress={() => router.push("/listas")} />
        ) : null}
        {session ? (
          <Row icon="people-outline" title="Segurança nas corridas" text="Contatos de confiança para acompanhar seu mototáxi" onPress={() => router.push("/seguranca")} />
        ) : null}
        {session ? (
          <Row icon="home-outline" title="Meus endereços" text="Endereços salvos nesta cidade" onPress={() => router.push("/enderecos")} />
        ) : null}
        <Row icon="help-circle-outline" title="Precisa de ajuda?" text="Dúvidas, problema com um pedido ou falar com a central" onPress={() => setHelp(true)} />
        <Row icon="location-outline" title={city ? `${city.name} · ${city.state}` : "Escolher cidade"} text="Cidade" onPress={() => router.push("/cidade")} />
        <AppearancePicker />
        {session ? (
          <Row icon="shield-checkmark-outline" title="Meus dados" text="Ver, corrigir, baixar e escolher o que você aceita" onPress={() => router.push("/meus-dados")} />
        ) : null}
        <Row icon="document-text-outline" title="Termos e privacidade" text="Como usamos seus dados" onPress={() => router.push("/termos")} />
        {session ? <ChangePhone currentPhone={session.user.phone} /> : null}
        {session ? <Button label="Sair" secondary onPress={() => { clear(); void Promise.all([forgetPushToken(), endAllLiveOrders()]).then(() => supabase.auth.signOut()); router.replace("/"); }} /> : null}
        {session ? <DeleteAccount onDone={() => { clear(); void supabase.auth.signOut(); router.replace("/"); }} /> : null}
        <T v="small" style={{ textAlign: "center" }}>{BRAND_NAME}</T>
      </ScrollView>
      {help ? <HelpSheet screen="/perfil" onClose={() => setHelp(false)} /> : null}
    </SafeAreaView>
  );
}

function Row({ icon, title, text, onPress }: { icon: React.ComponentProps<typeof Icon>["name"]; title: string; text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.card, s.row]} accessibilityRole="button" accessibilityLabel={title}>
      <View style={s.rowIcon}><Icon name={icon} color={theme.accent} size={20} /></View>
      <View style={{ flex: 1 }}>
        <T v="title">{title}</T>
        <T v="small">{text}</T>
      </View>
      <Icon name="chevron-forward" size={18} color={theme.muted} />
    </Pressable>
  );
}

const MODES: { mode: AppearanceMode; label: string; icon: React.ComponentProps<typeof Icon>["name"] }[] = [
  { mode: "claro", label: "Claro", icon: "sunny-outline" },
  { mode: "escuro", label: "Escuro", icon: "moon-outline" },
  { mode: "sistema", label: "Igual ao celular", icon: "phone-portrait-outline" },
];

/** Aparência do app: claro, escuro ou igual ao celular. Trocar reabre o app com as cores novas. */
function AppearancePicker() {
  const [mode, setMode] = useState<AppearanceMode>(currentMode());
  const [reopen, setReopen] = useState(false);
  const pick = async (m: AppearanceMode) => {
    if (m === mode) return;
    setMode(m);
    if ((await saveMode(m)) === "reabra") setReopen(true);
  };
  return (
    <View style={s.card}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={s.rowIcon}><Icon name="contrast-outline" color={theme.accent} size={20} /></View>
        <View style={{ flex: 1 }}>
          <T v="title">Aparência</T>
          <T v="small">{reopen ? "Feche e abra o app para ver as cores novas" : "Escolha como o app fica na tela"}</T>
        </View>
      </View>
      <View style={s.modes} accessibilityRole="radiogroup">
        {MODES.map((o) => {
          const on = o.mode === mode;
          return (
            <Pressable key={o.mode} onPress={() => void pick(o.mode)} style={[s.mode, on && s.modeOn]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label}>
              <Icon name={o.icon} size={18} color={on ? theme.accent : theme.muted} />
              <T v="small" style={{ color: on ? theme.text : theme.muted, fontFamily: "PlusJakartaSans_700Bold", textAlign: "center" }} lines={1}>{o.label}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const initials = (name?: string | null) =>
  (name ?? "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

/** Excluir a conta: pede para digitar EXCLUIR. Pedidos ficam guardados pelo prazo legal; o resto é apagado. */
function DeleteAccount({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Pressable onPress={() => setOpen(true)} style={s.danger} accessibilityRole="button">
        <T v="title" style={{ color: "#D92D20" }}>Excluir minha conta</T>
      </Pressable>
    );
  }
  const confirm = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("delete_my_account", { confirm: word });
    setBusy(false);
    if (err) return setError(err.message);
    onDone();
  };
  return (
    <View style={[s.card, { borderWidth: 1, borderColor: "#F5C2BE" }]}>
      <T v="h2">Excluir a conta?</T>
      <T v="body">Seu nome, telefone, CPF, e-mail, endereços e favoritos são apagados. Seu saldo de cashback e seus cupons deixam de valer.</T>
      <T v="body">Os dados dos pedidos ficam guardados pelo prazo que a lei pede. Depois, dá para criar uma conta nova com o mesmo celular.</T>
      <T v="muted">Para confirmar, digite EXCLUIR:</T>
      <TextInput value={word} onChangeText={setWord} autoCapitalize="characters" style={s.input} accessibilityLabel="Digite EXCLUIR para confirmar" />
      {error ? <T v="accent">{error}</T> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button secondary label="Voltar" onPress={() => { setOpen(false); setWord(""); setError(null); }} style={{ flex: 1 }} />
        <Button label="Excluir" onPress={() => void confirm()} busy={busy} disabled={word.trim().toUpperCase() !== "EXCLUIR"} style={{ flex: 1, backgroundColor: "#D92D20" }} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60 },
  rowIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  hero: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: theme.surface, borderRadius: 18, padding: 16 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  modes: { flexDirection: "row", gap: 8, marginTop: 6 },
  mode: { flex: 1, minHeight: 64, borderRadius: 14, borderWidth: 1.5, borderColor: theme.line, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 },
  modeOn: { borderColor: theme.accent, backgroundColor: theme.tint },
  danger: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  input: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontFamily: "PlusJakartaSans_700Bold", fontSize: 16, color: theme.text },
});

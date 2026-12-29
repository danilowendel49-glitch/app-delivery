import { BRAND_NAME, formatPhoneBR } from "@app/shared";
import { router } from "expo-router";
import { Children, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChangePhone } from "../components/change-phone";
import { HelpSheet } from "../components/help-button";
import { Button, Icon, LoginPrompt, T, ScreenHeader } from "../components/ui";
import { BIG_TEXT_SCALE, currentMode, currentTextSize, saveMode, saveTextSize, type AppearanceMode, type TextSizeMode } from "../lib/appearance";
import { useRideServices } from "../components/ride-services";
import { useCart } from "../lib/cart";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { endAllLiveOrders } from "../lib/live-order";
import { forgetPushToken } from "../lib/push";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

/** Perfil: dados da conta, atalhos, termos, sair e excluir a conta (briefing seção 22). */
export default function Perfil() {
  const { session, signup } = useSession();
  const { city } = useCity();
  const { clear } = useCart();
  const [help, setHelp] = useState(false);
  // Contatos de confiança só fazem sentido onde o mototáxi está ligado
  const moto = useRideServices(city?.id).moto?.enabled === true;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <ScreenHeader title="Perfil" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {session ? (
          <View style={s.hero}>
            <View style={s.avatar}>
              <T v="h1" style={{ color: theme.onColor, fontSize: font.x2 }}>{initials(signup?.full_name)}</T>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="h2" style={{ fontSize: font.xl }} lines={1}>{signup?.full_name ?? "Sem nome"}</T>
              <T v="muted" style={{ fontSize: font.md }}>{session.user.phone ? formatPhoneBR(`+${session.user.phone}`) : "Sem telefone"}</T>
            </View>
          </View>
        ) : (
          <LoginPrompt title="Você ainda não entrou" text="Dá para ver as lojas e montar a sacola sem conta. Para pagar e acompanhar o pedido, entre com seu celular." next="/" />
        )}
        {session ? (
          <Group title="Sua conta">
            <Row icon="shield-checkmark-outline" title="Meus dados" text="Ver, corrigir, baixar e escolher o que você aceita" onPress={() => router.push("/meus-dados")} />
            <Row icon="home-outline" title="Meus endereços" text="Endereços salvos nesta cidade" onPress={() => router.push("/enderecos?gerenciar=1")} />
            <Row icon="notifications-outline" title="Notificações" text="Avisos do pedido, promoções e lembretes" onPress={() => router.push("/notificacoes")} />
          </Group>
        ) : null}
        {session ? (
          <Group title="Pedidos e prêmios">
            <Row icon="gift-outline" title="Roleta e sorteios" text="Seus giros, seus números e os prêmios que você ganhou" onPress={() => router.push("/premios")} />
            <Row icon="bookmark-outline" title="Listas da casa" text="Suas compras de sempre, com lembrete de repor" onPress={() => router.push("/listas")} />
            <Row icon="sparkles-outline" title="Minha retrospectiva" text="Seu ano de pedidos: loja preferida, o que mais pediu e mais" onPress={() => router.push("/retrospectiva")} />
            {moto ? <Row icon="people-outline" title="Segurança nas corridas" text="Contatos de confiança para acompanhar seu mototáxi" onPress={() => router.push("/seguranca")} /> : null}
          </Group>
        ) : null}
        <Group title="O app">
          <Row icon="help-circle-outline" title="Precisa de ajuda?" text="Dúvidas, problema com um pedido ou falar com a central" onPress={() => setHelp(true)} />
          <Row icon="location-outline" title={city ? `${city.name} · ${city.state}` : "Escolher cidade"} text="Trocar de cidade" onPress={() => router.push("/cidade")} />
          <Row icon="document-text-outline" title="Termos e privacidade" text="Como usamos seus dados" onPress={() => router.push("/termos")} />
          <AppearancePicker />
          <TextSizePicker />
        </Group>
        {session ? <ChangePhone currentPhone={session.user.phone} /> : null}
        {session ? <Button label="Sair" secondary onPress={() => { clear(); void Promise.all([forgetPushToken(), endAllLiveOrders()]).then(() => supabase.auth.signOut()); router.replace("/"); }} /> : null}
        {session ? <DeleteAccount onDone={() => { clear(); void supabase.auth.signOut(); router.replace("/"); }} /> : null}
        <T v="small" style={{ textAlign: "center" }}>{BRAND_NAME}</T>
      </ScrollView>
      {help ? <HelpSheet screen="/perfil" onClose={() => setHelp(false)} /> : null}
    </SafeAreaView>
  );
}

/** Grupo de opções: um título e um cartão só, com as linhas dentro (antes eram muitos cartões soltos). */
function Group({ title, children }: { title: string; children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <View style={{ gap: 8 }}>
      <T v="small" style={s.groupTitle}>{title.toUpperCase()}</T>
      <View style={s.group}>
        {rows.map((r, i) => <View key={i} style={i > 0 ? s.groupLine : undefined}>{r}</View>)}
      </View>
    </View>
  );
}

function Row({ icon, title, text, onPress }: { icon: React.ComponentProps<typeof Icon>["name"]; title: string; text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: theme.soft }]} accessibilityRole="button" accessibilityLabel={`${title}. ${text}`}>
      <View style={s.rowIcon}><Icon name={icon} color={theme.accentText} size={20} /></View>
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
    <View style={s.pick}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={s.rowIcon}><Icon name="contrast-outline" color={theme.accentText} size={20} /></View>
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
              <T v="small" style={{ color: on ? theme.text : theme.muted, fontFamily: fonts.bold, textAlign: "center" }} lines={1}>{o.label}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const SIZES: { mode: TextSizeMode; label: string; scale: number }[] = [
  { mode: "normal", label: "Normal", scale: 1 },
  { mode: "maior", label: "Maior", scale: BIG_TEXT_SCALE },
];

/** Letra maior para quem tem dificuldade de ler: todos os textos do app crescem juntos. Trocar reabre o app. */
function TextSizePicker() {
  const [mode, setMode] = useState<TextSizeMode>(currentTextSize());
  const [reopen, setReopen] = useState(false);
  const pick = async (m: TextSizeMode) => {
    if (m === mode) return;
    setMode(m);
    if ((await saveTextSize(m)) === "reabra") setReopen(true);
  };
  // A amostra "Aa" usa o tamanho de cada opção sem contar a escolha de agora, para a diferença aparecer sempre
  const base = font.xl / (currentTextSize() === "maior" ? BIG_TEXT_SCALE : 1);
  return (
    <View style={s.pick}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={s.rowIcon}><Icon name="text-outline" color={theme.accentText} size={20} /></View>
        <View style={{ flex: 1 }}>
          <T v="title">Tamanho da letra</T>
          <T v="small">{reopen ? "Feche e abra o app para ver a letra nova" : "Letra maior em todas as telas"}</T>
        </View>
      </View>
      <View style={s.modes} accessibilityRole="radiogroup">
        {SIZES.map((o) => {
          const on = o.mode === mode;
          return (
            <Pressable key={o.mode} onPress={() => void pick(o.mode)} style={[s.mode, on && s.modeOn]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`Letra ${o.label.toLowerCase()}`}>
              <T v="title" style={{ fontSize: Math.round(base * o.scale), color: on ? theme.accentText : theme.muted }}>Aa</T>
              <T v="small" style={{ color: on ? theme.text : theme.muted, fontFamily: fonts.bold, textAlign: "center" }} lines={1}>{o.label}</T>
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
        <T v="title" style={{ color: theme.danger }}>Excluir minha conta</T>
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
    <View style={[s.card, { borderWidth: 1, borderColor: theme.dangerLine }]}>
      <T v="h2">Excluir a conta?</T>
      <T v="body">Seu nome, telefone, CPF, e-mail, endereços e favoritos são apagados. Seu saldo de cashback e seus cupons deixam de valer.</T>
      <T v="body">Os dados dos pedidos ficam guardados pelo prazo que a lei pede. Depois, dá para criar uma conta nova com o mesmo celular.</T>
      <T v="muted">Para confirmar, digite EXCLUIR:</T>
      <TextInput value={word} onChangeText={setWord} autoCapitalize="characters" style={s.input} accessibilityLabel="Digite EXCLUIR para confirmar" />
      {error ? <T v="accent">{error}</T> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button secondary label="Voltar" onPress={() => { setOpen(false); setWord(""); setError(null); }} style={{ flex: 1 }} />
        <Button label="Excluir" onPress={() => void confirm()} busy={busy} disabled={word.trim().toUpperCase() !== "EXCLUIR"} style={{ flex: 1, backgroundColor: theme.dangerStrong }} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 6, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 10 },
  group: { backgroundColor: theme.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: theme.line, overflow: "hidden" },
  groupLine: { borderTopWidth: 1, borderTopColor: theme.line },
  groupTitle: { fontFamily: fonts.bold, letterSpacing: 0.5, paddingHorizontal: 4, marginTop: 6 },
  pick: { padding: 14, gap: 6 },
  rowIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  hero: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, borderWidth: 1, borderColor: theme.line },
  avatar: { width: 60, height: 60, borderRadius: radius.pill, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  modes: { flexDirection: "row", gap: 8, marginTop: 6 },
  mode: { flex: 1, minHeight: 64, borderRadius: radius.md, borderWidth: 1.5, borderColor: theme.line, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 },
  modeOn: { borderColor: theme.accent, backgroundColor: theme.tint },
  danger: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  input: { borderWidth: 1, borderColor: theme.border, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 48, fontFamily: fonts.bold, fontSize: font.base, color: theme.text },
});

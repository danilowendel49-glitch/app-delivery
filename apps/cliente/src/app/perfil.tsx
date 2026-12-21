import { BRAND_NAME, formatPhoneBR } from "@app/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Icon, LoginPrompt, T } from "../components/ui";
import { useCart } from "../lib/cart";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

/** Perfil: dados da conta, atalhos, termos, sair e excluir a conta (briefing seção 22). */
export default function Perfil() {
  const { session, signup } = useSession();
  const { city } = useCity();
  const { clear } = useCart();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12}>
          <Icon name="arrow-back" />
        </Pressable>
        <T v="h2">Perfil</T>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {session ? (
          <View style={s.hero}>
            <View style={s.avatar}>
              <T v="h1" style={{ color: theme.accent, fontSize: 26 }}>{initials(signup?.full_name)}</T>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="h2" style={{ color: "#fff", fontSize: 20 }} lines={1}>{signup?.full_name ?? "Sem nome"}</T>
              <T v="body" style={{ color: "rgba(255,255,255,0.85)" }}>{session.user.phone ? formatPhoneBR(`+${session.user.phone}`) : "Sem telefone"}</T>
            </View>
          </View>
        ) : (
          <LoginPrompt title="Você ainda não entrou" text="Dá para ver as lojas e montar a sacola sem conta. Para pagar e acompanhar o pedido, entre com seu celular." next="/" />
        )}
        {session ? (
          <Row icon="gift-outline" title="Roleta e sorteios" text="Seus giros, seus números e os prêmios que você ganhou" onPress={() => router.push("/premios")} />
        ) : null}
        {session ? (
          <Row icon="home-outline" title="Meus endereços" text="Endereços salvos nesta cidade" onPress={() => router.push("/enderecos")} />
        ) : null}
        <Row icon="location-outline" title={city ? `${city.name} · ${city.state}` : "Escolher cidade"} text="Cidade" onPress={() => router.push("/cidade")} />
        <Row icon="document-text-outline" title="Termos e privacidade" text="Como usamos seus dados" onPress={() => router.push("/termos")} />
        {session ? <Button label="Sair" secondary onPress={() => { clear(); void supabase.auth.signOut(); router.replace("/"); }} /> : null}
        {session ? <DeleteAccount onDone={() => { clear(); void supabase.auth.signOut(); router.replace("/"); }} /> : null}
        <T v="small" style={{ textAlign: "center" }}>{BRAND_NAME}</T>
      </ScrollView>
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
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.surface },
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60 },
  rowIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: "#FDEFEA", alignItems: "center", justifyContent: "center" },
  hero: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: theme.accent, borderRadius: 22, padding: 18 },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  danger: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  input: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontFamily: "PlusJakartaSans_700Bold", fontSize: 16, color: theme.text },
});

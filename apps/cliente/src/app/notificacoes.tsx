// O que o cliente quer receber. Os avisos do pedido sempre chegam; promoções só para quem aceitou.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PushAsk } from "../components/push-ask";
import { RequireLogin } from "../components/require-login";
import { Icon, Loading, T } from "../components/ui";
import { usePushState } from "../lib/push";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Prefs = { promocoes: boolean; favoritas: boolean; lembretes: boolean; marketing_consent: boolean };

export default function Notificacoes() {
  return <RequireLogin next="/notificacoes"><Tela /></RequireLogin>;
}

function Tela() {
  const { session } = useSession();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [push] = usePushState();
  useEffect(() => {
    supabase.rpc("my_notify_prefs").then(({ data }) => setPrefs(data as Prefs | null));
  }, []);
  if (!prefs) return <Loading />;

  const setKind = async (k: "promocoes" | "favoritas" | "lembretes", v: boolean) => {
    setPrefs({ ...prefs, [k]: v });
    const { data } = await supabase.rpc("set_notify_prefs", { prefs: { [k]: v } });
    if (data) setPrefs(data as Prefs);
  };
  const setConsent = async (v: boolean) => {
    setPrefs({ ...prefs, marketing_consent: v });
    if (session) await supabase.from("profiles").update({ marketing_consent: v }).eq("id", session.user.id);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/perfil"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12}>
          <Icon name="arrow-back" />
        </Pressable>
        <T v="h2">Notificações</T>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        <PushAsk context="avisos" />
        {push === "desligado" ? (
          <Pressable onPress={() => void Linking.openSettings()} style={[s.card, { backgroundColor: theme.warnSoft }]} accessibilityRole="button">
            <T v="title">Os avisos estão desligados neste celular</T>
            <T v="muted">Toque aqui para abrir os ajustes do celular e ligar as notificações do app.</T>
          </Pressable>
        ) : null}
        <View style={s.card}>
          <Toggle title="Andamento do pedido" text="Loja aceitou, saiu para entrega, entregador chegando. Sempre ligado." on disabled />
        </View>
        <View style={s.card}>
          <Toggle title="Receber promoções" text="Cupons e novidades da cidade no celular e no WhatsApp" on={prefs.marketing_consent} onChange={setConsent} />
          {prefs.marketing_consent ? (
            <>
              <View style={s.sep} />
              <Toggle title="Promoções e cupons" text="Ofertas do dia, aniversário, dia de chuva" on={prefs.promocoes} onChange={(v) => setKind("promocoes", v)} />
              <View style={s.sep} />
              <Toggle title="Minhas lojas favoritas" text="Quando abrem e quando chega loja nova" on={prefs.favoritas} onChange={(v) => setKind("favoritas", v)} />
              <View style={s.sep} />
              <Toggle title="Lembretes" text="Sacola esquecida, cupom vencendo, hora de repor gás e água" on={prefs.lembretes} onChange={(v) => setKind("lembretes", v)} />
            </>
          ) : null}
        </View>
        <T v="small" style={{ textAlign: "center" }}>Nada de propaganda de madrugada, e só algumas por semana.</T>
      </ScrollView>
    </SafeAreaView>
  );
}

function Toggle({ title, text, on, onChange, disabled }: { title: string; text: string; on: boolean; onChange?: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Pressable onPress={() => !disabled && onChange?.(!on)} style={s.row} accessibilityRole="switch" accessibilityState={{ checked: on, disabled }} accessibilityLabel={title}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title">{title}</T>
        <T v="small">{text}</T>
      </View>
      <View style={[s.sw, on && s.swOn, disabled && { opacity: 0.5 }]}><View style={[s.knob, on && { left: 21 }]} /></View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  card: { backgroundColor: theme.surface, borderRadius: 18, padding: 14, gap: 4, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  sep: { height: 1, backgroundColor: theme.line },
  sw: { width: 44, height: 26, borderRadius: 13, backgroundColor: theme.control, justifyContent: "center" },
  swOn: { backgroundColor: theme.accent },
  knob: { position: "absolute", left: 3, width: 20, height: 20, borderRadius: 10, backgroundColor: "#fff" },
});

// O único lugar para escolher o que receber (Perfil, Carteira, Meus dados e a central de avisos trazem para cá). Os avisos do pedido sempre chegam; promoções só para quem aceitou.
import { useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmailConsent } from "../components/email-consent";
import { PushAsk } from "../components/push-ask";
import { RequireLogin } from "../components/require-login";
import { Loading, T, ScreenHeader } from "../components/ui";
import { usePushState } from "../lib/push";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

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
    if (!session) return;
    const { error } = await supabase.from("profiles").update({ marketing_consent: v }).eq("id", session.user.id);
    if (error) setPrefs((p) => p && { ...p, marketing_consent: !v });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <ScreenHeader title="Notificações" fallback="/perfil" />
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
          <Toggle title="Receber promoções e novidades" text="No celular e no WhatsApp. Desligando aqui, para tudo o que está abaixo." on={prefs.marketing_consent} onChange={setConsent} />
          {prefs.marketing_consent ? (
            <>
              <View style={s.sep} />
              <Toggle title="Ofertas e cupons" text="Promoções da cidade, aniversário, dia de chuva" on={prefs.promocoes} onChange={(v) => setKind("promocoes", v)} />
              <View style={s.sep} />
              <Toggle title="Minhas lojas favoritas" text="Quando abrem e quando chega loja nova" on={prefs.favoritas} onChange={(v) => setKind("favoritas", v)} />
              <View style={s.sep} />
              <Toggle title="Lembretes" text="Sacola esquecida, cupom vencendo, hora de repor gás e água" on={prefs.lembretes} onChange={(v) => setKind("lembretes", v)} />
            </>
          ) : null}
        </View>
        {session ? <View style={s.card}><EmailConsent profileId={session.user.id} /></View> : null}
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
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 4, borderWidth: 1, borderColor: theme.line },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  sep: { height: 1, backgroundColor: theme.line },
  sw: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: theme.control, justifyContent: "center" },
  swOn: { backgroundColor: theme.accent },
  knob: { position: "absolute", left: 3, width: 20, height: 20, borderRadius: radius.pill, backgroundColor: theme.onColor },
});

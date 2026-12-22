// Loja: abrir, fechar ou pausar, aceitar ou não pedido agendado, e sair.
import { formatPhoneBR } from "@app/shared";
import { useState } from "react";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChangePhone } from "../../components/change-phone";
import { Button, Card, ErrorText, Header, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { forgetPushToken } from "../../lib/push";
import { useSession } from "../../lib/session";
import { useSavedPrinter } from "../../lib/printer";
import { useStore } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function StoreAccount() {
  const { session } = useSession();
  const { store, refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const { printer } = useSavedPrinter();
  if (!store) return <Loading />;

  const paused = store.paused_until != null && new Date(store.paused_until).getTime() > now;
  const setOpen = async (open: boolean, pause = 0) => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("set_store_open", { store: store.id, open, pause_minutes: pause });
    setBusy(false);
    if (e) setError(friendly(e)); else refresh();
  };
  const setScheduled = async (on: boolean) => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.from("stores").update({ accepts_scheduled: on }).eq("id", store.id);
    setBusy(false);
    if (e) setError(friendly(e)); else refresh();
  };

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content}>
        <Header title={store.name} subtitle={session?.user.phone ? formatPhoneBR(session.user.phone) : undefined} />
        <View style={[s.status, { backgroundColor: paused ? theme.goldBg : store.is_open ? theme.greenBg : theme.dangerBg }]}>
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: store.is_open }} accessibilityLabel={store.is_open ? "Fechar a loja" : "Abrir a loja"}
            disabled={busy} onPress={() => setOpen(!store.is_open)} style={s.statusRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="h2" style={{ color: paused ? theme.gold : store.is_open ? theme.greenSoft : theme.danger }}>
                {paused ? "Loja pausada" : store.is_open ? "Loja aberta" : "Loja fechada"}
              </T>
              <T v="small" style={{ color: theme.text }}>
                {paused ? `Volta a receber às ${hm.format(new Date(store.paused_until!))}` : store.is_open ? "Recebendo pedidos agora" : "Não recebe pedidos. Toque para abrir."}
              </T>
            </View>
            <View style={[s.switch, { backgroundColor: store.is_open ? theme.green : theme.surface2 }, busy && { opacity: 0.6 }]}>
              <View style={[s.knob, { left: store.is_open ? 31 : 3 }]} />
            </View>
          </Pressable>
          {store.is_open && !paused ? (
            <Pressable onPress={() => setOpen(true, 30)} disabled={busy} accessibilityRole="button" style={s.pause}>
              <Icon name="pause-circle-outline" size={18} color={theme.text} />
              <T v="title" style={{ fontSize: 14 }}>Pausar 30 minutos</T>
              <T v="small" style={{ flex: 1, textAlign: "right" }}>cozinha cheia</T>
            </Pressable>
          ) : null}
          {paused ? <Button label="Voltar a receber agora" kind="green" disabled={busy} onPress={() => setOpen(true)} /> : null}
          <ErrorText>{error}</ErrorText>
        </View>
        {store.screens.includes("dados") ? (
          <Pressable onPress={() => setScheduled(!store.accepts_scheduled)} disabled={busy} accessibilityRole="switch"
            accessibilityState={{ checked: store.accepts_scheduled, disabled: busy }} accessibilityLabel="Aceitar pedido agendado"
            style={({ pressed }) => [s.option, pressed && { opacity: 0.85 }]}>
            <Icon name="calendar-outline" />
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title">Aceitar pedido agendado</T>
              <T v="muted">{store.accepts_scheduled
                ? "O cliente pode marcar dia e hora. O pedido chega perto da hora marcada."
                : "Desligado: o cliente só pede para agora. Os já agendados continuam valendo."}</T>
            </View>
            <View style={[s.switch, { backgroundColor: store.accepts_scheduled ? theme.green : theme.surface2 }, busy && { opacity: 0.6 }]}>
              <View style={[s.knob, { left: store.accepts_scheduled ? 31 : 3 }]} />
            </View>
          </Pressable>
        ) : null}
        {store.screens.includes("cupons") ? (
          <Card onPress={() => router.push("/loja-promocoes")} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Icon name="pricetag-outline" />
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title">Promoções</T>
              <T v="muted">Modelos prontos: primeiro pedido, frete grátis, desconto do dia e outros</T>
            </View>
            <Icon name="chevron-forward" color={theme.muted} />
          </Card>
        ) : null}
        <Card onPress={() => router.push("/loja-impressora")} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Icon name="print-outline" />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="title">Impressora</T>
            <T v="muted">{printer ? `${printer.name}${printer.autoPrint ? " · imprime ao aceitar" : ""}` : "Ligar uma impressora térmica por Bluetooth"}</T>
          </View>
          <Icon name="chevron-forward" color={theme.muted} />
        </Card>
        <Card>
          <T v="title">Cadastro de produtos, horários e equipe</T>
          <T v="muted">Ficam no painel da loja, no computador (ou pelo navegador do celular). Aqui no app você pausa produtos, vê o dia e os repasses.</T>
        </Card>
        {session ? <ChangePhone currentPhone={session.user.phone} /> : null}
        <Pressable onPress={() => { void forgetPushToken().then(() => supabase.auth.signOut()); }} accessibilityRole="button" style={s.exit}>
          <Icon name="log-out-outline" size={18} color={theme.muted} />
          <T v="muted">Sair da conta</T>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  status: { borderRadius: 20, padding: 16, gap: 12 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 },
  switch: { width: 62, height: 34, borderRadius: 17 },
  knob: { position: "absolute", top: 3, width: 28, height: 28, borderRadius: 14, backgroundColor: "#fff" },
  pause: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(0,0,0,0.25)", borderRadius: 14, paddingHorizontal: 14, minHeight: 48 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: 18, padding: 16, minHeight: 56 },
  exit: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48 },
});

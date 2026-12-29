// Loja: abrir, fechar ou pausar; aceitar ou não pedido agendado; primeiros passos;
// atalhos grandes para Minha loja, prévia, promoções, impressora e central.
import { formatPhoneBR } from "@app/shared";
import { useState } from "react";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppearancePicker, TextSizePicker } from "../../components/appearance-picker";
import { ChangePhone } from "../../components/change-phone";
import { FirstStepsCard } from "../../components/first-steps";
import { MenuRow } from "../../components/form";
import { Button, Card, ErrorText, Header, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { forgetPushToken } from "../../lib/push";
import { useSession } from "../../lib/session";
import { useSavedPrinter } from "../../lib/printer";
import { useStore } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function StoreAccount() {
  const { session } = useSession();
  const { store, stores, choose, refresh } = useStore();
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
        {/* Dono de mais de uma loja: escolhe qual o app mostra (pedidos, cardápio e repasses são da loja escolhida) */}
        {stores.length > 1 ? (
          <Card style={{ gap: 10 }}>
            <T v="title">Suas lojas · {stores.length}</T>
            <View style={s.storeChips} accessibilityRole="radiogroup">
              {stores.map((x) => {
                const on = x.id === store.id;
                return (
                  <Pressable key={x.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { if (!on) choose(x.id); }}
                    style={[s.storeChip, on && s.storeChipOn]}>
                    <T v="small" style={{ color: on ? theme.onColor : theme.text, fontFamily: fonts.bold }}>{x.name}</T>
                  </Pressable>
                );
              })}
            </View>
            <T v="small">O celular toca só com pedido da loja escolhida. Para cuidar das outras ao mesmo tempo, use o painel da loja no computador.</T>
          </Card>
        ) : null}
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
            <View style={[s.switch, { backgroundColor: store.is_open ? theme.green : theme.control }, busy && { opacity: 0.6 }]}>
              <View style={[s.knob, { left: store.is_open ? 31 : 3 }]} />
            </View>
          </Pressable>
          {store.is_open && !paused ? (
            <Pressable onPress={() => setOpen(true, 30)} disabled={busy} accessibilityRole="button" style={s.pause}>
              <Icon name="pause-circle-outline" size={18} color={theme.text} />
              <T v="title" style={{ fontSize: font.md }}>Pausar 30 minutos</T>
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
            <View style={[s.switch, { backgroundColor: store.accepts_scheduled ? theme.green : theme.control }, busy && { opacity: 0.6 }]}>
              <View style={[s.knob, { left: store.accepts_scheduled ? 31 : 3 }]} />
            </View>
          </Pressable>
        ) : null}
        <FirstStepsCard storeId={store.id} compact />
        <View style={{ gap: 10 }}>
          {store.screens.includes("dados") ? (
            <MenuRow icon="storefront-outline" title="Minha loja" hint="Foto, logo, horários, pedido mínimo, tempo de preparo e Pix" onPress={() => router.push("/loja-dados")} />
          ) : null}
          {store.screens.includes("cardapio") ? (
            <MenuRow icon="eye-outline" title="Ver como o cliente vê" hint="Confira a loja e os produtos do jeito que aparecem no app" onPress={() => router.push("/loja-vitrine")} />
          ) : null}
          {store.screens.includes("cupons") ? (
            <MenuRow icon="pricetag-outline" title="Cupons e promoções" hint="Criar, editar e modelos prontos: primeiro pedido, frete grátis, desconto do dia" onPress={() => router.push("/loja-promocoes")} />
          ) : null}
          {store.isOwner ? (
            <MenuRow icon="people-outline" title="Equipe" hint="Funcionários e o que cada um pode usar" onPress={() => router.push("/loja-equipe")} />
          ) : null}
          <MenuRow icon="print-outline" title="Impressora" hint={printer ? `${printer.name}${printer.autoPrint ? " · imprime ao aceitar" : ""}` : "Ligar uma impressora térmica por Bluetooth"} onPress={() => router.push("/loja-impressora")} />
          <MenuRow icon="chatbubbles-outline" title="Falar com a central" hint="Dúvida, problema ou sugestão" onPress={() => router.push("/loja-suporte")} />
        </View>
        <T v="small" style={{ textAlign: "center" }}>Relatórios, assistente de pizzas e combos ficam no painel da loja, no computador.</T>
        {session ? <ChangePhone currentPhone={session.user.phone} /> : null}
        <AppearancePicker />
        <TextSizePicker />
        <Pressable onPress={() => { void forgetPushToken().then(() => supabase.auth.signOut()); }} accessibilityRole="button" style={s.exit}>
          <Icon name="log-out-outline" size={18} color={theme.muted} />
          <T v="muted">Sair da conta</T>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  storeChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  storeChip: { paddingHorizontal: 14, minHeight: 40, justifyContent: "center", borderRadius: radius.pill, backgroundColor: theme.surface2 },
  storeChipOn: { backgroundColor: theme.accent },
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  status: { borderRadius: radius.lg, padding: 16, gap: 12 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 },
  switch: { width: 62, height: 34, borderRadius: radius.pill },
  knob: { position: "absolute", top: 3, width: 28, height: 28, borderRadius: radius.pill, backgroundColor: theme.onColor },
  pause: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.inkGlass, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 48 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 16, minHeight: 56 },
  exit: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48 },
});

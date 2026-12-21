// Loja: abrir, fechar ou pausar, e sair.
import { formatPhoneBR } from "@app/shared";
import { useState } from "react";
import { router } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Header, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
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

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content}>
        <Header title={store.name} subtitle={session?.user.phone ? formatPhoneBR(session.user.phone) : undefined} />
        <Card style={{ gap: 12 }}>
          <Chip label={paused ? `Pausada até ${hm.format(new Date(store.paused_until!))}` : store.is_open ? "Loja aberta: recebendo pedidos" : "Loja fechada: não recebe pedidos"}
            tone={paused ? "gold" : store.is_open ? "green" : "danger"} />
          {store.is_open
            ? <Button label="Fechar a loja" kind="secondary" busy={busy} onPress={() => setOpen(false)} />
            : <Button label="Abrir a loja" kind="green" busy={busy} onPress={() => setOpen(true)} />}
          {store.is_open && !paused ? <Button label="Pausar 30 minutos" kind="secondary" disabled={busy} onPress={() => setOpen(true, 30)} /> : null}
          {paused ? <Button label="Voltar a receber agora" kind="green" disabled={busy} onPress={() => setOpen(true)} /> : null}
          <ErrorText>{error}</ErrorText>
        </Card>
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
        <Button label="Sair" kind="secondary" onPress={() => { void supabase.auth.signOut(); }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
});

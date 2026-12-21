// Repasses da loja no celular: saldo, cobrança em aberto e o extrato de cada fechamento.
import { PAYOUT_STATUS_LABEL, dayBR, formatBRL, payoutChargeNotice, runningStatementPeriod, type StorePayout } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Chip, ErrorText, Header, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { useStore } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

export default function StorePayouts() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const allowed = store?.screens.includes("repasses") ?? false;
  const [rows, setRows] = useState<StorePayout[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId || !allowed) return;
    const { data, error: e } = await supabase.from("payouts").select("id, week, period_end, amount_cents, status, due_date, details")
      .eq("owner_type", "loja").eq("owner_id", storeId).order("week", { ascending: false }).limit(26);
    if (e) setError(friendly(e)); else setError(null);
    setRows((data ?? []) as StorePayout[]);
  }, [storeId, allowed]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!store) return <Loading />;
  if (!allowed) {
    return (
      <SafeAreaView style={s.screen} edges={["top"]}>
        <View style={s.content}><Header title="Repasses" /><Card><T v="title">Tela não liberada</T><T v="muted">Peça ao dono da loja para liberar os Repasses para você em Equipe.</T></Card></View>
      </SafeAreaView>
    );
  }
  if (rows === null) return <Loading />;

  const openSum = rows.filter((r) => r.status === "aguardando_conferencia").reduce((a, r) => a + r.amount_cents, 0);
  const running = runningStatementPeriod(rows);
  const openStatement = (from: string, to: string, payout?: string) =>
    router.push({ pathname: "/loja-extrato", params: payout ? { from, to, payout } : { from, to } });

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content}>
        <Header title="Repasses" subtitle="O fechamento segue o prazo escolhido pela loja (semanal, quinzenal ou mensal)" />
        <ErrorText>{error}</ErrorText>
        <Card style={s.hero}>
          <T v="small" style={{ color: "#fff" }}>{openSum >= 0 ? "A receber" : "A pagar para a cidade"} · fechamentos ainda não conferidos</T>
          <T v="big" style={{ color: "#fff" }}>{formatBRL(Math.abs(openSum))}</T>
        </Card>

        {rows.map((r) => {
          const notice = payoutChargeNotice(r);
          if (!notice) return null;
          return (
            <Card key={`c${r.id}`} style={[{ gap: 6 }, s.charge]}>
              <Chip label={notice === "vencida" ? "Cobrança vencida" : notice === "vence_hoje" ? "Cobrança vence hoje" : "Cobrança em aberto"} tone={notice === "em_aberto" ? "gold" : "danger"} />
              <T v="title">{formatBRL(-r.amount_cents)}</T>
              <T v="muted">{notice === "vencida" ? "A loja fica bloqueada até a central confirmar o pagamento." : `Vence em ${dayBR(r.due_date!)}. Sem pagamento, a loja é bloqueada no dia seguinte ao vencimento.`} Pague por Pix para a central da cidade. Não há multa nem juros.</T>
            </Card>
          );
        })}

        <Card onPress={() => openStatement(running.from, running.to)} style={s.line}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="title">Período em andamento</T>
            <T v="small">{dayBR(running.from, true)} até hoje · ainda não fechado</T>
          </View>
          <T v="accent">Ver extrato</T>
          <Icon name="chevron-forward" color={theme.accentSoft} />
        </Card>

        <T v="h2">Fechamentos</T>
        {rows.length === 0 ? <Card><T v="muted">Nenhum fechamento ainda. O primeiro aparece quando o período escolhido terminar.</T></Card> : null}
        {rows.map((r) => (
          <Card key={r.id} onPress={() => openStatement(r.week, r.period_end, r.id)} style={s.line}>
            <View style={{ flex: 1, gap: 4 }}>
              <T v="title">{dayBR(r.week, true)} a {dayBR(r.period_end, true)}</T>
              <T v="small">{r.amount_cents >= 0 ? "A loja recebe" : "A loja paga à cidade"}</T>
            </View>
            <View style={{ alignItems: "flex-end", gap: 4 }}>
              <T v="title">{formatBRL(Math.abs(r.amount_cents))}</T>
              <Chip label={PAYOUT_STATUS_LABEL[r.status] ?? r.status} tone={r.status === "aguardando_conferencia" ? "gold" : "green"} />
            </View>
            <Icon name="chevron-forward" color={theme.muted} />
          </Card>
        ))}
        <T v="small">Saldo positivo: a cidade paga à loja. Saldo negativo: a loja recebeu direto do cliente (dinheiro, maquininha, Pix dela) e deve a comissão e a entrega.</T>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  hero: { backgroundColor: theme.accent, gap: 4 },
  charge: { borderWidth: 1, borderColor: theme.danger },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
});

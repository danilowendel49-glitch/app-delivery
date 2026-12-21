// Carteira (protótipo Carteira.dc.html): a receber na segunda, ganhos por período e últimas entregas.
import { formatBRL, formatKm } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Header, Loading, T } from "../../components/ui";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Wallet = {
  payout_date: string; balance_cents: number; cash_cents: number; earned_cents: number; bonus_cents: number;
  deliveries: number; km: number; week_days: number[];
  recent: { id: string; number: number; at: string; store_name: string; neighborhood: string | null; km: number | null; amount_cents: number | null; bonus_cents: number }[];
};
const PERIODS = [["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"]] as const;
const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

const dayMonth = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
};
const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function Carteira() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>("semana");
  const [w, setW] = useState<Wallet | null>(null);

  useFocusEffect(useCallback(() => {
    void supabase.rpc("partner_wallet", { period }).then(({ data }) => setW(data as unknown as Wallet));
  }, [period]));

  if (!w) return <Loading />;
  const max = Math.max(1, ...w.week_days);
  const todayIdx = (new Date().getDay() + 6) % 7;

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <Header title="Carteira" subtitle="Seus ganhos e o Pix de segunda" />
        <View style={s.hero}>
          <T v="small" style={{ color: "#fff", opacity: 0.9 }}>
            {w.balance_cents >= 0 ? `A receber na segunda, ${dayMonth(w.payout_date)}` : `Você repassa na segunda, ${dayMonth(w.payout_date)}`}
          </T>
          <T v="big" style={{ color: "#fff" }}>{formatBRL(Math.abs(w.balance_cents))}</T>
          <T v="small" style={{ color: "#fff", opacity: 0.9 }}>
            {w.cash_cents > 0 ? `Já descontado ${formatBRL(w.cash_cents)} que você recebeu em dinheiro dos clientes. ` : ""}
            Pix automático para a chave cadastrada, sem precisar pedir.
          </T>
        </View>

        <Button label="Ver extrato semana a semana" kind="secondary" onPress={() => router.push("/extrato")} />

        <View style={s.tabs}>
          {PERIODS.map(([key, label]) => (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: period === key }} onPress={() => setPeriod(key)}
              style={[s.tab, period === key && { backgroundColor: theme.text }]}>
              <T v="title" style={{ fontSize: 13, color: period === key ? theme.background : theme.muted }}>{label}</T>
            </Pressable>
          ))}
        </View>

        <View style={s.grid}>
          <Card style={s.cell}><T v="small">Ganhos</T><T v="h2">{formatBRL(w.earned_cents)}</T></Card>
          <Card style={s.cell}><T v="small">Entregas</T><T v="h2">{w.deliveries}</T></Card>
          <Card style={s.cell}><T v="small">Bônus e metas</T><T v="h2">{formatBRL(w.bonus_cents)}</T></Card>
          <Card style={s.cell}><T v="small">Km rodados</T><T v="h2">{formatKm(w.km).replace(",0 ", " ")}</T></Card>
        </View>

        <Card>
          <T v="title">Esta semana</T>
          <View style={s.bars}>
            {w.week_days.map((v, i) => (
              <View key={i} style={s.barCol}>
                <View style={[s.bar, { height: Math.max(4, (v / max) * 90), backgroundColor: i === todayIdx ? theme.accent : theme.surface2 }]} />
                <T v="small" style={i === todayIdx ? { color: theme.text } : undefined}>{DAYS[i]}</T>
              </View>
            ))}
          </View>
        </Card>

        <Card style={{ gap: 0 }}>
          <T v="title" style={{ marginBottom: 6 }}>Últimas entregas</T>
          {w.recent.length === 0 ? <T v="muted">Nenhuma entrega neste período.</T> : null}
          {w.recent.map((r) => (
            <View key={r.id} style={s.item}>
              <View style={{ flex: 1 }}>
                <T v="body" lines={1}>{r.store_name} → {r.neighborhood ?? "cliente"}</T>
                <T v="small">{hm(r.at)} · {formatKm(r.km)} · #{r.number}</T>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <T v="title">{formatBRL(r.amount_cents ?? 0)}</T>
                {r.bonus_cents > 0 ? <T v="small" style={{ color: theme.gold }}>com {formatBRL(r.bonus_cents)} de bônus</T> : null}
              </View>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  hero: { backgroundColor: theme.accent, borderRadius: 22, padding: 20, gap: 4 },
  tabs: { flexDirection: "row", backgroundColor: theme.surface, borderRadius: 12, padding: 4, gap: 4 },
  tab: { flex: 1, borderRadius: 9, paddingVertical: 8, alignItems: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cell: { flexBasis: "47%", flexGrow: 1, gap: 2 },
  bars: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: 120, marginTop: 8 },
  barCol: { alignItems: "center", gap: 6, flex: 1 },
  bar: { width: 22, borderRadius: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: theme.surface2 },
});

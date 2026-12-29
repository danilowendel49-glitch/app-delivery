// Carteira (protótipo Carteira.dc.html): a receber na segunda, ganhos por período e últimas entregas.
import { formatBRL, formatKm } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WeekBars } from "../../components/motion";
import { Button, Card, CountUp, Header, Loading, T } from "../../components/ui";
import { supabase } from "../../lib/supabase";
import { theme, font, radius } from "../../theme";

type Wallet = {
  payout_date: string; balance_cents: number; cash_cents: number; earned_cents: number; bonus_cents: number;
  deliveries: number; rides?: number; parcels?: number; km: number; week_days: number[];
  recent: { id: string; number: number; at: string; kind?: "pedido" | "moto" | "encomenda"; store_name: string; neighborhood: string | null; km: number | null; amount_cents: number | null; bonus_cents: number }[];
};
const PERIODS = [["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"]] as const;

const dayMonth = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
};
const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const dayOf = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
/** Hora da entrega; se não foi hoje, com o dia na frente (21:46 de ontem não pode parecer de hoje). */
const whenOf = (iso: string) => {
  const d = new Date(iso);
  const today = dayOf(new Date());
  const day = dayOf(d);
  if (day === today) return hm(iso);
  return `${day === dayOf(new Date(Date.now() - 86_400_000)) ? "ontem" : day}, ${hm(iso)}`;
};

export default function Carteira() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>("semana");
  const [w, setW] = useState<Wallet | null>(null);

  useFocusEffect(useCallback(() => {
    void supabase.rpc("partner_wallet", { period }).then(({ data }) => setW(data as unknown as Wallet));
  }, [period]));

  if (!w) return <Loading />;

  // Corridas de passageiro e encomendas entram na conta junto com as entregas de pedidos
  const trips = (w.rides ?? 0) + (w.parcels ?? 0);
  const onlyRides = w.deliveries === 0 && (w.parcels ?? 0) === 0 && (w.rides ?? 0) > 0;
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <Header title="Carteira" subtitle={w.balance_cents >= 0 ? "Seus ganhos e o Pix de segunda" : "Seus ganhos e o acerto de segunda"} />
        <View style={s.hero}>
          <T v="small" style={{ color: theme.onColor, opacity: 0.9 }}>
            {w.balance_cents >= 0 ? `A receber na segunda, ${dayMonth(w.payout_date)}` : `Você repassa na segunda, ${dayMonth(w.payout_date)}`}
          </T>
          <CountUp value={Math.abs(w.balance_cents)} format={formatBRL} style={{ color: theme.onColor }} />
          <T v="small" style={{ color: theme.onColor, opacity: 0.9 }}>
            {w.cash_cents > 0 ? `Já descontados ${formatBRL(w.cash_cents)} recebidos em dinheiro. ` : ""}
            {w.balance_cents >= 0 ? "Pix automático na sua chave." : "Esse valor você acerta com a central."}
          </T>
        </View>

        <Button label="Ver extrato semana a semana" kind="secondary" onPress={() => router.push("/extrato")} />

        <View style={s.tabs}>
          {PERIODS.map(([key, label]) => (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: period === key }} onPress={() => setPeriod(key)}
              style={[s.tab, period === key && { backgroundColor: theme.text }]}>
              <T v="title" style={{ fontSize: font.sm, color: period === key ? theme.background : theme.muted }}>{label}</T>
            </Pressable>
          ))}
        </View>

        <View style={s.grid}>
          <Card style={s.cell}><T v="small">Ganhos</T><T v="h2">{formatBRL(w.earned_cents)}</T></Card>
          <Card style={s.cell}><T v="small">{trips > 0 ? (w.deliveries > 0 ? "Entregas e corridas" : onlyRides ? "Corridas" : "Entregas e encomendas") : "Entregas"}</T><T v="h2">{w.deliveries + trips}</T></Card>
          <Card style={s.cell}><T v="small">Bônus e metas</T><T v="h2">{formatBRL(w.bonus_cents)}</T></Card>
          <Card style={s.cell}><T v="small">Km rodados</T><T v="h2">{formatKm(w.km).replace(",0 ", " ")}</T></Card>
        </View>

        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <T v="title">Esta semana</T>
            <T v="title" style={{ color: theme.greenSoft }}>{formatBRL(w.week_days.reduce((a, b) => a + b, 0))}</T>
          </View>
          <WeekBars days={w.week_days} height={90} />
        </Card>

        <Card style={{ gap: 0 }}>
          <T v="title" style={{ marginBottom: 6 }}>{onlyRides ? "Últimas corridas" : trips > 0 ? "Últimas entregas e corridas" : "Últimas entregas"}</T>
          {w.recent.length === 0 ? <T v="muted">Nada neste período ainda.</T> : null}
          {w.recent.map((r) => (
            <View key={r.id} style={s.item}>
              <View style={{ flex: 1 }}>
                <T v="body" lines={1}>{r.store_name} → {r.neighborhood ?? (r.kind === "moto" ? "destino" : "cliente")}</T>
                <T v="small">{whenOf(r.at)} · {formatKm(r.km)} · #{r.number}</T>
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
  hero: { backgroundColor: theme.accent, borderRadius: radius.xl, padding: 22, gap: 4, overflow: "hidden" },
  tabs: { flexDirection: "row", backgroundColor: theme.surface, borderRadius: radius.md, padding: 4, gap: 4 },
  tab: { flex: 1, borderRadius: radius.sm, paddingVertical: 8, alignItems: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cell: { flexBasis: "47%", flexGrow: 1, gap: 2 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: theme.surface2 },
});

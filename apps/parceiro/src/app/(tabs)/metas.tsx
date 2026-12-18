// Metas e ranking (protótipo Metas.dc.html)
import { formatBRL, goalPercent } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, Header, Icon, Loading, Progress, T } from "../../components/ui";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

type Goals = {
  level: string; rating: number | null; accept_rate: number | null; rain_bonus_cents: number; rain_until: string | null; city: string;
  goals: { id: string; title: string; period: string; target: number; bonus_cents: number; until_time: string | null; done: number; paid: boolean }[];
  ranking: { pos: number; me: boolean; name: string; rating: number | null; deliveries: number }[];
};

export default function Metas() {
  const [g, setG] = useState<Goals | null>(null);
  useFocusEffect(useCallback(() => {
    void supabase.rpc("partner_goals_progress").then(({ data }) => setG(data as unknown as Goals));
  }, []));
  if (!g) return <Loading />;
  const rainUntil = g.rain_until ? new Date(g.rain_until).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <Header title="Metas e incentivos" subtitle={`Bônus e ranking de ${g.city}`} />

        {g.goals.length === 0 ? <Card><T v="muted">A cidade ainda não criou metas para hoje.</T></Card> : null}
        {g.goals.map((goal) => (
          <Card key={goal.id} style={{ gap: 8 }}>
            <View style={s.between}>
              <T v="title">{goal.title}</T>
              <View style={s.badge}><T v="small" style={{ color: theme.gold }}>Bônus {formatBRL(goal.bonus_cents)}</T></View>
            </View>
            <Progress percent={goalPercent(goal.done, goal.target)} color={goal.paid ? theme.green : theme.accent} />
            <T v="small">
              {Math.min(goal.done, goal.target)} de {goal.target} entregas
              {goal.paid ? " · meta batida, bônus na carteira" : goal.until_time ? ` · termina às ${goal.until_time.replace(":00", "h")}` : goal.period === "semana" ? " · até domingo" : ""}
            </T>
          </Card>
        ))}

        {g.rain_bonus_cents > 0 ? (
          <Card style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <Icon name="rainy-outline" size={28} color={theme.blue} />
            <View style={{ flex: 1 }}>
              <T v="title">Chuva na cidade</T>
              <T v="small">Entregas valem + {formatBRL(g.rain_bonus_cents)}{rainUntil ? ` até as ${rainUntil}` : ""}</T>
            </View>
          </Card>
        ) : null}

        <Card style={{ gap: 0 }}>
          <View style={[s.between, { marginBottom: 6 }]}>
            <T v="title">Ranking de {g.city}</T><T v="small">esta semana</T>
          </View>
          {g.ranking.map((r) => (
            <View key={r.pos} style={[s.rank, r.me && { backgroundColor: theme.surface2 }]}>
              <T v="title" style={{ width: 30, color: r.pos === 1 ? theme.gold : theme.text }}>{r.pos}º</T>
              <T v="body" style={{ flex: 1 }}>{r.me ? `Você (${r.name})` : r.name}</T>
              <T v="small">{r.rating ? `★ ${r.rating.toLocaleString("pt-BR")} · ` : ""}{r.deliveries}</T>
            </View>
          ))}
        </Card>

        <Card>
          <T v="title">Seu nível: {g.level}</T>
          <T v="small">
            Nível Ouro: nota acima de 4,8 e menos de 5% de recusas. Quem está no nível Ouro recebe os pedidos primeiro.
            {g.accept_rate != null ? ` Sua taxa de aceite: ${Number(g.accept_rate).toLocaleString("pt-BR")}%.` : ""}
          </T>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: { backgroundColor: "rgba(253,186,116,0.12)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  rank: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 10 },
});

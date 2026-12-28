// Metas e ranking (protótipo Metas.dc.html), com a meta pessoal do entregador no alto
import { formatBRL } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ring } from "../../components/motion";
import { PersonalGoalCard, type PersonalGoal } from "../../components/personal-goal";
import { Card, FadeIn, Header, Icon, Loading, T } from "../../components/ui";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Goals = {
  level: string; rating: number | null; accept_rate: number | null; rain_bonus_cents: number; rain_until: string | null; city: string;
  goals: { id: string; title: string; period: string; target: number; bonus_cents: number; until_time: string | null; done: number; paid: boolean }[];
  personal: PersonalGoal | null;
  ranking: { pos: number; me: boolean; name: string; rating: number | null; deliveries: number }[];
};

export default function Metas() {
  const [g, setG] = useState<Goals | null>(null);
  const load = useCallback(() => {
    void supabase.rpc("partner_goals_progress").then(({ data }) => setG(data as unknown as Goals));
  }, []);
  useFocusEffect(load);
  if (!g) return <Loading />;
  const rainUntil = g.rain_until ? new Date(g.rain_until).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <Header title="Metas e incentivos" subtitle={`Sua meta, bônus e ranking de ${g.city}`} />

        <PersonalGoalCard goal={g.personal ?? null} onChanged={load} />

        <View style={{ gap: 2, marginTop: 4 }}>
          <T v="h2">Metas da cidade</T>
          <T v="small">Criadas pela central de {g.city}. Batendo, o bônus entra na carteira.</T>
        </View>
        {g.goals.length === 0 ? <Card><T v="muted">A cidade ainda não criou metas para hoje.</T></Card> : null}
        <View style={s.goals}>
          {g.goals.map((goal, i) => {
            const pct = goal.target ? Math.min(goal.done, goal.target) / goal.target : 0;
            return (
              <FadeIn key={goal.id} delay={i * 80} style={s.goalCell}>
                <Card style={{ alignItems: "center", gap: 8, paddingVertical: 18 }}>
                  <Ring size={110} stroke={10} progress={pct} color={goal.paid ? theme.greenText : theme.accent}>
                    {goal.paid ? <Icon name="checkmark" size={36} color={theme.greenText} /> : (
                      <>
                        <T v="h2" style={{ fontSize: font.xl }}>{Math.min(goal.done, goal.target)}<T v="small">/{goal.target}</T></T>
                        <T v="small">entregas</T>
                      </>
                    )}
                  </Ring>
                  <T v="title" style={{ textAlign: "center" }} lines={2}>{goal.title}</T>
                  <View style={s.badge}><T v="small" style={{ color: theme.gold, fontFamily: fonts.bold }}>+ {formatBRL(goal.bonus_cents)}</T></View>
                  <T v="small" style={{ textAlign: "center" }}>
                    {goal.paid ? "Bônus na carteira" : goal.until_time ? `Termina às ${goal.until_time.replace(":00", "h")}` : goal.period === "semana" ? "Até domingo" : "Hoje"}
                  </T>
                </Card>
              </FadeIn>
            );
          })}
        </View>

        {g.rain_bonus_cents > 0 ? (
          <Card style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <Icon name="rainy-outline" size={28} color={theme.blue} />
            <View style={{ flex: 1 }}>
              <T v="title">Chuva na cidade</T>
              <T v="small">Entregas valem + {formatBRL(g.rain_bonus_cents)}{rainUntil ? ` até as ${rainUntil}` : ""}</T>
            </View>
          </Card>
        ) : null}

        <Card style={{ gap: 12 }}>
          <View style={s.between}><T v="title">Ranking de {g.city}</T><T v="small">entregas na semana</T></View>
          {/* Pódio dos 3 primeiros */}
          <View style={s.podium}>
            {[1, 0, 2].map((idx) => {
              const r = g.ranking[idx];
              if (!r) return <View key={idx} style={{ flex: 1 }} />;
              const h = [96, 72, 56][idx]!;
              const color = [theme.medalGold, theme.medalSilver, theme.medalBronze][idx]!;
              return (
                <FadeIn key={idx} delay={idx * 120} style={{ flex: 1, alignItems: "center", gap: 6 }}>
                  <View style={[s.podAvatar, { borderColor: color }, r.me && { backgroundColor: theme.accent }]}><T v="title">{r.name.slice(0, 1)}</T></View>
                  <T v="small" lines={1} style={{ color: theme.text, fontFamily: fonts.bold }}>{r.me ? "Você" : r.name}</T>
                  <View style={[s.podBar, { height: h, backgroundColor: `${color}33`, borderColor: color }]}>
                    <T v="h2" style={{ color }}>{r.pos}º</T>
                    <T v="small">{r.deliveries}</T>
                  </View>
                </FadeIn>
              );
            })}
          </View>
          {g.ranking.slice(3).map((r) => (
            <View key={r.pos} style={[s.rank, r.me && { backgroundColor: theme.surface2 }]}>
              <T v="title" style={{ width: 30 }}>{r.pos}º</T>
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
  badge: { backgroundColor: theme.goldTint, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  goals: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  goalCell: { flexBasis: "47%", flexGrow: 1 },
  podium: { flexDirection: "row", alignItems: "flex-end", gap: 10, paddingTop: 6 },
  podAvatar: { width: 44, height: 44, borderRadius: radius.pill, borderWidth: 2, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  podBar: { width: "100%", borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, borderWidth: 1.5, borderBottomWidth: 0, alignItems: "center", justifyContent: "center", gap: 2 },
  rank: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 8, borderRadius: radius.sm },
});

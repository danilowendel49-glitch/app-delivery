// Metas e ranking (protótipo Metas.dc.html), com a meta pessoal do entregador no alto
import { usePartnerModes } from "../../components/mode-card";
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
  goals: { id: string; title: string; kind?: "entregas" | "ganhos" | "pico"; from_time?: string | null; period: string; target: number; bonus_cents: number; until_time: string | null; done: number; paid: boolean }[];
  personal: PersonalGoal | null;
  ranking: { pos: number; me: boolean; deliveries: number }[];
  ranking_total?: number;
};

const hour = (t: string) => t.replace(":00", "h");

export default function Metas() {
  const [g, setG] = useState<Goals | null>(null);
  const load = useCallback(() => {
    void supabase.rpc("partner_goals_progress").then(({ data }) => setG(data as unknown as Goals));
  }, []);
  useFocusEffect(load);
  const { modes } = usePartnerModes(null);
  if (!g) return <Loading />;
  const motoOnly = !!modes?.moto_only;
  const me = g.ranking.find((r) => r.me);
  const rainUntil = g.rain_until ? new Date(g.rain_until).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        <Header title="Metas e incentivos" subtitle={`Sua meta, bônus e sua posição em ${g.city}`} />

        <PersonalGoalCard goal={g.personal ?? null} onChanged={load} noun={motoOnly ? "corridas" : "entregas"} />

        {motoOnly ? (
          // Só mototaxista: as metas da cidade, a chuva e a posição contam entregas de pedidos, que ele não faz
          <Card style={{ gap: 4 }}>
            <T v="title">Metas da cidade</T>
            <T v="small">As metas com bônus e a posição na cidade valem para entregas de pedidos. No modo passageiros, acompanhe o seu dia pela sua meta aqui em cima e pela Carteira.</T>
          </Card>
        ) : (
          <>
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
                  <Card style={{ alignItems: "center", gap: 8, paddingVertical: 18, flex: 1 }}>
                    <Ring size={110} stroke={10} progress={pct} color={goal.paid ? theme.greenText : theme.accent}>
                      {goal.paid ? <Icon name="checkmark" size={36} color={theme.greenText} /> : (
                        <>
                          {goal.kind === "ganhos" ? (
                            <>
                              <T v="h2" style={{ fontSize: font.lg }} lines={1}>{formatBRL(Math.min(goal.done, goal.target))}</T>
                              <T v="small">de {formatBRL(goal.target)}</T>
                            </>
                          ) : (
                            <>
                              <T v="h2" style={{ fontSize: font.xl }}>{Math.min(goal.done, goal.target)}<T v="small">/{goal.target}</T></T>
                              <T v="small">entregas</T>
                            </>
                          )}
                        </>
                      )}
                    </Ring>
                    <T v="title" style={{ textAlign: "center" }} lines={2}>{goal.title}</T>
                    <View style={s.badge}><T v="small" style={{ color: theme.gold, fontFamily: fonts.bold }}>+ {formatBRL(goal.bonus_cents)}</T></View>
                    <T v="small" style={{ textAlign: "center" }}>
                      {goal.paid ? "Bônus na carteira" : goal.kind === "pico" && goal.from_time && goal.until_time ? `Só entregas das ${hour(goal.from_time)} às ${hour(goal.until_time)}`
                        : goal.kind === "ganhos" ? `Só o valor das entregas, ${goal.period === "semana" ? "até domingo" : "hoje"}` : goal.until_time ? `Termina às ${goal.until_time.replace(":00", "h")}` : goal.period === "semana" ? "Até domingo" : "Hoje"}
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

          {/* Só a posição do próprio entregador (decisão do Danilo, 28/12): sem nome nem número dos colegas */}
          {me ? (
            <Card style={s.place}>
              <View style={s.placeBadge}><T v="h1" style={{ color: theme.medalGold }}>{me.pos}º</T></View>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="title">Sua posição em {g.city}</T>
                <T v="small">
                  {me.deliveries} {me.deliveries === 1 ? "entrega" : "entregas"} nesta semana{g.ranking_total ? ` · ${g.ranking_total} entregadores na cidade` : ""}
                </T>
              </View>
            </Card>
          ) : null}
          </>
        )}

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
  badge: { backgroundColor: theme.goldTint, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  place: { flexDirection: "row", alignItems: "center", gap: 14 },
  placeBadge: { minWidth: 64, height: 64, paddingHorizontal: 8, borderRadius: radius.lg, backgroundColor: theme.goldTint, alignItems: "center", justifyContent: "center" },
  goals: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  goalCell: { flexBasis: "47%", flexGrow: 1 },
});

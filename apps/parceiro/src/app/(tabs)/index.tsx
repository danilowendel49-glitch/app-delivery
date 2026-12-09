// Início do entregador (protótipo Main.dc.html): online/offline, ganhos do dia, meta e pedidos em andamento.
import { formatBRL, formatOnlineTime, goalPercent } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, Loading, Progress, T } from "../../components/ui";
import { firstName, usePartner } from "../../lib/partner";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

const STATUS_TEXT: Record<string, string> = {
  em_analise: "Seu cadastro está em análise pela cidade",
  suspenso: "Seu cadastro está suspenso. Fale com a cidade.",
  recusado: "Seu cadastro foi recusado",
};
const ORDER_STEP: Record<string, string> = {
  aceito: "Indo para a loja", em_preparo: "Indo para a loja", pronto: "Pedido pronto na loja", coletado: "Levando ao cliente",
};

type Goal = { id: string; title: string; period: string; target: number; bonus_cents: number; until_time: string | null; done: number; paid: boolean };

export default function Home() {
  const { home, name, setOnline, busy, error, refresh } = usePartner();
  const [goal, setGoal] = useState<Goal | null>(null);

  useFocusEffect(useCallback(() => {
    void refresh();
    void supabase.rpc("partner_goals_progress").then(({ data }) => {
      const goals = ((data as { goals?: Goal[] } | null)?.goals ?? []);
      setGoal(goals.find((g) => g.period === "dia") ?? goals[0] ?? null);
    });
  }, [refresh]));

  if (home === undefined) return <Loading />;
  if (home === null) {
    return (
      <SafeAreaView style={s.screen}>
        <T v="h1">Olá{name ? `, ${firstName(name)}` : ""}!</T>
        <Card style={{ gap: 10 }}>
          <T v="title">Você ainda não é parceiro</T>
          <T v="muted">Faça seu cadastro de entregador aqui mesmo: seus dados, o veículo e as fotos dos documentos. A central da cidade confere e libera.</T>
          <Button label="Quero ser entregador" onPress={() => router.push("/cadastro")} />
        </Card>
      </SafeAreaView>
    );
  }

  const on = home.online;
  const left = goal ? Math.max(0, goal.target - goal.done) : 0;

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 24 }}>
        {/* Mapa ilustrativo (o mapa de verdade entra com a chave do Google Maps) */}
        <View style={s.map}>
          <View style={[s.street, { top: 60, left: 0, right: 0, height: 12 }]} />
          <View style={[s.street, { top: 150, left: 0, right: 0, height: 12 }]} />
          <View style={[s.street, { left: 70, top: 0, bottom: 0, width: 12 }]} />
          <View style={[s.street, { left: 220, top: 0, bottom: 0, width: 12 }]} />
          <View style={[s.heat, { top: 30, left: 160, width: 120, height: 120 }]} />
          <View style={s.me} />
          <View style={s.mapTop}>
            <View style={s.who}>
              <View style={s.avatar}><T v="title">{firstName(name).slice(0, 1) || "?"}</T></View>
              <View>
                <T v="title" style={{ fontSize: 13 }}>{firstName(name) || "Parceiro"}</T>
                <T v="small">{home.rating ? `★ ${home.rating.toLocaleString("pt-BR")} · ` : ""}Nível {home.level}</T>
              </View>
            </View>
          </View>
          {home.busy_neighborhood && home.status === "aprovado" ? (
            <View style={s.hint}><View style={s.dot} /><T v="small" style={{ color: theme.text }}>Muitos pedidos no {home.busy_neighborhood} agora</T></View>
          ) : null}
        </View>

        {home.rain_bonus_cents > 0 ? (
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Icon name="rainy-outline" color={theme.blue} />
            <T v="title" style={{ flex: 1 }}>Chuva: cada entrega vale + {formatBRL(home.rain_bonus_cents)}</T>
          </Card>
        ) : null}

        {home.active_orders.map((o) => (
          <Pressable key={o.id} accessibilityRole="button" style={s.active}
            onPress={() => router.push({ pathname: "/rota/[id]", params: { id: o.id } })}>
            <View style={{ flex: 1 }}>
              <T v="title" style={{ color: "#fff", fontSize: 15 }}>Pedido #{o.number} · {ORDER_STEP[o.status] ?? o.status}</T>
              <T v="small" style={{ color: "#fff", opacity: 0.9 }}>{o.store_name} → {o.neighborhood ?? "cliente"} · toque para ver a rota</T>
            </View>
            <Icon name="chevron-forward" color="#fff" />
          </Pressable>
        ))}

        {home.status === "aprovado" ? (
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} disabled={busy}
            onPress={() => setOnline(!on)} style={[s.toggle, { backgroundColor: on ? theme.green : "#3A3D45" }, busy && { opacity: 0.6 }]}>
            <View style={{ flex: 1 }}>
              <T v="h2" style={{ color: "#fff" }}>{on ? "Você está online" : "Você está offline"}</T>
              <T v="small" style={{ color: "#fff", opacity: 0.85 }}>{on ? `Recebendo pedidos em ${home.city}` : "Toque para começar a receber pedidos"}</T>
            </View>
            <View style={s.switch}><View style={[s.knob, { left: on ? 25 : 3 }]} /></View>
          </Pressable>
        ) : (
          <Card style={{ gap: 8 }}>
            <T v="title">{STATUS_TEXT[home.status] ?? home.status}</T>
            {home.status === "recusado" ? (
              <>
                {home.review_note ? <T v="muted">Motivo: {home.review_note}</T> : null}
                <Button label="Corrigir e reenviar" onPress={() => router.push("/cadastro")} />
              </>
            ) : home.status === "em_analise" ? (
              <T v="muted">A central confere seus documentos, normalmente no mesmo dia. Assim que aprovar, você já pode ficar online.</T>
            ) : null}
          </Card>
        )}
        <ErrorText>{error}</ErrorText>

        {home.status === "aprovado" ? <>
        <View style={s.stats}>
          <Card style={s.stat} onPress={() => router.push("/carteira")}>
            <T v="small">Ganhos hoje</T><T v="h2">{formatBRL(home.earned_today_cents)}</T>
          </Card>
          <Card style={s.stat}><T v="small">Entregas</T><T v="h2">{home.deliveries_today}</T></Card>
          <Card style={s.stat}><T v="small">Online</T><T v="h2">{formatOnlineTime(home.online_minutes_today)}</T></Card>
        </View>

        {goal ? (
          <Card onPress={() => router.push("/metas")} style={{ gap: 8 }}>
            <View style={s.between}>
              <T v="title" style={{ fontSize: 13 }}>{goal.title}: {goal.target} entregas</T>
              <T v="title" style={{ fontSize: 13, color: theme.gold }}>+ {formatBRL(goal.bonus_cents)}</T>
            </View>
            <Progress percent={goalPercent(goal.done, goal.target)} />
            <T v="small">{goal.paid ? "Meta batida! O bônus já está na carteira." :
              `Faltam ${left} ${left === 1 ? "entrega" : "entregas"}${goal.until_time ? ` até as ${goal.until_time.replace(":00", "h")}` : ""}`}</T>
          </Card>
        ) : null}
        </> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  map: { height: 230, borderRadius: 24, backgroundColor: "#1E2026", overflow: "hidden", marginTop: 8 },
  street: { position: "absolute", backgroundColor: theme.surface2 },
  heat: { position: "absolute", borderRadius: 999, backgroundColor: theme.accent, opacity: 0.2 },
  me: { position: "absolute", top: 140, left: 140, width: 18, height: 18, borderRadius: 9, backgroundColor: theme.blue, borderWidth: 3, borderColor: "#fff" },
  mapTop: { position: "absolute", top: 12, left: 12, right: 12, flexDirection: "row", justifyContent: "space-between" },
  who: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.background, borderRadius: 999, paddingVertical: 6, paddingLeft: 6, paddingRight: 14 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  hint: { position: "absolute", left: 12, bottom: 12, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.background, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.accent },
  active: { backgroundColor: theme.accent, borderRadius: 18, padding: 16, flexDirection: "row", alignItems: "center", gap: 8 },
  toggle: { borderRadius: 18, padding: 16, flexDirection: "row", alignItems: "center", minHeight: 64 },
  switch: { width: 52, height: 30, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.3)" },
  knob: { position: "absolute", top: 3, width: 24, height: 24, borderRadius: 12, backgroundColor: "#fff" },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, gap: 2 },
  between: { flexDirection: "row", justifyContent: "space-between" },
});

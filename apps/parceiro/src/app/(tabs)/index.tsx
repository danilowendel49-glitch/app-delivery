// Início do entregador (protótipo Main.dc.html): online/offline, ganhos do dia, meta e pedidos em andamento.
import { formatBRL, formatKm, formatOnlineTime, goalPercent } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MapArt } from "../../components/map-art";
import { Button, Card, ErrorText, Icon, Loading, Progress, T } from "../../components/ui";
import { firstName, isFarFromStores, usePartner } from "../../lib/partner";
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

type Peak = { bonus_cents: number; active: boolean; until: string | null; waiting: boolean; ahead: number | null; windows: { weekday: number; start_time: string; end_time: string }[] };
const WEEKDAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const hm = (t: string) => t.slice(0, 5);
/** Próximo horário de pico de hoje ou dos próximos dias, em texto curto. */
function nextPeak(p: Peak): string | null {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const time = now.toTimeString().slice(0, 8);
  for (let n = 0; n < 7; n++) {
    const day = (now.getDay() + n) % 7;
    const w = p.windows.find((x) => x.weekday === day && (n > 0 || x.start_time > time));
    if (w) return `${n === 0 ? "hoje" : n === 1 ? "amanhã" : WEEKDAY[day]}, das ${hm(w.start_time)} às ${hm(w.end_time)}`;
  }
  return null;
}

type Goal = { id: string; title: string; period: string; target: number; bonus_cents: number; until_time: string | null; done: number; paid: boolean };

export default function Home() {
  const { home, name, setOnline, busy, error, refresh } = usePartner();
  const [goal, setGoal] = useState<Goal | null>(null);
  const [peak, setPeak] = useState<Peak | null>(null);

  useFocusEffect(useCallback(() => {
    void refresh();
    void supabase.rpc("partner_peak").then(({ data }) => setPeak((data as Peak | null) ?? null));
    void supabase.rpc("partner_goals_progress").then(({ data }) => {
      const goals = ((data as { goals?: Goal[] } | null)?.goals ?? []);
      setGoal(goals.find((g) => g.period === "dia") ?? goals[0] ?? null);
    });
  }, [refresh]));

  if (home === undefined) return <Loading />;
  if (home === null) {
    return (
      <SafeAreaView style={s.empty}>
        <T v="h1" style={{ marginTop: 12 }}>Olá{name ? `, ${firstName(name)}` : ""}!</T>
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
  const far = home.status === "aprovado" && home.online && isFarFromStores(home);

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} bounces={false}>
        <MapArt height={MAP_H} pulse={on && !far}>
          <SafeAreaView edges={["top"]} style={s.mapTop}>
            <View style={s.who}>
              <View style={s.avatar}><T v="title">{firstName(name).slice(0, 1) || "?"}</T></View>
              <View>
                <T v="title" style={{ fontSize: 13 }}>{firstName(name) || "Parceiro"}</T>
                <T v="small">{home.rating ? `★ ${home.rating.toLocaleString("pt-BR")} · ` : ""}Nível {home.level}</T>
              </View>
            </View>
            <View style={[s.pill, on ? { backgroundColor: theme.greenBg } : null]}>
              <View style={[s.dot, { backgroundColor: on ? theme.greenText : theme.muted }]} />
              <T v="small" style={{ color: on ? theme.greenSoft : theme.muted, fontFamily: "PlusJakartaSans_700Bold" }}>{on ? "Online" : "Offline"}</T>
            </View>
          </SafeAreaView>
          {home.busy_neighborhood && home.status === "aprovado" ? (
            <View style={s.hint}><View style={s.dot} /><T v="small" style={{ color: theme.text, fontFamily: "PlusJakartaSans_700Bold" }}>Muitos pedidos no {home.busy_neighborhood} agora</T></View>
          ) : null}
        </MapArt>

        <View style={s.sheet}>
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
            <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={on ? "Ficar offline" : "Ficar online"} disabled={busy}
              onPress={() => setOnline(!on)} style={[s.toggle, { backgroundColor: on ? theme.green : "#3A3D45" }, busy && { opacity: 0.6 }]}>
              <View style={{ flex: 1 }}>
                <T v="h2" style={{ color: "#fff", fontSize: 17 }}>{on ? "Você está online" : "Você está offline"}</T>
                <T v="small" style={{ color: "#fff", opacity: 0.85 }}>{on ? (far ? "Longe das lojas: nenhum pedido vai chegar" : `Recebendo pedidos em ${home.city}`) : "Toque para começar a receber pedidos"}</T>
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

          {home.status === "aprovado" && peak && (peak.active || nextPeak(peak)) ? (
            <Card style={{ gap: 4 }}>
              <T v="title">{peak.active ? `Horário de pico até ${hm(peak.until ?? "")}` : `Próximo horário de pico: ${nextPeak(peak)}`}</T>
              {peak.bonus_cents > 0 ? <T v="small" style={{ color: theme.greenSoft }}>Bônus de {formatBRL(peak.bonus_cents)} por entrega aceita no horário de pico.</T> : null}
              {on && peak.waiting ? (
                <T v="small">Já tem bastante gente online. Você está na fila de espera, com {peak.ahead} {peak.ahead === 1 ? "entregador" : "entregadores"} na frente. Os pedidos chegam quando chegar a sua vez. Você não perde nada por esperar.</T>
              ) : !peak.active ? <T v="small">Você fica online quando quiser. No pico tem mais pedido.</T> : null}
            </Card>
          ) : null}

          {far ? (
            <View style={s.warn} accessibilityRole="alert">
              <Icon name="location-outline" color={theme.gold} />
              <View style={{ flex: 1, gap: 2 }}>
                <T v="title" style={{ color: theme.gold }}>Você está longe das lojas de {home.city}</T>
                <T v="small" style={{ color: theme.text }}>
                  A loja mais perto fica a {formatKm(home.nearest_store_km)}. Os pedidos só chegam para quem está a até {formatKm(home.radius_km)} de uma loja.
                  Vá para mais perto do centro e confira se a localização do celular está ligada.
                </T>
              </View>
            </View>
          ) : on && home.active_orders.length === 0 ? (
            <View style={s.searching}>
              <View style={s.radar}><View style={s.radarDot} /></View>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="title">Procurando pedidos perto de você</T>
                <T v="small">{home.waiting_orders > 0
                  ? `${home.waiting_orders} ${home.waiting_orders === 1 ? "pedido esperando" : "pedidos esperando"} entregador em ${home.city}. A oferta aparece aqui na tela.`
                  : "Quando uma loja aceitar um pedido, a oferta aparece aqui na tela."}</T>
              </View>
            </View>
          ) : null}

          {home.rain_bonus_cents > 0 ? (
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Icon name="rainy-outline" color={theme.blue} />
              <T v="title" style={{ flex: 1 }}>Chuva: cada entrega vale + {formatBRL(home.rain_bonus_cents)}</T>
            </Card>
          ) : null}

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
        </View>
      </ScrollView>
    </View>
  );
}

const MAP_H = 300;

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  empty: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 14 },
  mapTop: { position: "absolute", top: 0, left: 16, right: 16, paddingTop: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  who: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.background, borderRadius: 999, paddingVertical: 6, paddingLeft: 6, paddingRight: 14 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.background, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 },
  hint: { position: "absolute", left: 16, bottom: 40, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.background, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.accent },
  sheet: { marginTop: -28, backgroundColor: theme.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, paddingTop: 18, gap: 12 },
  active: { backgroundColor: theme.accent, borderRadius: 18, padding: 16, flexDirection: "row", alignItems: "center", gap: 8 },
  toggle: { borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, flexDirection: "row", alignItems: "center", minHeight: 64 },
  switch: { width: 52, height: 30, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.3)" },
  knob: { position: "absolute", top: 3, width: 24, height: 24, borderRadius: 12, backgroundColor: "#fff" },
  warn: { flexDirection: "row", gap: 12, backgroundColor: theme.goldBg, borderRadius: 18, padding: 16 },
  searching: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: theme.surface, borderRadius: 18, padding: 16 },
  radar: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.greenBg, alignItems: "center", justifyContent: "center" },
  radarDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: theme.greenText },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, gap: 2, padding: 12 },
  between: { flexDirection: "row", justifyContent: "space-between" },
});

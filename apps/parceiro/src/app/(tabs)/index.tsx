// Início do entregador: botão grande de ficar online, ganhos do dia, meta, movimento e pico, pedidos em andamento.
import { formatBRL, formatKm, formatOnlineTime, goalPercent } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, CountUp, ErrorText, FadeIn, Icon, Loading, Progress, Ripple, T } from "../../components/ui";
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

  const approved = home.status === "aprovado";
  const next = peak ? nextPeak(peak) : null;

  return (
    <View style={s.screen}>
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.top}>
            <View style={s.avatar}><T v="h2">{firstName(name).slice(0, 1) || "?"}</T></View>
            <View style={{ flex: 1 }}>
              <T v="h2" lines={1}>{greeting()}, {firstName(name) || "parceiro"}</T>
              <T v="small">Nível {home.level}{home.rating ? ` · ★ ${home.rating.toLocaleString("pt-BR")}` : ""} · {home.city}</T>
            </View>
            <View style={[s.pill, on && { backgroundColor: theme.greenBg }]}>
              <View style={[s.dot, { backgroundColor: on ? theme.greenText : theme.muted }]} />
              <T v="small" style={{ color: on ? theme.greenSoft : theme.muted, fontFamily: "PlusJakartaSans_700Bold" }}>{on ? "Online" : "Offline"}</T>
            </View>
          </View>

          {home.active_orders.map((o, i) => (
            <FadeIn key={o.id} delay={i * 60}>
              <Pressable accessibilityRole="button" style={s.active}
                onPress={() => router.push({ pathname: "/rota/[id]", params: { id: o.id } })}>
                <View style={s.activeIcon}><Icon name="bicycle" color="#fff" size={22} /></View>
                <View style={{ flex: 1 }}>
                  <T v="title" style={{ color: "#fff", fontSize: 16 }}>#{o.number} · {ORDER_STEP[o.status] ?? o.status}</T>
                  <T v="small" style={{ color: "#fff", opacity: 0.9 }}>{o.store_name} → {o.neighborhood ?? "cliente"}</T>
                </View>
                <T v="title" style={{ color: "#fff" }}>Rota</T>
                <Icon name="chevron-forward" color="#fff" />
              </Pressable>
            </FadeIn>
          ))}

          {!approved ? (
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
            <FadeIn>
              <View style={s.searching}>
                <Ripple color={theme.greenText}><View style={s.radarDot} /></Ripple>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="title">{peak?.waiting ? "Você está na fila de espera" : "Procurando pedidos perto de você"}</T>
                  <T v="small">{peak?.waiting
                    ? `${peak.ahead} ${peak.ahead === 1 ? "entregador" : "entregadores"} na sua frente. Os pedidos chegam quando chegar a sua vez, sem perder nada.`
                    : home.waiting_orders > 0
                      ? `${home.waiting_orders} ${home.waiting_orders === 1 ? "pedido esperando" : "pedidos esperando"} entregador. A oferta aparece aqui na tela.`
                      : "Quando uma loja aceitar um pedido, a oferta aparece aqui na tela."}</T>
                </View>
              </View>
            </FadeIn>
          ) : null}

          {approved ? (
            <FadeIn delay={60}>
              <Card style={s.earn} onPress={() => router.push("/carteira")}>
                <View style={s.between}>
                  <T v="muted">Ganhos de hoje</T>
                  <T v="accent">Carteira ›</T>
                </View>
                <CountUp value={home.earned_today_cents} format={formatBRL} />
                <View style={s.mini}>
                  <View style={s.miniItem}><Icon name="cube-outline" size={16} color={theme.muted} /><T v="title">{home.deliveries_today}</T><T v="small">{home.deliveries_today === 1 ? "entrega" : "entregas"}</T></View>
                  <View style={s.miniItem}><Icon name="time-outline" size={16} color={theme.muted} /><T v="title">{formatOnlineTime(home.online_minutes_today)}</T><T v="small">online</T></View>
                </View>
              </Card>
            </FadeIn>
          ) : null}

          {approved && goal ? (
            <FadeIn delay={120}>
              <Card onPress={() => router.push("/metas")} style={{ gap: 10 }}>
                <View style={s.between}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                    <Icon name="trophy-outline" size={18} color={theme.gold} />
                    <T v="title" lines={1} style={{ flex: 1 }}>{goal.title}: {goal.target} entregas</T>
                  </View>
                  <View style={s.bonus}><T v="small" style={{ color: theme.gold, fontFamily: "PlusJakartaSans_700Bold" }}>+ {formatBRL(goal.bonus_cents)}</T></View>
                </View>
                <Progress percent={goalPercent(goal.done, goal.target)} color={goal.paid ? theme.greenText : theme.accent} />
                <T v="small">{goal.paid ? "Meta batida! O bônus já está na carteira." :
                  `${goal.done} de ${goal.target} · faltam ${left} ${left === 1 ? "entrega" : "entregas"}${goal.until_time ? ` até as ${goal.until_time.replace(":00", "h")}` : ""}`}</T>
              </Card>
            </FadeIn>
          ) : null}

          {approved ? (
            <FadeIn delay={180}>
              <View style={s.row2}>
                <Card style={s.half}>
                  <View style={[s.badge, { backgroundColor: theme.dangerBg }]}><Icon name="flame-outline" size={18} color={theme.accentSoft} /></View>
                  <T v="small">Movimento agora</T>
                  <T v="title" lines={2}>{home.busy_neighborhood ? `Mais pedidos no ${home.busy_neighborhood}` : home.waiting_orders > 0 ? `${home.waiting_orders} esperando entregador` : "Calmo no momento"}</T>
                </Card>
                <Card style={s.half}>
                  <View style={[s.badge, { backgroundColor: theme.goldBg }]}><Icon name="flash-outline" size={18} color={theme.gold} /></View>
                  <T v="small">{peak?.active ? "Horário de pico agora" : "Próximo pico"}</T>
                  <T v="title" lines={2}>{peak?.active ? `Até ${hm(peak.until ?? "")}` : next ?? "Sem pico marcado"}</T>
                  {peak && peak.bonus_cents > 0 && (peak.active || next) ? <T v="small" style={{ color: theme.greenSoft }}>+ {formatBRL(peak.bonus_cents)} por entrega</T> : null}
                </Card>
              </View>
            </FadeIn>
          ) : null}

          {home.rain_bonus_cents > 0 ? (
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Icon name="rainy-outline" color={theme.blue} />
              <T v="title" style={{ flex: 1 }}>Chuva: cada entrega vale + {formatBRL(home.rain_bonus_cents)}</T>
            </Card>
          ) : null}
          <ErrorText>{error}</ErrorText>
        </ScrollView>

        {approved ? (
          <View style={s.dock}>
            <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={on ? "Pausar pedidos" : "Ficar online"} disabled={busy}
              onPress={() => setOnline(!on)}
              style={({ pressed }) => [s.go, on ? s.goOn : null, busy && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.98 }] }]}>
              <Icon name={on ? "pause" : "power"} size={22} color={on ? theme.text : "#fff"} />
              <View>
                <T v="h2" style={{ color: on ? theme.text : "#fff" }}>{on ? "Pausar pedidos" : "Ficar online"}</T>
                <T v="small" style={{ color: on ? theme.muted : "rgba(255,255,255,0.85)" }}>{on ? "Você para de receber ofertas novas" : "Começar a receber pedidos"}</T>
              </View>
            </Pressable>
          </View>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

/** Bom dia, boa tarde ou boa noite, pelo horário de Goiás. */
function greeting() {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false })) % 24;
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  empty: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 14 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24, gap: 12 },
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: theme.accent },
  active: { backgroundColor: theme.accent, borderRadius: 18, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  activeIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  warn: { flexDirection: "row", gap: 12, backgroundColor: theme.goldBg, borderRadius: 18, padding: 16 },
  searching: { flexDirection: "row", alignItems: "center", gap: 16, backgroundColor: theme.greenBg, borderRadius: 18, padding: 16 },
  radarDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: theme.greenText },
  earn: { gap: 8, padding: 18 },
  mini: { flexDirection: "row", gap: 18, marginTop: 4, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.line },
  miniItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  bonus: { backgroundColor: theme.goldBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  row2: { flexDirection: "row", gap: 12 },
  half: { flex: 1, gap: 4, minHeight: 128 },
  badge: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  dock: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, backgroundColor: theme.background, borderTopWidth: 1, borderTopColor: theme.line },
  go: { minHeight: 66, borderRadius: 20, backgroundColor: theme.green, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 18 },
  goOn: { backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.border },
});

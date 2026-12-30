// Início do entregador, inspirado nos apps de corrida e entrega grandes:
// anel da meta do dia com os ganhos no meio, botão redondo de ficar online (offline) ou barra com o relógio (online),
// nível com o que falta para subir, movimento e pico agora, a semana em barras e os pedidos em andamento.
import { formatBRL, formatKm } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { CaseBanner } from "../../components/case-banner";
import { ModeCard, usePartnerModes } from "../../components/mode-card";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerNotices } from "../../components/partner-notices";
import { goalLeft, goalText, type PersonalGoal } from "../../components/personal-goal";
import { CashBanner } from "../../components/partner-safety";
import { Breathe, OnlineClock, Ring, WeekBars, buzz } from "../../components/motion";
import { Button, Card, CountUp, ErrorText, FadeIn, Icon, Loading, Ripple, T } from "../../components/ui";
import { firstName, isFarFromStores, usePartner } from "../../lib/partner";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

const STATUS_TEXT: Record<string, string> = {
  em_analise: "Seu cadastro está em análise pela cidade",
  suspenso: "Seu cadastro está suspenso. Veja o motivo em Casos e defesa.",
  recusado: "Seu cadastro foi recusado",
};
const ORDER_STEP: Record<string, string> = {
  aceito: "Indo para a loja", em_preparo: "Indo para a loja", pronto: "Pedido pronto na loja", coletado: "Levando ao cliente",
};

type Peak = { bonus_cents: number; active: boolean; until: string | null; call?: { at: string; bonus_cents: number } | null; waiting: boolean; ahead: number | null; windows: { weekday: number; start_time: string; end_time: string }[] };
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
  const { home, rides, name, setOnline, busy, error, refresh } = usePartner();
  const { modes, reload: reloadModes } = usePartnerModes(home?.online);
  const low = useWindowDimensions().height < 480;
  const [goal, setGoal] = useState<Goal | null>(null);
  const [mine, setMine] = useState<PersonalGoal | null>(null);
  const [peak, setPeak] = useState<Peak | null>(null);
  const [week, setWeek] = useState<number[] | null>(null);
  // Cadastro feito pela central para o meu celular (só procura quando ainda não sou parceiro)
  const [invite, setInvite] = useState<{ city: string } | null>(null);
  useEffect(() => {
    if (home !== null) return;
    let active = true;
    void supabase.rpc("my_partner_invite").then(({ data }) => { if (active) setInvite((data as { city: string } | null) ?? null); });
    return () => { active = false; };
  }, [home]);

  useFocusEffect(useCallback(() => {
    void refresh();
    void supabase.rpc("partner_peak").then(({ data }) => setPeak((data as Peak | null) ?? null));
    void supabase.rpc("partner_goals_progress").then(({ data }) => {
      // O anel do Início conta entregas do dia: metas por valor e de pico ficam só na aba Metas
      const goals = ((data as { goals?: (Goal & { kind?: string })[] } | null)?.goals ?? []).filter((g) => (g.kind ?? "entregas") === "entregas");
      setMine((data as { personal?: PersonalGoal | null } | null)?.personal ?? null);
      setGoal(goals.find((g) => g.period === "dia") ?? goals[0] ?? null);
    });
    void supabase.rpc("partner_wallet", { period: "semana" }).then(({ data }) => setWeek((data as { week_days?: number[] } | null)?.week_days ?? null));
  }, [refresh]));

  if (home === undefined) return <Loading />;
  if (home === null) {
    return (
      <SafeAreaView style={s.empty}>
        <T v="h1" style={{ marginTop: 12 }}>Olá{name ? `, ${firstName(name)}` : ""}!</T>
        {invite ? (
          <Card style={{ gap: 10 }}>
            <T v="title">A central já fez seu cadastro</T>
            <T v="muted">A central de {invite.city} cadastrou você como entregador. Falta só conferir seus dados e a chave Pix e aceitar o contrato.</T>
            <Button label="Conferir e aceitar" onPress={() => router.push("/convite")} />
          </Card>
        ) : null}
        {invite ? null : <Card style={{ gap: 10 }}>
          <T v="title">Você ainda não é parceiro</T>
          <T v="muted">Faça seu cadastro de entregador aqui mesmo: seus dados, o veículo e as fotos dos documentos. A central da cidade confere e libera.</T>
          <Button label="Quero ser entregador" onPress={() => router.push("/cadastro")} />
          <Button kind="secondary" label="Quero ser mototaxista" onPress={() => router.push("/cadastro-moto")} />
        </Card>}
      </SafeAreaView>
    );
  }

  const on = home.online;
  const approved = home.status === "aprovado";
  // Modo passageiros (mototáxi): a tela fala de corridas, e meta de entregas e distância das lojas não se aplicam
  const moto = home.work_mode === "moto";
  const far = approved && on && !moto && isFarFromStores(home);
  const trips = moto ? (home.rides_today ?? 0) : home.deliveries_today + (home.parcels_today ?? 0);
  const tripWord = moto ? (trips === 1 ? "corrida" : "corridas") : (trips === 1 ? "entrega" : "entregas");
  const waiting = moto ? (home.waiting_rides ?? 0) : home.waiting_orders;
  const next = peak ? nextPeak(peak) : null;
  const target = moto ? 0 : goal?.target ?? 0;
  const done = Math.min(goal?.done ?? home.deliveries_today, target || Infinity);
  const left = goal ? Math.max(0, goal.target - goal.done) : 0;
  const lvl = LEVELS.findIndex((l) => l.name === home.level);
  const toggle = () => { buzz(on ? "leve" : "forte"); void setOnline(!on); };

  return (
    <View style={s.screen}>
      {approved ? <PartnerNotices /> : null}
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.content}>
          {approved ? <CashBanner /> : null}
          {/* Topo: quem é, nível e se está online */}
          <View style={s.top}>
            <View style={[s.avatar, { borderColor: LEVELS[Math.max(0, lvl)]!.color }]}><T v="h2">{firstName(name).slice(0, 1) || "?"}</T></View>
            <View style={{ flex: 1 }}>
              <T v="h2" lines={1}>{greeting()}, {firstName(name) || "parceiro"}</T>
              <T v="small">{home.city}{home.rating ? <>{" · "}<Icon name="star" size={12} color={theme.medalGold} />{` ${home.rating.toLocaleString("pt-BR")}`}</> : null}</T>
            </View>
            <View style={[s.pill, on && { backgroundColor: theme.greenBg }]}>
              <View style={[s.dot, { backgroundColor: on ? theme.greenText : theme.muted }]} />
              <T v="small" style={{ color: on ? theme.greenSoft : theme.muted, fontFamily: fonts.bold }}>{on ? "Online" : "Offline"}</T>
            </View>
          </View>

          {/* Várias entregas de uma vez: todas as paradas numa tela só */}
          {home.active_orders.length > 1 ? (
            <Button label={`Ver as ${home.active_orders.length} entregas juntas`} onPress={() => router.push("/entregas")} />
          ) : null}

          {/* Pedidos em andamento sempre no alto */}
          {home.active_orders.map((o, i) => (
            <FadeIn key={o.id} delay={i * 60}>
              <Pressable accessibilityRole="button" style={s.active}
                onPress={() => router.push({ pathname: "/rota/[id]", params: { id: o.id } })}>
                <Breathe scale={1.06}><View style={s.activeIcon}><Icon name="bicycle" color={theme.onColor} size={22} /></View></Breathe>
                <View style={{ flex: 1 }}>
                  <T v="title" style={{ color: theme.onColor, fontSize: font.base }}>#{o.number} · {ORDER_STEP[o.status] ?? o.status}</T>
                  <T v="small" style={{ color: theme.onColor, opacity: 0.9 }}>{o.store_name} → {o.neighborhood ?? "cliente"}</T>
                </View>
                <T v="title" style={{ color: theme.onColor }}>Abrir rota</T>
                <Icon name="chevron-forward" color={theme.onColor} />
              </Pressable>
            </FadeIn>
          ))}

          {/* Encomendas em andamento */}
          {rides.map((r, i) => (
            <FadeIn key={r.id} delay={i * 60}>
              <Pressable accessibilityRole="button" style={s.active}
                onPress={() => router.push({ pathname: r.kind === "moto" ? "/corrida/[id]" : "/encomenda/[id]", params: { id: r.id } })}>
                <Breathe scale={1.06}><View style={s.activeIcon}><Icon name={r.kind === "moto" ? "person" : "cube"} color={theme.onColor} size={22} /></View></Breathe>
                <View style={{ flex: 1 }}>
                  <T v="title" style={{ color: theme.onColor, fontSize: font.base }}>{r.kind === "moto"
                    ? `Corrida #${r.number} · ${r.status === "a_caminho" ? "Indo buscar" : "Em viagem"}`
                    : `Encomenda #${r.number} · ${r.status === "a_caminho" ? "Indo coletar" : r.status === "devolvendo" ? "Voltando com o item" : "Levando"}`}</T>
                  <T v="small" style={{ color: theme.onColor, opacity: 0.9 }}>{r.pickup ?? "coleta"} → {r.dropoff ?? "entrega"}</T>
                </View>
                <T v="title" style={{ color: theme.onColor }}>Abrir</T>
                <Icon name="chevron-forward" color={theme.onColor} />
              </Pressable>
            </FadeIn>
          ))}

          <CaseBanner />

          {approved || modes?.moto_only ? <ModeCard modes={modes} online={on} onChanged={() => { reloadModes(); void refresh(); }} /> : null}

          {!approved && !(modes?.moto_only && modes.moto_status !== "aprovado") ? (
            <Card style={{ gap: 8 }}>
              <T v="title">{STATUS_TEXT[home.status] ?? home.status}</T>
              {home.status === "recusado" ? (
                <>
                  {home.review_note ? <T v="muted">Motivo: {home.review_note}</T> : null}
                  <Button label="Corrigir e reenviar" onPress={() => router.push(modes?.moto_only ? "/cadastro-moto" : "/cadastro")} />
                </>
              ) : home.status === "em_analise" ? (
                <T v="muted">A central confere seus documentos, normalmente no mesmo dia. Assim que aprovar, você já pode ficar online.</T>
              ) : null}
            </Card>
          ) : null}

          {/* O centro da tela: o dia em um anel */}
          {approved ? (
            <FadeIn>
              <View style={[s.hero, on && s.heroOn]}>
                {on && home.active_orders.length === 0 && rides.length === 0 && !far ? (
                  <View style={s.radarBox}>
                    <Ripple color={theme.greenText} size={200}>
                      <Ring size={190} stroke={10} progress={target ? done / target : 0} color={theme.greenText} track={theme.track}>
                        <T v="small" style={{ color: theme.greenSoft, fontFamily: fonts.bold }}>{moto ? "BUSCANDO CORRIDAS" : "PROCURANDO PEDIDOS"}</T>
                        <CountUp value={home.earned_today_cents} format={formatBRL} style={{ fontSize: font.x3, lineHeight: 38 }} />
                        <T v="small">{target ? `${done} de ${target} da meta` : `${trips} ${tripWord} hoje`}</T>
                      </Ring>
                    </Ripple>
                  </View>
                ) : (
                  <View style={s.radarBox}>
                    <Ring size={190} stroke={12} progress={target ? done / target : 0} color={goal?.paid ? theme.greenText : theme.accent}>
                      <T v="small" style={{ fontFamily: fonts.bold }}>GANHOS DE HOJE</T>
                      <CountUp value={home.earned_today_cents} format={formatBRL} style={{ fontSize: font.x3, lineHeight: 38 }} />
                      <T v="small">{target ? `${done} de ${target} entregas` : `${trips} ${tripWord}`}</T>
                    </Ring>
                  </View>
                )}
                {goal && !moto ? (
                  <Pressable onPress={() => router.push("/metas")} style={s.goalLine} accessibilityRole="button">
                    <Icon name="trophy" size={16} color={theme.gold} />
                    <T v="small" style={{ flex: 1, color: theme.text }}>
                      {goal.paid ? `Meta batida! + ${formatBRL(goal.bonus_cents)} na carteira` :
                        left <= 0 ? `Meta alcançada: + ${formatBRL(goal.bonus_cents)}` :
                        `Faltam ${left} ${left === 1 ? "entrega" : "entregas"} para ganhar + ${formatBRL(goal.bonus_cents)}${goal.until_time ? ` até ${goal.until_time.replace(":00", "h")}` : ""}`}
                    </T>
                    <Icon name="chevron-forward" size={16} color={theme.muted} />
                  </Pressable>
                ) : null}
                {mine ? (
                  <Pressable onPress={() => router.push("/metas")} style={[s.goalLine, s.mineLine]} accessibilityRole="button" accessibilityLabel="Minha meta">
                    <Icon name="flag" size={16} color={mine.done >= mine.target ? theme.greenText : theme.accentSoft} />
                    <T v="small" style={{ flex: 1, color: theme.text }}>Minha meta: {goalText(mine, moto ? "corridas" : "entregas")} · {goalLeft(mine, moto ? "corridas" : "entregas")}</T>
                    <Icon name="chevron-forward" size={16} color={theme.muted} />
                  </Pressable>
                ) : null}
                <View style={s.stats}>
                  <Stat icon={moto ? "person-outline" : "cube-outline"} value={String(trips)} label={tripWord} />
                  <View style={s.sep} />
                  <View style={s.stat}>
                    <Icon name="time-outline" size={16} color={theme.muted} />
                    <OnlineClock minutes={home.online_minutes_today} running={on} style={{ fontSize: font.base }} />
                    <T v="small">online</T>
                  </View>
                  <View style={s.sep} />
                  <Stat icon="checkmark-done-outline" value={home.accept_rate != null ? `${Math.round(Number(home.accept_rate))}%` : "—"} label="aceite" />
                </View>
              </View>
            </FadeIn>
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
          ) : null}
          {!on && approved && peak?.call ? (
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Icon name="megaphone-outline" color={theme.gold} />
              <T v="small" style={{ flex: 1, color: theme.text }}>
                A central está chamando: muito pedido agora.{peak.call.bonus_cents > 0 ? ` Cada entrega paga + ${formatBRL(peak.call.bonus_cents)}.` : ""} Se puder, fique online. Sem obrigação.
              </T>
            </Card>
          ) : null}
          {on && peak?.waiting ? (
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Icon name="people-outline" color={theme.gold} />
              <T v="small" style={{ flex: 1, color: theme.text }}>Fila de espera do pico: {peak.ahead} {peak.ahead === 1 ? "entregador" : "entregadores"} na sua frente. Os pedidos chegam quando for a sua vez, sem perder nada.</T>
            </Card>
          ) : null}

          {/* Agora na cidade */}
          {approved ? (
            <FadeIn delay={80}>
              <View style={s.row2}>
                <Card style={s.half}>
                  <View style={[s.badge, { backgroundColor: theme.dangerBg }]}><Icon name="flame" size={18} color={theme.accentSoft} /></View>
                  <T v="small">Movimento agora</T>
                  <T v="title" lines={2}>{moto ? (waiting > 0 ? `${waiting} ${waiting === 1 ? "passageiro esperando" : "passageiros esperando"}` : "Calmo no momento")
                    : home.busy_neighborhood ? `Mais pedidos no ${home.busy_neighborhood}` : waiting > 0 ? `${waiting} esperando entregador` : "Calmo no momento"}</T>
                  <Heat level={waiting > 2 ? 3 : waiting > 0 || (!moto && home.busy_neighborhood) ? 2 : 1} />
                </Card>
                <Card style={s.half}>
                  <View style={[s.badge, { backgroundColor: theme.goldBg }]}><Icon name="flash" size={18} color={theme.gold} /></View>
                  <T v="small">{peak?.active ? "Horário de pico agora" : "Próximo pico"}</T>
                  <T v="title" lines={2}>{peak?.active ? `Até ${hm(peak.until ?? "")}` : next ?? "Sem pico marcado"}</T>
                  {!moto && peak && peak.bonus_cents > 0 && (peak.active || next) ? <T v="small" style={{ color: theme.greenSoft }}>+ {formatBRL(peak.bonus_cents)} por entrega</T> : null}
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

          {/* Nível: o que já tem e o que falta para subir */}
          {approved ? (
            <FadeIn delay={140}>
              <Card style={{ gap: 12 }} onPress={() => router.push("/metas")}>
                <View style={s.between}>
                  <T v="title">Seu nível</T>
                  <T v="accent">Ver metas ›</T>
                </View>
                <View style={s.levels}>
                  {LEVELS.map((l, i) => (
                    <View key={l.name} style={[s.level, i <= lvl && { borderColor: l.color, backgroundColor: `${l.color}1A` }]}>
                      <Icon name={i <= lvl ? "medal" : "medal-outline"} size={22} color={i <= lvl ? l.color : theme.muted} />
                      <T v="small" style={{ color: i <= lvl ? theme.text : theme.muted, fontFamily: fonts.bold }}>{l.name}</T>
                    </View>
                  ))}
                </View>
                <T v="small">{lvl >= 2 ? "Você está no topo: nível Ouro. Mantenha a nota acima de 4,8 e o aceite em 95%." :
                  lvl === 1 ? `Para chegar ao Ouro: nota 4,8 ou mais e aceite de 95%.${home.accept_rate != null ? ` Seu aceite hoje: ${Math.round(Number(home.accept_rate))}%.` : ""}` :
                    "Para subir para Prata: aceite 80% ou mais das ofertas."}</T>
              </Card>
            </FadeIn>
          ) : null}

          {/* A semana em barras */}
          {approved && week ? (
            <FadeIn delay={200}>
              <Card style={{ gap: 10 }} onPress={() => router.push("/carteira")}>
                <View style={s.between}>
                  <T v="title">Sua semana</T>
                  <T v="title" style={{ color: theme.greenSoft }}>{formatBRL(week.reduce((a, b) => a + b, 0))}</T>
                </View>
                <WeekBars days={week} />
              </Card>
            </FadeIn>
          ) : null}
        </ScrollView>

        {/* Perto do botão: no fim da rolagem o entregador não via por que não ficou online */}
        {error ? <View accessibilityLiveRegion="polite" style={s.errorBar}><ErrorText>{error}</ErrorText></View> : null}

        {/* Botão de ficar online: redondo e grande quando offline, barra com relógio quando online.
            Com o celular deitado no navegador (tela baixa), a barra fica fina para sobrar espaço para a tela. */}
        {approved ? (
          on ? (
            <View style={[s.onBar, low && s.barLow]}>
              <View style={[s.dot, { backgroundColor: theme.greenText, width: 12, height: 12, borderRadius: radius.pill }]} />
              <View style={{ flex: 1 }}>
                <T v="title">Você está online</T>
                {low ? null : <T v="small">{far ? "Longe das lojas: chegue mais perto" : `Recebendo ${moto ? "corridas" : "pedidos"} em ${home.city}`}</T>}
              </View>
              <Pressable onPress={toggle} disabled={busy} accessibilityRole="button" accessibilityLabel={moto ? "Pausar corridas" : "Pausar pedidos"} style={({ pressed }) => [s.pause, pressed && { opacity: 0.8 }]}>
                <Icon name="pause" size={18} color={theme.text} />
                <T v="title" style={{ fontSize: font.md }}>Pausar</T>
              </Pressable>
            </View>
          ) : (
            <View style={[s.onBar, s.offBar, low && s.barLow]}>
              <View style={[s.dot, { backgroundColor: theme.muted, width: 12, height: 12, borderRadius: radius.pill }]} />
              <View style={{ flex: 1 }}>
                <T v="title">Você está offline</T>
                {low ? null : <T v="small">Fique online para receber {moto ? "corridas" : "pedidos"}</T>}
              </View>
              <Breathe scale={1.04}>
                <Pressable onPress={toggle} disabled={busy} accessibilityRole="button" accessibilityLabel="Ficar online"
                  style={({ pressed }) => [s.go, low && { minHeight: 40 }, pressed && { transform: [{ scale: 0.95 }] }, busy && { opacity: 0.6 }]}>
                  <Icon name="power" size={20} color={theme.onColor} />
                  <T v="title" style={{ color: theme.onColor, fontSize: font.base }}>Ficar online</T>
                </Pressable>
              </Breathe>
            </View>
          )
        ) : null}
      </SafeAreaView>
    </View>
  );
}

const LEVELS = [
  { name: "Bronze", color: theme.medalBronze },
  { name: "Prata", color: theme.medalSilver },
  { name: "Ouro", color: theme.medalGold },
];

function Stat({ icon, value, label }: { icon: React.ComponentProps<typeof Icon>["name"]; value: string; label: string }) {
  return (
    <View style={s.stat}>
      <Icon name={icon} size={16} color={theme.muted} />
      <T v="h2" style={{ fontSize: font.base }}>{value}</T>
      <T v="small">{label}</T>
    </View>
  );
}

/** Três barrinhas de movimento (calmo, médio, cheio). */
function Heat({ level }: { level: 1 | 2 | 3 }) {
  return (
    <View style={{ flexDirection: "row", gap: 4, marginTop: 4 }}>
      {[1, 2, 3].map((i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: radius.xs, backgroundColor: i <= level ? theme.accent : theme.surface2 }} />)}
    </View>
  );
}

/** Bom dia, boa tarde ou boa noite, pelo horário de Goiás. */
function greeting() {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false })) % 24;
  return h < 5 ? "Boa noite" : h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  empty: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 14 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 96, gap: 12 },
  top: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  avatar: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center", borderWidth: 2 },
  pill: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8 },
  dot: { width: 9, height: 9, borderRadius: radius.xs, backgroundColor: theme.accent },
  active: { backgroundColor: theme.accent, borderRadius: radius.lg, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  activeIcon: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: theme.onColorGlass, alignItems: "center", justifyContent: "center" },
  hero: { backgroundColor: theme.surface, borderRadius: radius.xl, paddingTop: 22, paddingBottom: 14, paddingHorizontal: 16, gap: 14, alignItems: "stretch", overflow: "hidden" },
  heroOn: { backgroundColor: theme.heroOn },
  radarBox: { alignItems: "center", justifyContent: "center", height: 210 },
  goalLine: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.goldBg, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 44 },
  mineLine: { backgroundColor: theme.surface2 },
  stats: { flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingTop: 4 },
  stat: { alignItems: "center", gap: 2, flex: 1 },
  sep: { width: 1, height: 34, backgroundColor: theme.line },
  warn: { flexDirection: "row", gap: 12, backgroundColor: theme.goldBg, borderRadius: radius.lg, padding: 16 },
  row2: { flexDirection: "row", gap: 12 },
  half: { flex: 1, gap: 4, minHeight: 136 },
  badge: { width: 34, height: 34, borderRadius: radius.md, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  levels: { flexDirection: "row", gap: 8 },
  level: { flex: 1, alignItems: "center", gap: 4, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1.5, borderColor: theme.line },
  go: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 52, paddingHorizontal: 20, borderRadius: radius.xl, backgroundColor: theme.green },
  onBar: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 12, marginBottom: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: radius.xl,
    backgroundColor: theme.greenBg, borderWidth: 1, borderColor: theme.greenLine },
  errorBar: { marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.lg, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.danger },
  barLow: { paddingVertical: 4, marginBottom: 4 },
  offBar: { backgroundColor: theme.surface, borderColor: theme.line, paddingVertical: 10, paddingRight: 10 },
  pause: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.surface2, borderRadius: radius.pill, paddingHorizontal: 16, minHeight: 44 },
});

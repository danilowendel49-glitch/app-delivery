// Pedidos da loja no celular (referência: gestores de pedido do iFood e do Rappi): pedido novo em tela cheia com contagem,
// resumo do dia no alto, etapas de cada pedido e o tempo de preparo correndo em cada cartão.
import { STORE_COLUMNS, type StoreColumnKey, storeAcceptStep, lockedAcceptAction, clockBR, formatBRL, sortLane, plural, prepStartedAt, prepState, scheduleText, storeAlertLevel, storeAlertText, storeArrivedAt, storeColumnOf, storePaymentText, storePrimaryAction, storeCourierLine, listenLive, liveTopic, type LiveStatus, isStoreOpenNow, nextOpeningText, closedUntilText } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BusyKitchen } from "../../components/busy-kitchen";
import { FirstStepsCard } from "../../components/first-steps";
import { Breathe } from "../../components/motion";
import { NewOrderAlert } from "../../components/new-order-alert";
import { Button, Card, Chip, CountUp, ErrorText, FadeIn, Icon, Loading, Progress, T } from "../../components/ui";
import { useNewOrderAlarm } from "../../lib/alarm";
import { friendly } from "../../lib/errors";
import { printStoreOrder } from "../../lib/receipt";
import { STORE_ORDER_SELECT, useAcceptMinutes, itemsSummary, startOfTodaySP, useStore, waitsCourier, withCouriers, type StoreOrder } from "../../lib/store";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default function StoreOrders() {
  const { store } = useStore();
  const storeId = store?.id ?? null;
  const [orders, setOrders] = useState<StoreOrder[] | null>(null);
  const [scheduled, setScheduled] = useState<StoreOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<Tab>("agora");
  const [later, setLater] = useState<string[]>([]);
  // Minutos da cidade para aceitar e, passado o tempo, para perguntar ao cliente se ainda quer
  const minutes = useAcceptMinutes(storeId);

  // Situação pela conta do servidor: horário do app na cidade e "fechada pela central"
  const [openInfo, setOpenInfo] = useState<{ state: string; city_closed_until: string | null; city_closed_reason: string | null } | null>(null);
  useFocusEffect(useCallback(() => {
    if (!storeId) return;
    let active = true;
    const get = () => supabase.rpc("store_hours_info", { store: storeId }).then(({ data }) => { if (active && data) setOpenInfo(data as unknown as typeof openInfo); });
    void get();
    const t = setInterval(get, 60_000);
    return () => { active = false; clearInterval(t); };
  }, [storeId]));

  const load = useCallback(async () => {
    if (!storeId) return;
    const since = new Date(Date.now() - 36 * 3600_000).toISOString();
    const { data } = await supabase.from("orders").select(STORE_ORDER_SELECT).eq("store_id", storeId)
      .not("status", "in", "(criado,aguardando_pagamento)")
      // Agendado entra pela hora marcada: pode ter sido comprado dias antes
      .or(`created_at.gte.${since},scheduled_for.gte.${since}`).order("created_at", { ascending: false }).limit(200);
    if (!data) return;
    const today = startOfTodaySP();
    const open = (o: StoreOrder) => { const c = storeColumnOf(o.status); return c !== null && c !== "feito"; };
    const all = await withCouriers(storeId, data as unknown as StoreOrder[]);
    setOrders(all.filter((o) => o.status !== "agendado" && (storeArrivedAt(o) >= today || open(o))));
    setScheduled(all.filter((o) => o.status === "agendado" && o.scheduled_for).sort((a, b) => (a.scheduled_for! < b.scheduled_for! ? -1 : 1)));
    setNow(Date.now());
  }, [storeId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // Ao vivo (aviso do banco, junta o que vem em 1 s), com conferência a cada 60 s; se o aviso cair
  // (internet fraca), a cada 15 s
  useEffect(() => {
    if (!storeId) return;
    let live: LiveStatus = "desligado";
    let last = Date.now();
    let soon: ReturnType<typeof setTimeout> | null = null;
    const loadSoon = () => {
      if (soon) return;
      soon = setTimeout(() => { soon = null; last = Date.now(); void load(); }, 1000);
    };
    const stop = listenLive(supabase, liveTopic.store(storeId), loadSoon, (st) => {
      if (st === "ligado" && live === "desligado" && Date.now() - last > 5000) loadSoon();
      live = st;
    });
    const timer = setInterval(() => {
      if (Date.now() - last < (live === "ligado" ? 59_000 : 14_000)) return;
      last = Date.now();
      void load();
    }, 5_000);
    return () => {
      clearInterval(timer);
      if (soon) clearTimeout(soon);
      stop();
    };
  }, [storeId, load]);

  const waiting = (orders ?? []).filter((o) => o.status === "enviado_loja");
  const ringing = waiting.length > 0;
  const alertOrder = store?.canOrders ? waiting.find((o) => !later.includes(o.id)) ?? null : null;

  // Relógio: a cada segundo com pedido novo na tela (contagem), a cada 30 s no resto (tempo de preparo)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), alertOrder ? 1000 : 30_000);
    return () => clearInterval(t);
  }, [alertOrder]);
  // Alerta: som e vibração a cada 15 segundos enquanto houver pedido novo esperando
  const alarm = useNewOrderAlarm(ringing);

  if (!store || orders === null) return <Loading />;

  const stepOf = (o: StoreOrder) => o.status === "enviado_loja" && !o.scheduled_for
    ? storeAcceptStep(o, storeArrivedAt(o), minutes, o.order_reconfirms, now) : null;
  // Pronto sem entregador do app ainda: não há a quem entregar, o botão só aparece quando alguém aceitar
  const actionOf = (o: StoreOrder) => (waitsCourier(o) ? null : lockedAcceptAction(storePrimaryAction(o), stepOf(o)));
  const act = async (o: StoreOrder) => {
    const action = actionOf(o);
    if (!action) return;
    if (action.kind === "complete") { router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } }); return; }
    setBusyId(o.id);
    setError(null);
    if (action.kind === "ask") {
      const { data, error: e } = await supabase.rpc("store_ask_customer", { order_id: o.id });
      setBusyId(null);
      if (e) setError(friendly(e));
      else setNotice(`Pergunta enviada ao cliente do #${o.number}. Ele tem até ${data ? clockBR(String(data)) : "alguns minutos"} para responder.`);
      await load();
      return;
    }
    const { error: e } = action.kind === "accept"
      ? await supabase.rpc("store_accept_order", { order_id: o.id })
      : await supabase.rpc("store_advance_order", { order_id: o.id });
    setBusyId(null);
    if (e) setError(friendly(e));
    // Imprime sozinho na impressora Bluetooth deste celular, se a loja ligou essa opção
    else if (action.kind === "accept") void printStoreOrder(o.id, store.name, { onlyAuto: true }).catch((pe: unknown) => setError(pe instanceof Error ? pe.message : String(pe)));
    await load();
  };

  const byCentral = Boolean(openInfo?.city_closed_until);
  const closed = byCentral || !store.is_open || (store.paused_until != null && new Date(store.paused_until).getTime() > now);
  // Botão ligado, mas fora do horário cadastrado: o cliente vê a loja fechada; aqui também precisa dizer isso
  const outside = closed ? null : openInfo?.state === "cidade_fechada" ? "app fechado na cidade"
    : store.store_hours ? (isStoreOpenNow(store.store_hours, true, new Date(now)) ? null : nextOpeningText(store.store_hours, new Date(now)) ?? "fechada hoje") : null;
  const live = orders.filter((o) => { const c = storeColumnOf(o.status); return c !== null && c !== "feito"; });
  const done = orders.filter((o) => storeColumnOf(o.status) === "feito");
  // Mesma conta da tela Hoje: só o que foi entregue, pelos produtos (sem a taxa de entrega)
  const soldToday = done.reduce((a, o) => a + o.subtotal_cents, 0);
  const countToday = done.length;
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "agora", label: "Agora", count: live.length },
    { key: "agendados", label: "Agendados", count: scheduled.length },
    { key: "entregues", label: "Entregues", count: done.length },
  ];

  const card = (o: StoreOrder, i: number) => {
    const step = stepOf(o);
    const action = actionOf(o);
    const courier = storeCourierLine(o, now);
    // Quem leva é o entregador do app: a loja só confirma a entrega se precisar ajudar (botão discreto)
    const helpOnly = o.status === "coletado" && o.type === "entrega" && !o.own_delivery;
    const pay = storePaymentText(o);
    const waitedSec = Math.max(0, Math.floor((now - new Date(storeArrivedAt(o)).getTime()) / 1000));
    const isNew = o.status === "enviado_loja";
    const col = storeColumnOf(o.status);
    const prep = prepState(o.status, prepStartedAt(o), store.prep_minutes ?? 20, now);
    const stepIdx = STEP_KEYS.indexOf(col as (typeof STEP_KEYS)[number]);
    return (
      <FadeIn key={o.id} delay={Math.min(i, 6) * 40}>
        <Card style={[s.order, isNew && s.newCard]} onPress={() => router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } })}>
          <View style={[s.stripe, { backgroundColor: STRIPE[col ?? "feito"] }]} />
          <View style={s.row}>
            <T v="h2">#{o.number}</T>
            <Chip label={col ? STORE_COLUMNS.find((c) => c.key === col)!.label.replace(/s$/, "") : o.status} tone={TONE[col ?? "feito"]} />
            <View style={{ flex: 1 }} />
            <T v="title">{formatBRL(o.total_cents)}</T>
          </View>
          <T v="small">{o.scheduled_for ? `Agendado ${scheduleText(o.scheduled_for, now)}` : hm.format(new Date(o.created_at))} · {o.type === "entrega" ? "Entrega" : "Retirada no balcão"}</T>
          {isNew ? <Chip label={storeAlertText(waitedSec)} tone={storeAlertLevel(waitedSec) >= 2 ? "danger" : "gold"} icon="alarm-outline" /> : null}
          {step ? <Chip label={step.text} tone={step.level === "ok" ? "neutral" : step.level === "risk" ? "gold" : "danger"} icon="hourglass-outline" /> : null}
          {stepIdx >= 0 && col !== "feito" ? (
            <View style={s.steps}>
              {STEP_KEYS.slice(0, 4).map((k, n) => (
                <View key={k} style={[s.stepBar, { backgroundColor: n <= stepIdx ? STRIPE[col!] : theme.surface2 }]} />
              ))}
            </View>
          ) : null}
          {prep ? (
            <View style={{ gap: 6 }}>
              <View style={s.row}>
                <Icon name="flame-outline" size={15} color={prep.late ? theme.danger : theme.gold} />
                <T v="small" style={{ flex: 1, color: prep.late ? theme.danger : theme.text, fontFamily: fonts.bold }}>Preparo: {prep.text}</T>
              </View>
              <Progress percent={prep.ratio * 100} color={prep.late ? theme.danger : prep.ratio > 0.8 ? theme.gold : theme.greenText} />
            </View>
          ) : null}
          {courier ? <Chip label={courier.text} tone={courier.tone === "ok" ? "green" : courier.tone === "wait" ? "gold" : "neutral"} icon="bicycle-outline" /> : null}
          <T v="body" lines={2}>{itemsSummary(o)}</T>
          <View style={s.payRow}>
            <Icon name={pay.paid ? "checkmark-circle" : "cash-outline"} size={16} color={pay.paid ? theme.greenSoft : theme.gold} />
            <T v="small" style={{ flex: 1, color: pay.paid ? theme.greenSoft : theme.gold }}>{pay.long.replace(/^[✓$]\s*/, "")}</T>
          </View>
          {action ? <Button label={action.label} kind={isNew && action.kind === "accept" ? "green" : helpOnly ? "secondary" : "primary"} busy={busyId === o.id} onPress={() => act(o)} /> : null}
        </Card>
      </FadeIn>
    );
  };

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={s.content} stickyHeaderIndices={[2]}>
        <View style={{ gap: 12 }}>
        <View style={s.head}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h1">Pedidos</T>
            <T v="muted" lines={1}>{store.name}</T>
          </View>
          <Pressable onPress={() => router.push("/loja/conta")} accessibilityRole="button" accessibilityLabel={closed ? "Loja fechada: abrir" : "Loja aberta"}
            style={[s.state, { backgroundColor: closed ? theme.dangerBg : outside ? theme.goldBg : theme.greenBg }]}>
            <View style={[s.dot, { backgroundColor: closed ? theme.danger : outside ? theme.gold : theme.greenText }]} />
            <T v="small" style={{ color: closed ? theme.danger : outside ? theme.gold : theme.greenSoft, fontFamily: fonts.bold }}>{byCentral ? "Fechada pela central" : closed ? "Fechada" : outside ? (outside === "app fechado na cidade" ? "App fechado" : "Fora do horário") : "Aberta"}</T>
          </Pressable>
        </View>
        {/* O som é o que avisa do pedido novo: fica no alto, onde o botão Lançar pedido não cobre */}
        {!alarm.enabled ? (
          <Pressable onPress={alarm.enable} accessibilityRole="button" style={[s.sound, ringing && { backgroundColor: theme.accent }]}>
            <Icon name="volume-mute-outline" size={18} color={ringing ? theme.onColor : theme.gold} />
            <T v="small" style={{ flex: 1, color: ringing ? theme.onColor : theme.text }}>{ringing ? "Pedido novo e o som está desligado" : "Som do alerta desligado neste navegador"}</T>
            <T v="title" style={{ fontSize: font.sm, color: ringing ? theme.onColor : theme.accentSoft }}>Ativar som</T>
          </Pressable>
        ) : null}
        {byCentral ? (
          <Card style={{ borderColor: theme.danger }}>
            <T v="title">A central fechou a loja {closedUntilText(openInfo?.city_closed_until)}</T>
            <T v="small">{openInfo?.city_closed_reason ? `Motivo: ${openInfo.city_closed_reason}. ` : ""}O cliente não vê a loja aberta. Para reabrir antes, fale com a central.</T>
          </Card>
        ) : outside === "app fechado na cidade" ? (
          <Card><T v="small">O app está fechado agora na cidade (horário de funcionamento da cidade). Os pedidos voltam quando o app abrir.</T></Card>
        ) : null}
        </View>

        {/* Num bloco só, para as abas serem sempre o 3º item: são elas que ficam presas no topo ao rolar.
            (Antes quem ficava preso era o resumo do dia, e no Android ele perdia o espaço entre as linhas.) */}
        <View style={{ gap: 14 }}>
        {/* Resumo do dia e o funil de agora */}
        <View style={s.hero}>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <T v="small" style={{ fontFamily: fonts.bold, letterSpacing: 0.5 }}>VENDIDO HOJE</T>
              <CountUp value={soldToday} format={formatBRL} style={{ fontSize: font.x3 }} />
              <T v="small">{plural(countToday, "entregue", "entregues")} · {live.length} em andamento</T>
            </View>
            <Pressable onPress={() => router.push("/loja/hoje")} accessibilityRole="button" style={s.more}>
              <T v="small" style={{ color: theme.accentSoft, fontFamily: fonts.bold }}>Ver o dia</T>
              <Icon name="chevron-forward" size={14} color={theme.accentSoft} />
            </Pressable>
          </View>
          <View style={s.funnel}>
            {STEP_KEYS.slice(0, 4).map((k) => {
              const n = live.filter((o) => storeColumnOf(o.status) === k).length;
              const tile = (
                <View style={[s.tile, n > 0 && { borderColor: STRIPE[k] }]}>
                  <T v="h2" style={{ color: n > 0 ? STRIPE[k] : theme.muted }}>{n}</T>
                  <T v="small" lines={1}>{FUNNEL[k]}</T>
                </View>
              );
              return <View key={k} style={{ flex: 1 }}>{k === "novos" && n > 0 ? <Breathe scale={1.05}>{tile}</Breathe> : tile}</View>;
            })}
          </View>
        </View>

        <BusyKitchen />
        {/* Com pedido na tela, os pedidos vêm primeiro: o "Deixe a loja pronta" desce para o fim da lista */}
        {store.screens.includes("cardapio") && live.length === 0 ? <FirstStepsCard storeId={store.id} compact /> : null}
        </View>

        <View style={s.tabsWrap}>
          <View style={s.tabs} accessibilityRole="tablist">
            {tabs.map((t) => {
              const on = t.key === tab;
              return (
                <Pressable key={t.key} onPress={() => setTab(t.key)} style={[s.tab, on && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <T v="title" style={{ fontSize: font.md, color: on ? theme.onColor : theme.muted }}>{t.label}</T>
                  {t.count > 0 ? <View style={[s.count, on && { backgroundColor: theme.onColorGlassStrong }, t.key === "agora" && waiting.length > 0 && !on && { backgroundColor: theme.accent }]}>
                    <T v="small" style={{ color: on || (t.key === "agora" && waiting.length > 0) ? theme.onColor : theme.text, fontFamily: fonts.bold, fontSize: font.xs }}>{t.count}</T>
                  </View> : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        <ErrorText>{error}</ErrorText>
        {notice ? <T v="small">{notice}</T> : null}
        {!store.canOrders ? (
          <Card><T v="title">Tela não liberada</T><T v="muted">O dono da loja não liberou os Pedidos para você. Você vê a lista, mas não consegue aceitar nem avançar pedido. Peça a ele para liberar em Equipe, no painel da loja.</T></Card>
        ) : null}

        {tab === "agora" ? (
          live.length === 0 ? (
            <View style={s.empty}>
              <View style={s.emptyIcon}><Icon name="receipt-outline" size={28} color={theme.muted} /></View>
              <T v="title">{closed ? "A loja está fechada" : "Nenhum pedido agora"}</T>
              <T v="muted" style={{ textAlign: "center" }}>{closed ? "Abra a loja para voltar a receber pedidos." : "Quando chegar um pedido, ele aparece aqui e o celular toca e vibra até você aceitar ou recusar."}</T>
              {store.canOrders ? <Button label="Lançar pedido" kind="secondary" onPress={() => router.push("/loja-lancar")} style={{ alignSelf: "stretch", marginTop: 8 }} /> : null}
            </View>
          ) : STORE_COLUMNS.filter((c) => c.key !== "feito").map((c) => {
            // Mais urgente em cima (atrasado primeiro, depois quem espera há mais tempo), como no painel do computador
            const list = sortLane(live.filter((o) => storeColumnOf(o.status) === c.key), store.prep_minutes ?? 20, now);
            if (list.length === 0) return null;
            return (
              <View key={c.key} style={{ gap: 10 }}>
                <T v="small" style={s.section}>{c.label.toUpperCase()} · {list.length}</T>
                {list.map(card)}
              </View>
            );
          })
        ) : tab === "entregues" ? (
          done.length === 0
            ? <View style={s.empty}><T v="title">Nenhum pedido entregue hoje</T></View>
            : <View style={{ gap: 10 }}>{done.map(card)}</View>
        ) : scheduled.length === 0 ? (
          <View style={s.empty}><T v="title">Nenhum pedido agendado</T><T v="muted" style={{ textAlign: "center" }}>Pedidos marcados para mais tarde aparecem aqui e entram em Agora perto da hora.</T></View>
        ) : (
          <View style={{ gap: 10 }}>
            <T v="muted">Cada um entra em Agora perto da hora, para você aceitar e preparar.</T>
            {scheduled.map((o, i) => {
              const pay = storePaymentText(o);
              return (
                <FadeIn key={o.id} delay={Math.min(i, 6) * 40}>
                  <Card style={{ gap: 8 }} onPress={() => router.push({ pathname: "/pedido-loja/[id]", params: { id: o.id } })}>
                    <View style={s.row}>
                      <T v="h2">#{o.number}</T>
                      <T v="muted">{o.type === "entrega" ? "Entrega" : "Retirada"}</T>
                      <View style={{ flex: 1 }} />
                      <T v="title">{formatBRL(o.total_cents)}</T>
                    </View>
                    <Chip label={`Para ${scheduleText(o.scheduled_for!, now)}`} tone="gold" icon="calendar-outline" />
                    <T v="body" lines={2}>{itemsSummary(o)}</T>
                    <T v="small" style={{ color: pay.paid ? theme.greenSoft : theme.gold }}><Icon name={pay.paid ? "checkmark-circle" : "cash-outline"} size={13} color={pay.paid ? theme.greenSoft : theme.gold} />{" "}{pay.long.replace(/^[✓$]\s*/, "")}</T>
                  </Card>
                </FadeIn>
              );
            })}
          </View>
        )}
        {store.screens.includes("cardapio") && live.length > 0 ? <FirstStepsCard storeId={store.id} compact /> : null}
      </ScrollView>
      {/* O botão fica numa faixa própria embaixo, sem flutuar por cima dos pedidos. Com a lista vazia ele fica dentro do aviso */}
      {store.canOrders && !(tab === "agora" && live.length === 0) ? (
        <View style={s.dock}>
          <Pressable onPress={() => router.push("/loja-lancar")} accessibilityRole="button" accessibilityLabel="Lançar pedido"
            style={({ pressed }) => [s.fab, pressed && { transform: [{ scale: 0.98 }] }]}>
            <Icon name="add" size={22} color={theme.onColor} />
            <T v="title" style={{ color: theme.onColor }}>Lançar pedido</T>
          </Pressable>
        </View>
      ) : null}
      {alertOrder ? (
        <NewOrderAlert order={alertOrder} more={waiting.filter((o) => o.id !== alertOrder.id).length} busy={busyId === alertOrder.id}
          step={stepOf(alertOrder)} actionLabel={actionOf(alertOrder)?.label ?? null} limitSec={minutes.cancel * 60}
          waitedSec={Math.max(0, Math.floor((now - new Date(storeArrivedAt(alertOrder)).getTime()) / 1000))}
          onAccept={() => void act(alertOrder)} onLater={() => setLater((l) => [...l, alertOrder.id])}
          onOpen={() => { setLater((l) => [...l, alertOrder.id]); router.push({ pathname: "/pedido-loja/[id]", params: { id: alertOrder.id } }); }} />
      ) : null}
    </SafeAreaView>
  );
}

const STEP_KEYS = ["novos", "prep", "pronto", "rota", "feito"] as const;
const FUNNEL: Record<string, string> = { novos: "Novos", prep: "Preparo", pronto: "Prontos", rota: "Em rota" };

type Tab = "agora" | "agendados" | "entregues";
const STRIPE: Record<StoreColumnKey, string> = { novos: theme.accent, prep: theme.gold, pronto: theme.greenText, rota: theme.blue, feito: theme.line };
const TONE: Record<StoreColumnKey, "accent" | "gold" | "green" | "neutral"> = { novos: "accent", prep: "gold", pronto: "green", rota: "neutral", feito: "neutral" };

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { paddingHorizontal: 16, paddingBottom: 24, gap: 14 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 12 },
  state: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8, minHeight: 40 },
  dot: { width: 9, height: 9, borderRadius: radius.xs },
  tabsWrap: { backgroundColor: theme.background, paddingVertical: 6 },
  tabs: { flexDirection: "row", gap: 6, backgroundColor: theme.surface, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, minHeight: 42, borderRadius: radius.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  tabOn: { backgroundColor: theme.accent },
  count: { minWidth: 20, height: 20, borderRadius: radius.pill, paddingHorizontal: 5, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  sound: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.goldBg, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 48 },
  section: { fontFamily: fonts.bold, letterSpacing: 0.6, marginTop: 4 },
  order: { gap: 8, overflow: "hidden", paddingLeft: 20 },
  stripe: { position: "absolute", left: 0, top: 0, bottom: 0, width: 5 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  payRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  newCard: { borderWidth: 1.5, borderColor: theme.accent },
  hero: { backgroundColor: theme.surface, borderRadius: radius.xl, padding: 16, gap: 14 },
  more: { flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 10, minHeight: 36 },
  funnel: { flexDirection: "row", gap: 8 },
  tile: { alignItems: "center", gap: 2, paddingVertical: 10, borderRadius: radius.md, backgroundColor: theme.surface2, borderWidth: 1.5, borderColor: "transparent" },
  steps: { flexDirection: "row", gap: 4 },
  stepBar: { flex: 1, height: 4, borderRadius: radius.pill },
  empty: { alignItems: "center", gap: 8, paddingVertical: 40, paddingHorizontal: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  dock: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, backgroundColor: theme.background, borderTopWidth: 1, borderTopColor: theme.line },
  fab: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: theme.accent, borderRadius: radius.pill, paddingHorizontal: 20, minHeight: 50 },
});

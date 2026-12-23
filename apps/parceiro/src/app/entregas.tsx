// Várias entregas de uma vez (pico): todas as paradas numa tela só.
// Buscar nas lojas (cheguei / peguei todos de uma vez) e entregar na ordem sugerida, com o código de cada cliente
// direto na lista. O entregador pode trocar a ordem com as setas. Tudo numa chamada só, para 4G fraco.
import {
  canPickup, collectInstruction, collectSummary, collectSummaryText, deliveryCodeResult, formatBRL, moveStop,
  multiStopMapsLink, planRoute, planStops, routeStep, type BatchOrder, type Point,
} from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { buzz } from "../components/motion";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { usePartner } from "../lib/partner";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Route = { here: Point | null; city: string | null; orders: BatchOrder[] };

/** Ordem que o entregador escolheu com as setas (fica enquanto o app estiver aberto). */
let manualOrder: string[] = [];

const STORE_STATUS: Record<string, string> = { aceito: "loja vai começar", em_preparo: "preparando", pronto: "pronto" };

function oneStopLink(o: BatchOrder, city: string) {
  return multiStopMapsLink([{ point: o.dest_point, query: `${o.street ?? ""}, ${o.neighborhood ?? ""}, ${city}` }]);
}

export default function Entregas() {
  const { refresh: refreshHome } = usePartner();
  const [route, setRoute] = useState<Route | null | undefined>(undefined);
  const [order, setOrder] = useState<string[]>(manualOrder);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("partner_route");
    if (err) { setError(friendly(err)); setRoute((r) => r ?? null); return; }
    setRoute(data as unknown as Route);
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    const t = setInterval(() => void load(), 15000);
    return () => clearInterval(t);
  }, [load]);

  const city = route?.city ?? "";
  const plan = useMemo(() => route ? planRoute(route.orders, route.here, order) : null, [route, order]);
  const deliveries = useMemo(() => plan?.deliveries ?? [], [plan]);
  const deliveryIds = deliveries.map((o) => o.id).join(",");
  // Guarda a ordem atual (assim pedido novo entra no fim e a lista não pula)
  useEffect(() => {
    const ids = deliveryIds ? deliveryIds.split(",") : [];
    manualOrder = ids;
  }, [deliveryIds]);

  async function run(key: string, fn: () => Promise<string | null>) {
    setError(null); setNote(null); setBusy(key);
    try {
      const msg = await fn();
      if (msg) setNote(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      await load();
      await refreshHome();
    }
  }

  const arrivedStore = (storeId: string) => run(`loja-${storeId}`, async () => {
    const { error: err } = await supabase.rpc("partner_arrived_store", { store_id: storeId });
    if (err) throw new Error(friendly(err));
    return null;
  });

  const pickup = (storeId: string, ids: string[]) => run(`pegar-${storeId}`, async () => {
    const { data, error: err } = await supabase.rpc("partner_pickup_many", { order_ids: ids });
    if (err) throw new Error(friendly(err));
    const res = (data ?? []) as { ok: boolean }[];
    const ok = res.filter((r) => r.ok).length;
    buzz("sucesso");
    return ok === ids.length ? null : `${ok} de ${ids.length} pegos. Confira com a loja os que faltaram.`;
  });

  const arrivedClient = (id: string) => run(`cliente-${id}`, async () => {
    const { error: err } = await supabase.rpc("partner_arrived", { order_id: id, place: "cliente" });
    if (err) throw new Error(friendly(err));
    return null;
  });

  const finish = (o: BatchOrder) => run(`fim-${o.id}`, async () => {
    const needCode = o.delivery_code_required !== false;
    const code = needCode ? codes[o.id] ?? "" : "";
    if (needCode && !/^\d{4}$/.test(code)) throw new Error("Digite os 4 números que aparecem no app do cliente");
    const res = deliveryCodeResult(await supabase.rpc("complete_order", { order_id: o.id, code }));
    if (res.error) throw new Error(friendly(res.error));
    buzz("sucesso");
    setCodes((c) => ({ ...c, [o.id]: "" }));
    return `Pedido #${o.number} entregue! + ${formatBRL(o.partner_amount_cents ?? 0)} na carteira`;
  });

  const move = (id: string, dir: -1 | 1) => setOrder(moveStop(deliveries.map((o) => o.id), id, dir));

  if (route === undefined) return <Loading />;

  const allLink = plan ? multiStopMapsLink(planStops(plan, city)) : null;
  const total = deliveries.reduce((n, o) => n + (o.partner_amount_cents ?? 0), 0);
  const summary = collectSummaryText(collectSummary(deliveries));
  const pickedAll = plan?.pickups.length === 0;

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.replace("/")} style={s.round}>
          <Icon name="chevron-back" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <T v="title">Minhas entregas</T>
          <T v="small">{deliveries.length} {deliveries.length === 1 ? "pedido" : "pedidos"} · {formatBRL(total)} pelas corridas</T>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        {!deliveries.length ? (
          <Card style={{ gap: 10 }}>
            <T v="title">Nenhuma entrega em andamento</T>
            <T v="muted">Quando você aceitar pedidos, eles aparecem aqui juntos.</T>
            <Button label="Voltar ao início" kind="secondary" onPress={() => router.replace("/")} />
          </Card>
        ) : (
          <>
            {allLink ? (
              <Pressable style={s.allRoute} accessibilityRole="link" onPress={() => Linking.openURL(allLink)}>
                <Icon name="git-network-outline" size={22} color="#fff" />
                <View style={{ flex: 1 }}>
                  <T v="title" style={{ color: "#fff" }}>Abrir rota com todas as paradas</T>
                  <T v="small" style={{ color: "#fff", opacity: 0.9 }}>Google Maps, na ordem abaixo</T>
                </View>
                <Icon name="open-outline" size={18} color="#fff" />
              </Pressable>
            ) : null}

            <View style={s.summary}>
              <Icon name="cash-outline" size={18} color={theme.gold} />
              <T v="small" style={{ color: theme.text, flex: 1 }}>{summary}</T>
            </View>

            {note ? <View style={s.note}><Icon name="checkmark-circle" size={18} color={theme.greenText} /><T v="small" style={{ color: theme.greenSoft, flex: 1 }}>{note}</T></View> : null}
            <ErrorText>{error}</ErrorText>

            {/* 1. Buscar nas lojas */}
            {plan && plan.pickups.length ? (
              <>
                <T v="small" style={s.section}>1. BUSCAR NAS LOJAS</T>
                {plan.pickups.map((st) => (
                  <Card key={st.store_id} style={{ gap: 10 }}>
                    <View style={s.row}>
                      <View style={s.stopIcon}><Icon name="storefront" size={20} color="#fff" /></View>
                      <View style={{ flex: 1 }}>
                        <T v="title" lines={1}>{st.store_name}</T>
                        {st.store_address ? <T v="small" lines={1}>{st.store_address}</T> : null}
                      </View>
                      {st.arrived ? <Chip label="Na loja" tone="green" /> : null}
                    </View>
                    <View style={{ gap: 4 }}>
                      {st.orders.map((o) => (
                        <T key={o.id} v="small" style={{ color: theme.text }}>
                          #{o.number} · {STORE_STATUS[o.status] ?? o.status} · {o.neighborhood ?? "cliente"}
                        </T>
                      ))}
                    </View>
                    {!st.arrived ? (
                      <Button label={st.orders.length > 1 ? `Cheguei na loja (${st.orders.length} pedidos)` : "Cheguei na loja"}
                        busy={busy === `loja-${st.store_id}`} onPress={() => void arrivedStore(st.store_id)} />
                    ) : null}
                    {st.ready.length ? (
                      <Button kind={st.arrived ? "primary" : "secondary"}
                        label={st.ready.length > 1 ? `Peguei os ${st.ready.length} pedidos` : `Peguei o pedido #${st.ready[0].number}`}
                        busy={busy === `pegar-${st.store_id}`} onPress={() => void pickup(st.store_id, st.ready.map((o) => o.id))} />
                    ) : (
                      <T v="small">A loja ainda não começou esses pedidos.</T>
                    )}
                  </Card>
                ))}
              </>
            ) : null}

            {/* 2. Entregar, na ordem */}
            <T v="small" style={s.section}>{plan?.pickups.length ? "2. ENTREGAR NESTA ORDEM" : "ENTREGAR NESTA ORDEM"}</T>
            {deliveries.map((o, i) => {
              const step = routeStep(o);
              const onHand = step >= 2;
              const link = oneStopLink(o, city);
              const code = codes[o.id] ?? "";
              return (
                <Card key={o.id} style={[{ gap: 10 }, onHand && step === 3 && { borderColor: theme.green, borderWidth: 1.5 }]}>
                  <View style={s.row}>
                    <View style={[s.pos, onHand && { backgroundColor: theme.accent }]}><T v="title" style={{ color: "#fff" }}>{i + 1}</T></View>
                    <View style={{ flex: 1 }}>
                      <T v="title" lines={1}>#{o.number} · {o.customer_name ?? "Cliente"}</T>
                      <T v="small" lines={2}>{[o.street, o.neighborhood].filter(Boolean).join(" · ")}</T>
                    </View>
                    <View style={s.arrows}>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Subir pedido ${o.number}`} disabled={i === 0}
                        onPress={() => move(o.id, -1)} style={[s.arrow, i === 0 && { opacity: 0.3 }]}>
                        <Icon name="chevron-up" size={18} />
                      </Pressable>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Descer pedido ${o.number}`} disabled={i === deliveries.length - 1}
                        onPress={() => move(o.id, 1)} style={[s.arrow, i === deliveries.length - 1 && { opacity: 0.3 }]}>
                        <Icon name="chevron-down" size={18} />
                      </Pressable>
                    </View>
                  </View>
                  {o.complement ? <T v="small">Complemento: {o.complement}</T> : null}
                  {o.reference ? <T v="small">Referência: {o.reference}</T> : null}
                  <View style={s.pay}>
                    <Icon name={o.payment_method.endsWith("online") ? "checkmark-circle" : "cash-outline"} size={16}
                      color={o.payment_method.endsWith("online") ? theme.greenSoft : theme.gold} />
                    <T v="small" style={{ color: theme.text, flex: 1 }}>{collectInstruction(o.payment_method, o.total_cents, o.change_for_cents)}</T>
                  </View>

                  {!onHand ? (
                    <T v="small">Falta pegar na loja {o.store_name}{canPickup(o) ? "" : " (ainda não está pronto)"}</T>
                  ) : step === 2 ? (
                    <View style={s.actions}>
                      {link ? (
                        <Pressable style={s.navBtn} accessibilityRole="link" onPress={() => Linking.openURL(link)}>
                          <Icon name="navigate-outline" size={18} /><T v="title" style={{ fontSize: 14 }}>Ir</T>
                        </Pressable>
                      ) : null}
                      <Button style={{ flex: 1 }} label="Cheguei no cliente" busy={busy === `cliente-${o.id}`} onPress={() => void arrivedClient(o.id)} />
                    </View>
                  ) : (
                    o.delivery_code_required === false ? (
                    <View style={s.actions}>
                      <T v="small" style={{ flex: 1 }}>Este pedido não precisa de código.</T>
                      <Button style={{ flex: 1 }} kind="green" label="Finalizar"
                        busy={busy === `fim-${o.id}`} onPress={() => void finish(o)} />
                    </View>
                    ) : (
                    <View style={s.actions}>
                      <TextInput value={code} onChangeText={(v) => setCodes((c) => ({ ...c, [o.id]: v.replace(/\D/g, "").slice(0, 4) }))}
                        keyboardType="number-pad" maxLength={4} placeholder="Código" placeholderTextColor={theme.muted}
                        style={[s.code, !code && s.codeEmpty]} accessibilityLabel={`Código de entrega do pedido ${o.number}`} />
                      <Button style={{ flex: 1 }} kind="green" label="Finalizar" disabled={code.length < 4}
                        busy={busy === `fim-${o.id}`} onPress={() => void finish(o)} />
                    </View>
                    )
                  )}

                  <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/rota/[id]", params: { id: o.id } })} style={s.more}>
                    <T v="small" style={{ color: theme.accentSoft, fontFamily: "PlusJakartaSans_700Bold" }}>Abrir pedido (itens, conversa, problema)</T>
                    <Icon name="chevron-forward" size={14} color={theme.accentSoft} />
                  </Pressable>
                </Card>
              );
            })}
            {pickedAll && deliveries.length > 1 ? <T v="small" style={{ textAlign: "center" }}>Use as setas para mudar a ordem. A rota no Google Maps segue a lista.</T> : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, paddingBottom: 12, gap: 10 },
  top: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 8 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.surface, alignItems: "center", justifyContent: "center" },
  allRoute: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.accent, borderRadius: 18, padding: 14, minHeight: 56 },
  summary: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.goldBg, borderRadius: 14, padding: 12 },
  note: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.greenBg, borderRadius: 14, padding: 12 },
  section: { fontFamily: "PlusJakartaSans_700Bold", letterSpacing: 0.5, marginTop: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  stopIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  pos: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  arrows: { gap: 4 },
  arrow: { width: 36, height: 30, borderRadius: 10, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  pay: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface2, borderRadius: 12, padding: 10 },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  navBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48, paddingHorizontal: 16, borderRadius: 14, backgroundColor: theme.surface2 },
  code: { width: 110, minHeight: 48, borderRadius: 14, backgroundColor: theme.surface2, color: theme.text, fontSize: 22, textAlign: "center",
    fontFamily: "PlusJakartaSans_800ExtraBold", letterSpacing: 6 },
  codeEmpty: { fontSize: 15, letterSpacing: 0, fontFamily: "PlusJakartaSans_400Regular" },
  more: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: 32 },
});

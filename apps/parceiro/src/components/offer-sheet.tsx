// Oferta de corrida em tela cheia: valor no meio de um anel que esvazia com o tempo, rota A → B e deslizar para aceitar
// (como nos apps de corrida grandes: evita aceitar sem querer).
// Antes de aceitar: valor, distâncias, bairro e forma de pagamento. Nada do cliente.
import { formatBRL, formatKm, rideHood, secondsLeft } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePartner, type OfferDetails, type RideOfferDetails } from "../lib/partner";
import { theme, font, fonts, radius } from "../theme";
import { SlideUp, SwipeButton, TimerRing, buzz } from "./motion";
import { Chip, ErrorText, Icon, T } from "./ui";

export function OfferSheet() {
  const { offers, accept, decline, error, home } = usePartner();
  const activeCount = home?.active_orders.length ?? 0;
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"aceitar" | "recusar" | null>(null);
  const first = offers[0];
  // Celular de tela baixa (Android simples): anel menor para caber tudo sem rolar
  const { height } = useWindowDimensions();
  const ring = height < 820 ? 184 : 230;

  // Vibra forte quando chega uma oferta nova
  const firstId = first?.id;
  useEffect(() => { if (firstId) buzz("forte"); }, [firstId]);

  useEffect(() => {
    if (!first) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [first]);

  if (!first) return null;
  const total = Math.max(1, Math.round((new Date(first.expires_at).getTime() - new Date(first.sent_at).getTime()) / 1000));
  const left = secondsLeft(first.expires_at, now);
  if (left <= 0 && !busy) return null;

  if (first.ride_id) {
    return <RideOffer d={first.details as unknown as RideOfferDetails} amount={first.amount_cents} left={left} total={total} ring={ring}
      busy={busy} error={error} onAccept={() => void onAccept()} onDecline={() => void onDecline()} />;
  }
  const details = offers.map((o) => o.details as unknown as OfferDetails);
  const d = details[0]!;
  const amount = offers.reduce((s, o) => s + o.amount_cents, 0);
  const km = details.reduce((s, x) => s + Number(x.delivery_km ?? 0), Number(d.pickup_km ?? 0));
  const minutes = details.reduce((s, x) => Math.max(s, x.minutes), 0) + (offers.length - 1) * 5;
  const collect = details.reduce((s, x) => s + x.collect_cents, 0);
  const items = details.reduce((n, x) => n + x.items, 0);
  // Pedido no caminho: o sistema viu que este pedido, pronto e esperando, encaixa na rota de quem já está com entrega
  const route = details.find((x) => x.on_route)?.on_route;

  async function onAccept() {
    setBusy("aceitar");
    const next = await accept(first!.id);
    setBusy(null);
    if (next) router.navigate(next as never);
  }
  async function onDecline() {
    setBusy("recusar");
    await decline(first!.id);
    setBusy(null);
  }

  const perKm = km > 0 ? Math.round(amount / km) : 0;
  return (
    <View style={[StyleSheet.absoluteFill, s.backdrop]} accessibilityViewIsModal>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
        <SlideUp style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={s.content} bounces={false}>
            <View style={s.head}>
              <View style={s.tag}>
                <Icon name={route ? "git-merge-outline" : "notifications"} size={14} color={theme.accentSoft} />
                <T v="title" style={{ fontSize: font.sm }}>{route ? "No seu caminho" : offers.length > 1 ? `${offers.length} pedidos na mesma rota` : "Nova corrida"}</T>
              </View>
              {route ? <Chip tone="accent" icon="navigate-outline" label={detourText(route.detour_m)} />
                : activeCount > 0 ? <Chip tone="accent" icon="layers-outline" label="Junto com a sua entrega" /> : null}
            </View>
            {route ? (
              <T v="small" style={{ textAlign: "center" }}>
                Este pedido está pronto{route.waiting_min > 0 ? ` e espera há ${route.waiting_min} min` : ""}. Ele encaixa na rota que você já está fazendo.
              </T>
            ) : null}

            {/* Valor no meio do anel que esvazia com o tempo */}
            <View style={{ alignItems: "center", marginTop: 4 }}>
              <TimerRing size={ring} stroke={10} left={left} total={total}>
                <T v="small" style={{ fontFamily: fonts.bold }}>VOCÊ GANHA</T>
                <T v="big" style={{ fontSize: ring < 230 ? 38 : 44, lineHeight: ring < 230 ? 44 : 50 }}>{formatBRL(amount)}</T>
                <View style={[s.secs, left <= 10 && { backgroundColor: theme.dangerBg }]}>
                  <Icon name="timer-outline" size={14} color={left <= 10 ? theme.danger : theme.muted} />
                  <T v="small" style={{ color: left <= 10 ? theme.danger : theme.text, fontFamily: fonts.bold }}>{left} s</T>
                </View>
              </TimerRing>
            </View>

            <View style={s.facts}>
              <Fact icon="navigate-outline" value={formatKm(km)} label="no total" />
              <Fact icon="time-outline" value={`${minutes} min`} label="mais ou menos" />
              <Fact icon="speedometer-outline" value={perKm ? `${formatBRL(perKm)}` : "—"} label="por km" />
            </View>

            {/* Rota: coleta e entregas, com a linha entre elas */}
            <View style={s.stops}>
              {/* Uma coleta por loja (dois pedidos de lojas vizinhas mostram as duas, cada uma com o seu "fica pronto") */}
              {pickups(details).map((x, i) => (
                <View style={s.stop} key={`coleta-${i}`}>
                  <View style={s.rail}>
                    <View style={[s.pin, { backgroundColor: theme.onColor }]}><Icon name="storefront" size={14} color={theme.accent} /></View>
                    <View style={s.line} />
                  </View>
                  <View style={{ flex: 1, gap: 1, paddingBottom: 14 }}>
                    <T v="small">{i === 0 ? `Coleta · ${formatKm(d.pickup_km)} de você` : "Coleta · loja vizinha"}</T>
                    <T v="title">{x.store_name}{x.count > 1 ? ` · ${x.count} pedidos` : ""}</T>
                    <T v="small" style={{ color: readyNow(x) ? theme.greenSoft : theme.gold }}>{readyText(x)}</T>
                  </View>
                </View>
              ))}
              {details.map((x, i) => (
                <View style={s.stop} key={i}>
                  <View style={s.rail}>
                    <View style={[s.pin, { backgroundColor: theme.accent }]}><Icon name="home" size={13} color={theme.onColor} /></View>
                    {i < details.length - 1 ? <View style={s.line} /> : null}
                  </View>
                  <View style={{ flex: 1, gap: 1, paddingBottom: i < details.length - 1 ? 14 : 0 }}>
                    <T v="small">Entrega · {formatKm(x.delivery_km)} da loja</T>
                    <T v="title">Bairro {x.neighborhood ?? "—"}</T>
                    <T v="small">O endereço completo aparece quando você aceitar</T>
                  </View>
                </View>
              ))}
            </View>

            <View style={s.chips}>
              {collect ? <Chip tone="gold" icon="cash-outline" label={`Cobrar ${formatBRL(collect)} na entrega`} />
                : <Chip tone="green" icon="checkmark-circle-outline" label="Pago pelo app" />}
              <Chip icon="bag-handle-outline" label={items === 1 ? "1 item" : `${items} itens`} />
              <Chip tone="gold" icon="trophy-outline" label="Conta para a meta" />
            </View>
            <ErrorText>{error}</ErrorText>
          </ScrollView>

          <View style={s.actions}>
            <SwipeButton label="Deslize para aceitar" color={theme.green} onConfirm={() => void onAccept()} busy={busy === "aceitar"} disabled={busy === "recusar"} />
            <Pressable onPress={() => void onDecline()} disabled={busy !== null} accessibilityRole="button" style={s.decline}>
              <T v="title" style={{ color: theme.muted, fontSize: font.md }}>{busy === "recusar" ? "Recusando…" : "Recusar esta corrida"}</T>
            </Pressable>
          </View>
        </SlideUp>
      </SafeAreaView>
    </View>
  );
}

const SIZE_LABEL = { P: "Pequeno (cabe na mão)", M: "Médio (caixa de sapato)", G: "Grande (ocupa a bag)" } as const;

/** Oferta de encomenda: coleta e entrega em bairros, o que vai, quanto cobrar e onde. */
function RideOffer({ d, amount, left, total, ring, busy, error, onAccept, onDecline }: {
  d: RideOfferDetails; amount: number; left: number; total: number; ring: number; busy: "aceitar" | "recusar" | null;
  error: string | null; onAccept: () => void; onDecline: () => void;
}) {
  const km = Number(d.total_km ?? 0);
  const perKm = km > 0 ? Math.round(amount / km) : 0;
  const at = d.kind === "moto" ? "no fim da corrida" : `na ${d.collect_at}`;
  const collect = d.payment_method === "pix_direto" ? `Receber ${formatBRL(d.collect_cents)} por Pix ${at}` : `Receber ${formatBRL(d.collect_cents)} em dinheiro ${at}`;
  return (
    <View style={[StyleSheet.absoluteFill, s.backdrop]} accessibilityViewIsModal>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
        <SlideUp style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={s.content} bounces={false}>
            <View style={s.head}>
              <View style={s.tag}>
                <Icon name={d.kind === "moto" ? "person" : "cube"} size={14} color={theme.accentSoft} />
                <T v="title" style={{ fontSize: font.sm }}>{d.kind === "moto" ? "Nova corrida · passageiro" : d.mode === "buscar" ? "Nova encomenda · buscar" : "Nova encomenda · levar"}</T>
              </View>
            </View>
            <View style={{ alignItems: "center", marginTop: 4 }}>
              <TimerRing size={ring} stroke={10} left={left} total={total}>
                <T v="small" style={{ fontFamily: fonts.bold }}>VOCÊ GANHA</T>
                <T v="big" style={{ fontSize: ring < 230 ? 38 : 44, lineHeight: ring < 230 ? 44 : 50 }}>{formatBRL(amount)}</T>
                <View style={[s.secs, left <= 10 && { backgroundColor: theme.dangerBg }]}>
                  <Icon name="timer-outline" size={14} color={left <= 10 ? theme.danger : theme.muted} />
                  <T v="small" style={{ color: left <= 10 ? theme.danger : theme.text, fontFamily: fonts.bold }}>{left} s</T>
                </View>
              </TimerRing>
            </View>
            <View style={s.facts}>
              <Fact icon="navigate-outline" value={formatKm(km)} label="no total" />
              <Fact icon="time-outline" value={`${d.minutes} min`} label="mais ou menos" />
              <Fact icon="speedometer-outline" value={perKm ? formatBRL(perKm) : "—"} label="por km" />
            </View>
            <View style={s.stops}>
              <View style={s.stop}>
                <View style={s.rail}>
                  <View style={[s.pin, { backgroundColor: theme.onColor, borderWidth: 1.5, borderColor: theme.accent }]}><Icon name={d.kind === "moto" ? "person" : "cube"} size={14} color={theme.accent} /></View>
                  <View style={s.line} />
                </View>
                <View style={{ flex: 1, gap: 1, paddingBottom: 14 }}>
                  <T v="small">{d.kind === "moto" ? "Passageiro" : "Coleta"} · {formatKm(d.pickup_km)} de você</T>
                  <T v="title">{d.pickup_neighborhood ? `Bairro ${d.pickup_neighborhood}` : rideHood(null)}</T>
                  {d.description ? <T v="small">{d.description}</T> : null}
                </View>
              </View>
              <View style={s.stop}>
                <View style={s.rail}>
                  <View style={[s.pin, { backgroundColor: theme.accent }]}><Icon name="home" size={13} color={theme.onColor} /></View>
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <T v="small">{d.kind === "moto" ? "Destino" : "Entrega"} · {formatKm(d.delivery_km)} {d.kind === "moto" ? "de viagem" : "da coleta"}</T>
                  <T v="title">{d.dropoff_neighborhood ? `Bairro ${d.dropoff_neighborhood}` : rideHood(null)}</T>
                  <T v="small">O endereço completo aparece quando você aceitar</T>
                </View>
              </View>
            </View>
            <View style={s.chips}>
              <Chip tone="gold" icon="cash-outline" label={collect} />
              {d.size ? <Chip icon="cube-outline" label={SIZE_LABEL[d.size]} /> : null}
              {d.first_ride ? <Chip icon="sparkles-outline" label="Primeira corrida do passageiro no app" /> : null}
              {d.quiet ? <Chip icon="volume-mute-outline" label="Prefere viagem tranquila" /> : null}
              {d.stop_count ? <Chip icon="git-commit-outline" label={`${d.stop_count} parada${d.stop_count === 1 ? "" : "s"} no caminho`} /> : null}
              {d.round_trip ? <Chip icon="repeat-outline" label="Ida e volta: termina de volta na coleta" /> : null}
              {d.prior_fee_cents ? <Chip icon="information-circle-outline" label={`Inclui ${formatBRL(d.prior_fee_cents)} de taxa de cancelamento: o app repassa a quem estava indo`} /> : null}
              <Chip icon="pricetag-outline" label={`Parte do app ${formatBRL(d.commission_cents)} sai do repasse`} />
            </View>
            <ErrorText>{error}</ErrorText>
          </ScrollView>
          <View style={s.actions}>
            <SwipeButton label="Deslize para aceitar" color={theme.green} onConfirm={onAccept} busy={busy === "aceitar"} disabled={busy === "recusar"} />
            <Pressable onPress={onDecline} disabled={busy !== null} accessibilityRole="button" style={s.decline}>
              <T v="title" style={{ color: theme.muted, fontSize: font.md }}>{busy === "recusar" ? "Recusando…" : d.kind === "moto" ? "Recusar esta corrida" : "Recusar esta encomenda"}</T>
            </Pressable>
          </View>
        </SlideUp>
      </SafeAreaView>
    </View>
  );
}

function Fact({ icon, value, label }: { icon: React.ComponentProps<typeof Icon>["name"]; value: string; label: string }) {
  return (
    <View style={s.fact}>
      <Icon name={icon} size={18} color={theme.accentSoft} />
      <T v="title" style={{ fontSize: font.base }}>{value}</T>
      <T v="small">{label}</T>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { backgroundColor: theme.background },
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 16 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.surface, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  secs: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: theme.surface2, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, marginTop: 4 },
  facts: { flexDirection: "row", gap: 8 },
  fact: { flex: 1, alignItems: "center", gap: 2, backgroundColor: theme.surface, borderRadius: radius.lg, paddingVertical: 12 },
  stops: { backgroundColor: theme.surface, borderRadius: radius.lg, paddingHorizontal: 16, paddingVertical: 16 },
  stop: { flexDirection: "row", gap: 12 },
  rail: { alignItems: "center", width: 30 },
  pin: { width: 30, height: 30, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  line: { flex: 1, width: 2, marginVertical: 4, borderRadius: radius.pill, backgroundColor: theme.border },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actions: { paddingHorizontal: 20, paddingBottom: 8, paddingTop: 6, gap: 4 },
  decline: { minHeight: 48, alignItems: "center", justifyContent: "center" },
});

/** "Quase sem desvio" até 100 m; depois arredonda de 50 em 50 m, e em km acima de 1 km (a conta é em linha reta). */
function detourText(m: number) {
  if (m < 100) return "Quase sem desvio";
  return m < 1000 ? `Desvio de uns ${Math.round(m / 50) * 50} m` : `Desvio de uns ${formatKm(m / 1000)}`;
}

/** Pronto só quando a loja marcou; preparo atrasado continua "em preparo" (a oferta antiga não traz is_ready). */
function readyNow(d: { is_ready?: boolean; ready_in_minutes: number }) {
  return d.is_ready ?? d.ready_in_minutes <= 0;
}
function readyText(d: { is_ready?: boolean; ready_in_minutes: number }) {
  if (readyNow(d)) return "Pedido pronto para buscar";
  return d.ready_in_minutes > 0 ? `Fica pronto em ${d.ready_in_minutes} min` : "Ainda em preparo na loja";
}

/** Lojas da oferta, na ordem, sem repetir; o "fica pronto" é o do pedido que demora mais naquela loja. */
function pickups(details: OfferDetails[]) {
  const out: (OfferDetails & { count: number })[] = [];
  for (const x of details) {
    const same = out.find((p) => p.store_name === x.store_name);
    if (!same) { out.push({ ...x, count: 1 }); continue; }
    same.count += 1;
    if (!readyNow(x)) { same.is_ready = false; same.ready_in_minutes = Math.max(same.ready_in_minutes, x.ready_in_minutes); }
  }
  return out;
}

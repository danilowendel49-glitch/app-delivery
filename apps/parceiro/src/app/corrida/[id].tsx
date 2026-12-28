// Corrida do mototaxista (tela própria, sem bag): ir até o passageiro, conferir o PIN no embarque,
// levar até o destino e finalizar. Botão de emergência sempre à mão e imprevistos antes do embarque.
import { MOTO_PROBLEMS, MOTO_STEPS, formatBRL, ridePaymentLabel, type RidePayment } from "@app/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackHeader } from "../../components/form";
import { Confetti, Ring, SlideUp, buzz } from "../../components/motion";
import { Button, Card, CountUp, ErrorText, FadeIn, Icon, Loading, T } from "../../components/ui";
import { friendly } from "../../lib/errors";
import { usePartner } from "../../lib/partner";
import { supabase } from "../../lib/supabase";
import { theme, font, fonts, radius } from "../../theme";

type Place = { label?: string | null; street?: string; number?: string | null; complement?: string | null; reference?: string | null; neighborhood?: string | null; lat?: number | null; lng?: number | null };
type Ride = {
  id: string; number: number; status: string; pickup: Place; dropoff: Place; distance_km: number;
  price_cents: number; partner_cents: number; commission_cents: number; payment_method: RidePayment; change_for_cents: number | null;
  notes: string | null; contact_name: string | null; contact_phone: string | null;
  customer: { name: string; phone: string | null };
  arrived_pickup_at: string | null; wait_cents: number; total_cents: number; prior_fee_cents?: number; wait_free_minutes: number;
  sos_at: string | null; moto_pix_key: string | null; cancel_reason: string | null;
  quiet?: boolean; first_ride?: boolean; chat_open?: boolean;
  stops?: (Place & { done_at: string | null })[]; next_stop?: number | null; destination_changes?: number;
};

function mapsLink(p: Place) {
  const dest = p.lat != null && p.lng != null ? `${p.lat},${p.lng}` : encodeURIComponent(`${p.street ?? ""} ${p.number ?? ""}, ${p.neighborhood ?? ""}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
}
const line = (p: Place) => `${[p.street, p.number].filter(Boolean).join(", ")}${p.neighborhood ? ` · ${p.neighborhood}` : ""}`;

export default function CorridaDoPiloto() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { refresh: refreshHome } = usePartner();
  const [ride, setRide] = useState<Ride | null | undefined>(undefined);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  // Emergência pede uma confirmação: o botão fica perto do polegar e um toque sem querer chamava a central
  const [sos, setSos] = useState(false);
  const pinRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("ride_detail", { ride: id });
    setRide(err ? null : (data as unknown as Ride));
  }, [id]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 15000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);

  if (ride === undefined) return <Loading />;
  if (ride === null) {
    return (
      <SafeAreaView style={s.screen}>
        <T v="h2">Corrida não encontrada</T>
        <Button label="Voltar ao início" kind="secondary" onPress={() => router.replace("/")} />
      </SafeAreaView>
    );
  }

  const step = ride.status === "a_caminho" ? (ride.arrived_pickup_at ? 1 : 0) : 2;
  // Parada no caminho: depois do embarque, a próxima parada vem antes do destino
  const stopIdx = step === 2 && ride.next_stop != null ? ride.next_stop : null;
  const place = step < 2 ? ride.pickup : stopIdx != null ? ride.stops![stopIdx]! : ride.dropoff;
  const passenger = ride.contact_name ? { name: ride.contact_name, phone: ride.contact_phone } : ride.customer;

  async function run(fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
    setError(null);
    setBusy(true);
    const { data, error: err } = await fn();
    setBusy(false);
    if (err) { setError(friendly(err)); return null; }
    await load();
    await refreshHome();
    return data;
  }
  async function act() {
    if (stopIdx != null) { await run(() => supabase.rpc("partner_ride_stop", { ride: ride!.id })); return; }
    if (step === 1 && !/^\d{4}$/.test(pin)) return setError("Digite os 4 números do PIN que o passageiro mostra");
    const res = await run(() => supabase.rpc("partner_ride_step", { ride: ride!.id, step: ["cheguei_coleta", "embarcou", "finalizei"][step]!, code: step === 1 ? pin : undefined }));
    const r = res as { ok: boolean; attempts_left?: number } | null;
    if (r && !r.ok) {
      setPin("");
      setError(r.attempts_left && r.attempts_left > 0 ? `PIN errado. Mais ${r.attempts_left} tentativas. Confira se é o passageiro certo.` : "PIN errado muitas vezes. Ligue para a central.");
    } else if (r && step === 2) buzz("sucesso");
  }

  if (ride.status === "finalizada") {
    return (
      <SafeAreaView style={[s.screen, { justifyContent: "center" }]}>
        <Confetti />
        <SlideUp style={{ alignItems: "center", gap: 14 }}>
          <Ring size={150} stroke={10} progress={1} color={theme.greenText}>
            <Icon name="checkmark" size={64} color={theme.greenText} />
          </Ring>
          <T v="h1">Corrida finalizada!</T>
          <T v="muted">Corrida #{ride.number}</T>
          <View style={s.earned}>
            <T v="small" style={{ color: theme.greenSoft, fontFamily: fonts.bold }}>SEU GANHO</T>
            <CountUp value={ride.partner_cents + ride.wait_cents} format={(n) => `+ ${formatBRL(n)}`} style={{ color: theme.greenText }} />
            <T v="small" style={{ textAlign: "center" }}>Você recebeu {formatBRL(ride.total_cents)} do passageiro. A parte do app ({formatBRL(ride.commission_cents)}) sai do seu repasse da semana.{ride.prior_fee_cents ? ` A taxa de cancelamento (${formatBRL(ride.prior_fee_cents)}) que veio junto também sai do repasse e vai para quem estava indo.` : ""}</T>
          </View>
        </SlideUp>
        <View style={{ marginTop: 28 }}>
          <Button label="Voltar e receber mais corridas" kind="green" onPress={() => router.replace("/")} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen}>
      <View style={{ paddingTop: 8 }}>
        <BackHeader title={`Corrida #${ride.number}`} subtitle={`Etapa ${step + 1} de 3 · você ganha ${formatBRL(ride.partner_cents)}`} onBack={() => router.replace("/")} />
      </View>
      <ScrollView ref={scrollRef} contentContainerStyle={{ gap: 12, paddingBottom: 16 }} onContentSizeChange={() => { if (sos || problem) scrollRef.current?.scrollToEnd({ animated: true }); }}>
        {ride.status === "cancelada" ? (
          <Card><T v="title" style={{ color: theme.danger }}>Corrida cancelada</T><T v="muted">{ride.cancel_reason ?? "Não precisa mais ir."}</T></Card>
        ) : (
          <FadeIn key={step}>
            <View style={s.now}>
              <View style={s.nowHead}>
                <View style={s.nowIcon}><Icon name={step < 2 ? "person" : "flag"} size={24} color={theme.onColor} /></View>
                <View style={{ flex: 1 }}>
                  <T v="small" style={{ color: theme.accentSoft, fontFamily: fonts.bold }}>{stopIdx != null ? `PARADA ${stopIdx + 1} DE ${ride.stops!.length}` : MOTO_STEPS[step]!.title.toUpperCase()}</T>
                  <T v="h2" lines={1}>{place.label || (step < 2 ? "Passageiro" : stopIdx != null ? "Parada" : "Destino")}</T>
                  <T v="small" lines={2}>{line(place)}</T>
                </View>
              </View>
              {step !== 1 ? (
                <Pressable style={s.navBtn} onPress={() => Linking.openURL(mapsLink(place))} accessibilityRole="link">
                  <Icon name="map-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Abrir no mapa</T>
                </Pressable>
              ) : null}
              {place.reference ? <T v="small">Referência: {place.reference}</T> : null}
              <View style={s.row}>
                <Icon name="person-outline" size={18} color={theme.muted} />
                <T v="small" style={{ flex: 1, color: theme.text }}>Passageiro: {passenger.name ?? "—"}{passenger.phone ? ` · ${passenger.phone}` : ""}</T>
                {ride.chat_open ? (
                  <Pressable style={s.chatBtn} onPress={() => router.push({ pathname: "/conversa-corrida/[id]", params: { id: ride.id } })}
                    accessibilityRole="button" accessibilityLabel="Conversar com o passageiro">
                    <Icon name="chatbubble-ellipses-outline" size={18} /><T v="title" style={{ fontSize: font.md }}>Conversar</T>
                  </Pressable>
                ) : null}
              </View>
              {step === 2 && ride.destination_changes ? (
                <View style={s.tags}><View style={s.tagPill}><Icon name="swap-horizontal-outline" size={14} color={theme.gold} /><T v="small" style={{ color: theme.text }}>O passageiro mudou o destino. Novo valor já na conta.</T></View></View>
              ) : null}
              {ride.first_ride || ride.quiet ? (
                <View style={s.tags}>
                  {ride.first_ride ? <View style={s.tagPill}><Icon name="sparkles-outline" size={14} color={theme.gold} /><T v="small" style={{ color: theme.text }}>Primeira corrida no app</T></View> : null}
                  {ride.quiet ? <View style={s.tagPill}><Icon name="volume-mute-outline" size={14} color={theme.muted} /><T v="small" style={{ color: theme.text }}>Prefere viagem tranquila</T></View> : null}
                </View>
              ) : null}
              {ride.notes ? <T v="small">Recado: {ride.notes}</T> : null}
              <View style={s.pay}>
                <Icon name="cash-outline" size={18} color={theme.gold} />
                <T v="small" style={{ color: theme.text, flex: 1 }}>
                  Receber {formatBRL(ride.total_cents)} no fim · {ridePaymentLabel(ride.payment_method, "moto")}
                  {ride.change_for_cents ? ` · troco para ${formatBRL(ride.change_for_cents)}` : ""}
                  {ride.moto_pix_key ? `. Sua chave: ${ride.moto_pix_key}` : ""}
                </T>
              </View>
              {step < 2 ? <T v="small">Leve o capacete do passageiro. Só um passageiro por vez. Espera grátis de {ride.wait_free_minutes} min.</T> : null}
            </View>
          </FadeIn>
        )}

        {step === 1 && ride.status === "a_caminho" ? (
          <Card style={{ gap: 10 }}>
            <T v="title">PIN do passageiro</T>
            <T v="muted">Peça para o passageiro mostrar o PIN no app. Se não bater, não é o passageiro certo.</T>
            <Pressable onPress={() => pinRef.current?.focus()} style={s.codeRow} accessibilityLabel="Digitar PIN">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={[s.codeBox, pin.length === i && s.codeBoxOn, pin[i] != null && s.codeBoxFilled]}><T v="h1">{pin[i] ?? ""}</T></View>
              ))}
            </Pressable>
            <TextInput ref={pinRef} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad"
              maxLength={4} style={s.hiddenInput} accessibilityLabel="PIN do passageiro" autoFocus />
          </Card>
        ) : null}

        {ride.sos_at ? (
          <Card style={{ gap: 6 }}><T v="title" style={{ color: theme.danger }}>Emergência avisada à central</T><T v="muted">Em perigo, ligue 190.</T>
            <Button label="Ligar 190" kind="secondary" onPress={() => void Linking.openURL("tel:190")} /></Card>
        ) : null}

        {sos && !ride.sos_at ? (
          <Card style={{ gap: 8, borderWidth: 1.5, borderColor: theme.danger }}>
            <T v="title" style={{ color: theme.danger }}>Avisar a central de uma emergência?</T>
            <T v="muted">A central da cidade vê a sua corrida na hora e liga para você. Em perigo, ligue 190 primeiro.</T>
            <Button label="Sim, avisar a central" busy={busy} onPress={() => void run(() => supabase.rpc("ride_sos", { ride: ride.id })).then(() => setSos(false))} />
            <Button label="Ligar 190" kind="secondary" onPress={() => void Linking.openURL("tel:190")} />
            <Pressable style={s.link} onPress={() => setSos(false)} accessibilityRole="button"><T v="small">Foi sem querer</T></Pressable>
          </Card>
        ) : null}

        {problem && step < 2 ? (
          <Card style={{ gap: 8 }}>
            <T v="title">O que aconteceu?</T>
            {MOTO_PROBLEMS.map((p) => (
              <Pressable key={p.key} style={s.problem} disabled={busy} accessibilityRole="button"
                onPress={() => void run(() => supabase.rpc("partner_ride_problem", { ride: ride.id, kind: p.key }))}>
                <T v="title" style={{ fontSize: font.md }}>{p.title}</T>
                <T v="small">{p.hint}</T>
              </Pressable>
            ))}
          </Card>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>

      {ride.status === "a_caminho" || ride.status === "em_viagem" ? (
        <View style={{ gap: 8 }}>
          <Button label={stopIdx != null ? `Passei na parada ${stopIdx + 1}` : MOTO_STEPS[step]!.button} onPress={() => void act()} busy={busy} />
          <View style={s.row}>
            {step < 2 ? <Pressable style={s.link} onPress={() => setProblem((v) => !v)} accessibilityRole="button"><T v="small">Tive um imprevisto</T></Pressable> : null}
            {!ride.sos_at ? (
              <Pressable style={[s.link, { marginLeft: "auto" }]} accessibilityRole="button" accessibilityLabel="Emergência"
                onPress={() => setSos(true)}>
                <Icon name="alert-circle" size={18} color={theme.danger} /><T v="title" style={{ color: theme.danger, fontSize: font.md }}>Emergência</T>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, paddingBottom: 12, gap: 10 },
  now: { backgroundColor: theme.surface, borderRadius: radius.xl, padding: 16, gap: 12, borderWidth: 1.5, borderColor: theme.accent },
  nowHead: { flexDirection: "row", gap: 14, alignItems: "center" },
  nowIcon: { width: 52, height: 52, borderRadius: radius.lg, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  navBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, borderRadius: radius.md, backgroundColor: theme.surface2 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  chatBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: theme.surface2 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagPill: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: theme.surface2 },
  pay: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12 },
  codeRow: { flexDirection: "row", gap: 10, justifyContent: "center" },
  codeBox: { width: 62, height: 72, borderRadius: radius.lg, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "transparent" },
  codeBoxOn: { borderColor: theme.accent },
  codeBoxFilled: { borderColor: theme.green },
  hiddenInput: { position: "absolute", opacity: 0, width: 1, height: 1 },
  problem: { backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12, gap: 2 },
  link: { flexDirection: "row", gap: 6, minHeight: 44, alignItems: "center", justifyContent: "center" },
  earned: { alignItems: "center", gap: 4, backgroundColor: theme.greenBg, borderRadius: radius.xl, paddingVertical: 16, paddingHorizontal: 28, marginTop: 6 },
});

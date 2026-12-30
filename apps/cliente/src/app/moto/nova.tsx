// Pedir mototáxi (como o 99Moto e o Uber Moto): de onde e para onde, preço fechado antes de pedir,
// para mim ou para outra pessoa, pagamento direto ao piloto e as regras de segurança à vista.
import { formatBRL, normalizeContactPhone, parseBRLOrNull, type RidePayment } from "@app/shared";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AddressPick } from "../../components/address-pick";
import { RequireLogin } from "../../components/require-login";
import { SchedulePicker } from "../../components/schedule-picker";
import { StopsPicker } from "../../components/stops-picker";
import { ServiceOff, useRideServices } from "../../components/ride-services";
import { Button, Field, Icon, ScreenHeader, T } from "../../components/ui";
import { ADDRESS_SELECT, fetchRidePlaces, getChosenAddress, type Address } from "../../lib/address";
import { useCity } from "../../lib/city";
import { supabase } from "../../lib/supabase";
import { theme, font, radius } from "../../theme";

type Quote = { price_cents: number; km: number; minutes: number; surcharge_bp: number; prior_fee_cents?: number; flat?: boolean; stops_cents?: number; stop_count?: number; stop_cents?: number; pix_direto_ok?: boolean };

const SAFETY = [
  "Um passageiro por vez, sempre de capacete (o piloto leva um para você).",
  "Confira a placa e a foto antes de subir. Mostre o PIN só para o piloto certo.",
  "Na viagem, compartilhe o trajeto e use o botão de emergência se precisar.",
];

function NovaCorrida() {
  const { city } = useCity();
  const services = useRideServices(city?.id);
  const moto = services.moto;
  const off = services.loaded && !moto?.enabled;
  // Pede a cotação de novo quando o preço mudou no servidor (chuva, noite) ou o serviço pausou/voltou
  const [quoteTick, setQuoteTick] = useState(0);
  const svcState = `${moto?.enabled ?? false}|${moto?.paused ?? false}`;
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [forOther, setForOther] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [payment, setPayment] = useState<RidePayment>("dinheiro");
  const [change, setChange] = useState("");
  const [women, setWomen] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [when, setWhen] = useState<string | null>(null);
  const [stops, setStops] = useState<string[]>([]);
  // Pedir de novo: vem de uma corrida antiga com os mesmos endereços
  const { repetir } = useLocalSearchParams<{ repetir?: string }>();
  useEffect(() => {
    if (!repetir) return;
    let active = true;
    void supabase.rpc("ride_repeat", { ride: repetir }).then(({ data }) => {
      const d = (data ?? {}) as { from_address?: string | null; to_address?: string | null; payment_method?: RidePayment };
      if (!active) return;
      if (d.from_address) setFrom(d.from_address);
      if (d.to_address) setTo(d.to_address);
      if (d.payment_method) setPayment(d.payment_method);
    });
    return () => { active = false; };
  }, [repetir]);
  const [quoted, setQuoted] = useState<{ key: string; quote: Quote | null; error: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!city) return;
    let active = true;
    void Promise.all([
      supabase.from("addresses").select(ADDRESS_SELECT).eq("city_id", city.id).order("created_at", { ascending: false }),
      getChosenAddress(city.id),
      fetchRidePlaces(city.id),
    ]).then(([{ data }, chosen, places]) => {
      if (!active) return;
      const list = (data as Address[] | null) ?? [];
      setAddresses([...list, ...places]);
      setFrom((f) => f ?? list.find((a) => a.id === chosen)?.id ?? list[list.length - 1]?.id ?? null);
    });
    return () => { active = false; };
  }, [city]));

  // Lugar marcado na hora: entra na lista (sem repetir) e já fica escolhido
  const addPlace = (a: Address, choose: (id: string) => void) => {
    setAddresses((l) => [...(l ?? []).filter((x) => !x.one_off), a, ...(l ?? []).filter((x) => x.one_off && x.id !== a.id)]);
    choose(a.id);
  };
  async function forget(id: string) {
    const { error: err } = await supabase.rpc("ride_place_forget", { place: id });
    if (err) return setError(err.message);
    setAddresses((l) => (l ?? []).filter((x) => x.id !== id));
    setFrom((f) => (f === id ? null : f));
    setTo((t) => (t === id ? null : t));
    setStops((x) => x.filter((y) => y !== id));
  }

  const key = `${from}|${to}|${stops.join(",")}`;
  useEffect(() => {
    if (!from || !to || off) return;
    let active = true;
    void supabase.rpc("ride_quote", { kind: "moto", from_address: from, to_address: to, stops: stops.length ? stops : undefined }).then(({ data, error: err }) => {
      if (active) setQuoted({ key, quote: err ? null : (data as unknown as Quote), error: err?.message ?? null });
    });
    return () => { active = false; };
  }, [from, to, key, stops, svcState, quoteTick, off]);
  const quote = quoted?.key === key ? quoted.quote : null;
  const quoteError = quoted?.key === key ? quoted.error : null;
  // Pix direto só aparece com entregador online que tenha chave (agendado: decide na hora da corrida)
  const pixOk = !!when || quote?.pix_direto_ok !== false;
  const pay: RidePayment = pixOk ? payment : "dinheiro";
  // Enquanto a pessoa digita ("50,") o valor ainda não fecha: não pode derrubar a tela.
  const changeCents = change.trim() ? parseBRLOrNull(change) : null;

  // Mudou alguma resposta: a mensagem da tentativa anterior já não vale
  const answers = JSON.stringify([from, to, forOther, name, phone, change, payment, when, stops]);
  const [answered, setAnswered] = useState(answers);
  if (answered !== answers) { setAnswered(answers); setError(null); }

  async function send() {
    setError(null);
    if (!quote || !from || !to) return setError("Escolha de onde e para onde");
    if (pay === "dinheiro" && change.trim() && changeCents === null) return setError("Troco em reais, por exemplo 50,00");
    const normalized = forOther ? normalizeContactPhone(phone) : null;
    if (forOther && name.trim().length < 2) return setError("Informe o nome de quem vai viajar");
    if (forOther && !normalized) return setError("Informe o celular de quem vai viajar, com DDD");
    setBusy(true);
    if (when && !stops.length) {
      const { error: err } = await supabase.rpc("ride_schedule", {
        kind: "moto", scheduled_for: when,
        args: {
          from_address: from, to_address: to, payment_method: pay,
          change_for_cents: pay === "dinheiro" && changeCents ? changeCents : null, notes: notes.trim() || null,
          passenger_name: forOther ? name.trim() : null, passenger_phone: forOther ? normalized : null, women_only: women, quiet,
        },
      });
      setBusy(false);
      if (err) return setError(err.message);
      return router.replace("/agendadas");
    }
    const { data, error: err } = await supabase.rpc("moto_request", {
      from_address: from, to_address: to, payment_method: pay, expected_price_cents: quote.price_cents,
      change_for_cents: pay === "dinheiro" && changeCents ? changeCents : undefined, notes: notes.trim() || undefined,
      passenger_name: forOther ? name.trim() : undefined, passenger_phone: forOther ? normalized ?? undefined : undefined,
      women_only: women,
      quiet,
      stops: stops.length ? stops : undefined,
    });
    setBusy(false);
    if (err) {
      setQuoteTick((t) => t + 1);
      return setError(err.message);
    }
    router.replace({ pathname: "/encomenda/[id]", params: { id: data as string } });
  }

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScreenHeader title="Mototáxi" subtitle="Um piloto da cidade leva você" />
      {off ? <ServiceOff title="Mototáxi desligado na cidade" text="Se você já pediu uma corrida, ela continua normalmente em Pedidos." /> : (
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!off && moto?.paused ? <View style={s.warn}><Icon name="pause-circle-outline" color={theme.accentText} /><T v="small" style={{ flex: 1 }}>{moto.pause_note ?? "Mototáxi pausado agora. Tente daqui a pouco."}</T></View> : null}

        <AddressPick title="Buscar em" list={addresses} value={from} other={to} onChange={setFrom}
          placeKind="embarque" onPlace={(a) => addPlace(a, setFrom)} onForget={(id) => void forget(id)} />
        <AddressPick title="Levar para" list={addresses} value={to} other={from} onChange={setTo}
          placeKind="destino" onPlace={(a) => addPlace(a, setTo)} onForget={(id) => void forget(id)} />
        <Pressable onPress={() => router.push("/enderecos")} accessibilityRole="link" style={s.link}>
          <Icon name="add-circle-outline" size={18} color={theme.accentText} />
          <T v="accent">Salvar um endereço de sempre</T>
        </Pressable>

        <StopsPicker list={addresses} from={from} to={to} stops={stops} onChange={setStops} stopCents={quote?.stop_cents} />

        {stops.length ? <T v="small">Com paradas, a corrida sai agora.</T> : <SchedulePicker value={when} onChange={setWhen} noun="o piloto" />}

        <View style={s.card}>
          <T v="title">Quem vai viajar</T>
          <View style={s.segment}>
            {([[false, "Eu"], [true, "Outra pessoa"]] as const).map(([k, label]) => (
              <Pressable key={label} style={[s.segBtn, forOther === k && s.segOn]} onPress={() => setForOther(k)} accessibilityRole="button" accessibilityState={{ selected: forOther === k }}>
                <T v="title" style={{ color: forOther === k ? theme.onColor : theme.text, fontSize: font.md }}>{label}</T>
              </Pressable>
            ))}
          </View>
          {forOther ? (
            <>
              <Field label="Nome" value={name} onChange={setName} placeholder="Nome de quem vai viajar" maxLength={60} />
              <Field label="Celular" value={phone} onChange={setPhone} placeholder="(62) 99999-0000" keyboard="numeric" maxLength={16} />
              <T v="small">Mandamos para essa pessoa o PIN e o nome do piloto.</T>
            </>
          ) : null}
          <Field label="Recado para o piloto (opcional)" value={notes} onChange={setNotes} placeholder="Ex.: estou no portão azul" maxLength={200} />
          <Pressable style={s.rules} onPress={() => setQuiet((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: quiet }}>
            <View style={[s.check, quiet && s.checkOn]}>{quiet ? <Icon name="checkmark" size={14} color={theme.onColor} /> : null}</View>
            <T v="small" style={{ flex: 1, color: theme.text }}>Viagem tranquila (prefiro conversar pouco)</T>
          </Pressable>
          {moto?.women_option ? (
            <Pressable style={s.rules} onPress={() => setWomen((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: women }}>
              <View style={[s.check, women && s.checkOn]}>{women ? <Icon name="checkmark" size={14} color={theme.onColor} /> : null}</View>
              <T v="small" style={{ flex: 1, color: theme.text }}>Prefiro piloto mulher (pode demorar mais)</T>
            </Pressable>
          ) : null}
        </View>

        <View style={s.card}>
          <T v="title">Pagamento direto ao piloto</T>
          {([["dinheiro", "Dinheiro", "cash-outline"], ["pix_direto", "Pix na chave do piloto", "qr-code-outline"]] as const).filter(([k]) => k !== "pix_direto" || pixOk).map(([k, label, icon]) => (
            <Pressable key={k} style={[s.option, pay === k && s.optionOn]} onPress={() => setPayment(k)} accessibilityRole="radio" accessibilityState={{ checked: pay === k }}>
              <View style={[s.radio, pay === k && s.radioOn]} />
              <Icon name={icon} size={18} />
              <T v="title" style={{ fontSize: font.md, flex: 1 }}>{label}</T>
            </Pressable>
          ))}
          {!pixOk ? <T v="small">Pix direto volta quando houver piloto online com chave Pix.</T> : null}
          {pay === "dinheiro" ? <Field label="Troco para (opcional)" value={change} onChange={setChange} placeholder="0,00" keyboard="numeric" /> : null}
        </View>

        <View style={[s.card, { gap: 6 }]}>
          <View style={s.link}><Icon name="shield-checkmark-outline" size={18} color={theme.accentText} /><T v="title">Sua segurança</T></View>
          {SAFETY.map((x) => <T key={x} v="small">• {x}</T>)}
          <Pressable style={s.link} onPress={() => router.push("/seguranca")} accessibilityRole="link">
            <Icon name="people-outline" size={18} color={theme.accentText} /><T v="title" style={{ fontSize: font.md, color: theme.accentText }}>Contatos de confiança</T>
          </Pressable>
        </View>
      </ScrollView>
      )}

      {off ? null : <SafeAreaView edges={["bottom"]} style={s.bottom}>
        {!off && quoteError && quoteError !== error ? <T v="small" style={{ color: theme.danger }}>{quoteError}</T> : null}
        {!off && error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
        {quote && !off ? <T v="small">{quote.km.toLocaleString("pt-BR")} km · uns {quote.minutes} min{quote.flat ? " · preço único da cidade" : ""}{quote.surcharge_bp > 0 ? ` · inclui acréscimo de ${quote.surcharge_bp / 100}%` : ""}</T> : null}
        {quote && !off && quote.stops_cents ? <T v="small">Inclui {quote.stop_count} parada{quote.stop_count === 1 ? "" : "s"} ({formatBRL(quote.stops_cents)} + km a mais)</T> : null}
        {quote && !off && quote.prior_fee_cents ? <T v="small">Mais {formatBRL(quote.prior_fee_cents)} da taxa de um cancelamento anterior, que vai para quem estava indo.</T> : null}
        <Button label={off ? "Mototáxi desligado agora" : moto?.paused ? "Mototáxi pausado agora" : quote ? (when && !stops.length ? `Agendar · cerca de ${formatBRL(quote.price_cents + (quote.prior_fee_cents ?? 0))}` : `Pedir mototáxi · ${formatBRL(quote.price_cents + (quote.prior_fee_cents ?? 0))}`) : quoteError ? "Confira os endereços" : from && to ? "Calculando o preço…" : from ? "Escolha para onde ir" : "Escolha de onde e para onde"}
          onPress={() => void send()} disabled={!quote || moto?.paused || off} busy={busy} />
      </SafeAreaView>}
    </SafeAreaView>
  );
}

export default function Tela() {
  return <RequireLogin next="/moto/nova"><NovaCorrida /></RequireLogin>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 24 },
  warn: { flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: theme.warnSoft, borderRadius: radius.md, padding: 12 },
  segment: { flexDirection: "row", gap: 8 },
  segBtn: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: radius.md, backgroundColor: theme.soft },
  segOn: { backgroundColor: theme.inverse },
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: theme.line },
  option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.soft },
  optionOn: { backgroundColor: theme.tint, borderWidth: 1.5, borderColor: theme.accent },
  radio: { width: 20, height: 20, borderRadius: radius.pill, borderWidth: 2, borderColor: theme.control },
  radioOn: { borderColor: theme.accent, borderWidth: 6 },
  link: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40 },
  rules: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  check: { width: 24, height: 24, borderRadius: radius.xs, borderWidth: 2, borderColor: theme.control, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  bottom: { padding: 16, gap: 8, backgroundColor: theme.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
});

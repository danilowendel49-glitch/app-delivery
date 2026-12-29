import { formatCep, lookupCep, matchNeighborhood, sameCity } from "@app/shared";
import * as Location from "expo-location";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Field, Icon, T, ScreenHeader } from "../components/ui";
import { RequireLogin } from "../components/require-login";
import { PinMap, mapsConfigured } from "../components/pin-map";
import { ADDRESS_SELECT, addressLine, addressTitle, addressPoint, clearChosenAddress, getChosenAddress, setChosenAddress, type Address } from "../lib/address";
import { distanceText, LOOSE_GPS_M, metersBetween, type LatLng } from "../lib/geo";
import { guessAddress, type Guess } from "../lib/geocode";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { goBack } from "../lib/nav";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

type Neighborhood = { id: string; name: string; delivery_fee_cents: number };
const LABELS = ["Casa", "Trabalho", "Outro"];

/** Endereços da cidade atual: escolher um ou cadastrar novo. */
export default function EnderecosProtected() {
  const { gerenciar } = useLocalSearchParams<{ gerenciar?: string }>();
  return <RequireLogin next="/enderecos"><Enderecos manage={gerenciar === "1"} /></RequireLogin>;
}

/** `manage`: aberta pelo Perfil. Tocar num endereço só marca qual vale e a tela continua aberta. */
function Enderecos({ manage }: { manage: boolean }) {
  const { city } = useCity();
  const { session } = useSession();
  const [list, setList] = useState<Address[] | null>(null);
  const [hoods, setHoods] = useState<Neighborhood[]>([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Address | null>(null);
  const [version, setVersion] = useState(0);
  // Endereço que vale para a próxima entrega (sem escolha, vale o mais novo)
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    if (!city || !session) return;
    let active = true;
    Promise.all([
      supabase.from("addresses").select(ADDRESS_SELECT).eq("city_id", city.id).order("created_at", { ascending: false }),
      supabase.from("neighborhoods").select("id, name, delivery_fee_cents").eq("city_id", city.id).order("name"),
      getChosenAddress(city.id),
    ]).then(([a, n, saved]) => {
      if (!active) return;
      const mine = (a.data as Address[] | null) ?? [];
      setChosen(mine.find((x) => x.id === saved)?.id ?? mine[0]?.id ?? null);
      setList((a.data as Address[] | null) ?? []);
      setHoods(n.data ?? []);
      if ((a.data ?? []).length === 0) setAdding(true);
    });
    return () => {
      active = false;
    };
  }, [city, session, version]);

  const choose = async (id: string) => {
    if (city) await setChosenAddress(city.id, id);
    setChosen(id);
    if (!manage) goBack();
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScreenHeader title={manage ? "Meus endereços" : "Endereço de entrega"} subtitle={`Só aparecem endereços de ${city?.name ?? "sua cidade"}.`} close={!manage} fallback={manage ? "/perfil" : "/"} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {!adding && !editing && (list ?? []).length > 1 ? <T v="muted">Toque no endereço que vale para a próxima entrega.</T> : null}
        {/* durante o cadastro de um novo, a lista sai da frente para o mapa caber na tela */}
        {(list ?? []).filter((a) => !adding && (!editing || editing.id === a.id)).map((a) => editing?.id === a.id ? (
          <AddressForm key={a.id} hoods={hoods} initial={a}
            onSaved={() => { setEditing(null); setVersion((v) => v + 1); }}
            onCancel={() => setEditing(null)}
            onDeleted={() => { setEditing(null); setVersion((v) => v + 1); }} />
        ) : (
          <View key={a.id} style={[s.card, chosen === a.id && s.cardOn]}>
            <Pressable style={s.cardMain} onPress={() => choose(a.id)} accessibilityRole="radio" accessibilityState={{ selected: chosen === a.id }} accessibilityLabel={`Entregar em ${addressTitle(a)}`}>
              <Icon name={a.label === "Trabalho" ? "briefcase-outline" : a.label === "Casa" ? "home-outline" : "location-outline"} color={theme.accent} />
              <View style={{ flex: 1 }}>
                <T v="title">{addressTitle(a)}</T>
                {chosen === a.id ? <View style={s.pinRow}><Icon name="checkmark-circle" size={16} color={theme.success} /><T v="small" style={{ color: theme.success }}>Entregar aqui</T></View> : null}
                <T v="muted">{addressLine(a)}</T>
                {a.complement || a.reference ? <T v="small">{[a.complement, a.reference].filter(Boolean).join(" · ")}</T> : null}
                {!a.reference ? <T v="small" style={{ color: theme.accentText }}>Sem ponto de referência. Toque no lápis para completar.</T> : null}
                {a.lat != null ? <T v="small" style={{ color: theme.success }}>Ponto marcado no mapa</T>
                  : <T v="small" style={{ color: theme.accentText }}>Sem ponto no mapa. Toque no lápis para marcar.</T>}
              </View>
            </Pressable>
            <Pressable onPress={() => { setAdding(false); setEditing(a); }} accessibilityRole="button" accessibilityLabel={`Editar ${addressTitle(a)}`} hitSlop={10} style={s.edit}>
              <Icon name="create-outline" size={20} color={theme.muted} />
            </Pressable>
          </View>
        ))}
        {adding ? (
          <AddressForm hoods={hoods} onSaved={(id) => { setAdding(false); setVersion((v) => v + 1); void choose(id); }}
            onCancel={(list ?? []).length ? () => setAdding(false) : undefined} />
        ) : editing ? null : (
          <Button secondary label="+ Novo endereço" onPress={() => setAdding(true)} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function AddressForm({ hoods, initial, onSaved, onCancel, onDeleted }: {
  hoods: Neighborhood[]; initial?: Address; onSaved: (id: string) => void; onCancel?: () => void; onDeleted?: () => void;
}) {
  const { city } = useCity();
  const { session } = useSession();
  const [hood, setHood] = useState<string | null>(initial?.neighborhood_id ?? null);
  const [street, setStreet] = useState(initial?.street ?? "");
  const [number, setNumber] = useState(initial?.number ?? "");
  const [complement, setComplement] = useState(initial?.complement ?? "");
  const [reference, setReference] = useState(initial?.reference ?? "");
  const startLabel = initial ? (initial.label ?? "Casa") : "Casa";
  const [label, setLabel] = useState(LABELS.includes(startLabel) && startLabel !== "Outro" ? startLabel : "Outro");
  const [nickname, setNickname] = useState(LABELS.includes(startLabel) ? "" : startLabel);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // ponto confirmado: o que vai ser salvo (só troca quando o cliente confirma de novo no mapa)
  const saved = initial ? addressPoint(initial) : null;
  const [point, setPoint] = useState<LatLng | null>(saved);
  const [pointChanged, setPointChanged] = useState(false);
  const [pinSource, setPinSource] = useState<"gps" | "mapa" | null>(initial?.pin_source ?? null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [mapOk, setMapOk] = useState(mapsConfigured());
  // novo endereço começa pelo mapa; editar começa pelos dados
  const [step, setStep] = useState<"mapa" | "dados">(!initial && mapsConfigured() ? "mapa" : "dados");
  const [gpsMsg, setGpsMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cep, setCep] = useState("");
  const [cepMsg, setCepMsg] = useState<string | null>(null);
  const [hoodHint, setHoodHint] = useState<string | null>(null);

  // CEP: com 8 números, busca e preenche rua e bairro
  const onCep = async (v: string) => {
    const f = formatCep(v);
    setCep(f);
    setCepMsg(null);
    if (f.length !== 9 || !city) return;
    setCepMsg("Procurando o CEP…");
    try {
      const a = await lookupCep(f);
      if (!a) return setCepMsg("CEP não encontrado. Preencha o endereço abaixo.");
      if (!sameCity(a.city, city.name)) return setCepMsg(`Este CEP é de ${a.city}-${a.state}. O app está em ${city.name}: confira o CEP ou troque a cidade.`);
      if (a.street) setStreet(a.street);
      const h = a.neighborhood ? matchNeighborhood(a.neighborhood, hoods) : null;
      if (h) setHood(h.id);
      setCepMsg(!a.street && !a.neighborhood ? `Este CEP vale para ${a.city} toda. Escolha o bairro e digite a rua.`
        : h ? "Endereço preenchido. Confira o número e o complemento."
          : `Rua preenchida. Bairro "${a.neighborhood}" não está na lista de entrega: escolha o mais perto.`);
    } catch {
      setCepMsg("Não deu para consultar o CEP agora. Preencha o endereço abaixo.");
    }
  };

  // Sem mapa (sem chave ou sem internet): pega só o GPS, como antes
  const useGpsOnly = async () => {
    setGpsMsg("Buscando sua localização…");
    const r = await currentPosition();
    if ("error" in r) { setGpsMsg(r.error); return; }
    setPoint(r.point); setPointChanged(true); setPinSource("gps"); setAccuracy(r.accuracy);
    setGpsMsg(r.accuracy != null && r.accuracy > LOOSE_GPS_M
      ? `Local marcado, com margem de uns ${distanceText(r.accuracy)}. Capriche no ponto de referência.`
      : "Local marcado. O entregador vai direto ao ponto.");
  };

  // Confirmou o ponto no mapa: guarda e preenche o que der a partir dele (sem apagar o que o cliente já digitou)
  const onConfirmPin = (c: PinChoice) => {
    setPoint(c.point); setPointChanged(true); setPinSource(c.source); setAccuracy(c.accuracy);
    if (c.guess?.street && !street.trim()) setStreet(c.guess.street);
    if (c.guess?.number && !number.trim()) setNumber(c.guess.number);
    if (c.hoodId && !hood) {
      setHood(c.hoodId);
      setHoodHint(`Bairro escolhido pelo mapa: ${hoods.find((h) => h.id === c.hoodId)?.name ?? ""}. Confira.`);
    }
    setStep("dados");
  };

  // Mudou algum campo: o aviso da tentativa anterior já não vale
  const answers = [hood, street, number, reference, label, nickname, point?.lat, point?.lng].join("|");
  const [answered, setAnswered] = useState(answers);
  if (answered !== answers) { setAnswered(answers); setError(null); }

  const save = async () => {
    if (!city || !session) return;
    if (!hood) { setError("Escolha o bairro"); return; }
    if (street.trim().length < 3) { setError("Informe a rua"); return; }
    if (reference.trim().length < 3) { setError("Escreva um ponto de referência. Ex.: casa verde ao lado da padaria"); return; }
    const finalLabel = label === "Outro" ? nickname.trim().slice(0, 30) || "Outro" : label;
    setBusy(true);
    setError(null);
    const fields = {
      neighborhood_id: hood, street: street.trim(), number: number.trim() || null, complement: complement.trim() || null,
      reference: reference.trim(), label: finalLabel,
      // só troca o ponto marcado quando o cliente marcou de novo
      ...(point && pointChanged ? {
        location: `SRID=4326;POINT(${point.lng} ${point.lat})`, pin_source: pinSource,
        pin_accuracy_m: accuracy != null ? Math.round(accuracy) : null,
      } : null),
    };
    const { data, error: e } = initial
      ? await supabase.from("addresses").update(fields).eq("id", initial.id).select("id").single()
      : await supabase.from("addresses").insert({ profile_id: session.user.id, city_id: city.id, ...fields }).select("id").single();
    setBusy(false);
    if (e || !data) { setError(e?.message.includes("fora da cidade") ? "O ponto marcado fica fora da cidade. Toque em Ajustar no mapa." : "Não deu para salvar. Tente de novo."); return; }
    onSaved(data.id);
  };

  const remove = async () => {
    if (!initial || !city) return;
    setBusy(true);
    const { error: e } = await supabase.from("addresses").delete().eq("id", initial.id);
    setBusy(false);
    if (e) { setError("Não deu para apagar. Tente de novo."); return; }
    if ((await getChosenAddress(city.id)) === initial.id) await clearChosenAddress(city.id);
    onDeleted?.();
  };

  if (step === "mapa") {
    return (
      <PinPicker start={point} onConfirm={onConfirmPin} onSkip={() => setStep("dados")}
        onUnavailable={() => { setMapOk(false); setStep("dados"); }} onCancel={initial ? () => setStep("dados") : onCancel} />
    );
  }

  return (
    <View style={s.form}>
      <T v="title">{initial ? "Editar endereço" : `Novo endereço em ${city?.name ?? ""}`}</T>
      {mapOk ? (
        point ? (
          <View style={{ gap: 8 }}>
            <PinMap center={point} pin={point} height={140} label="Ponto da entrega no mapa" onUnavailable={() => setMapOk(false)} />
            <View style={s.pinRow}>
              <Icon name="checkmark-circle" size={18} color={theme.success} />
              <T v="small" style={{ flex: 1 }}>Ponto marcado no mapa. O entregador vai direto até ele.</T>
              <Pressable onPress={() => setStep("mapa")} accessibilityRole="button" hitSlop={8}><T v="accent">Ajustar no mapa</T></Pressable>
            </View>
          </View>
        ) : (
          <Pressable style={s.markCta} onPress={() => setStep("mapa")} accessibilityRole="button">
            <Icon name="location" color={theme.accent} />
            <View style={{ flex: 1 }}>
              <T v="title">Marcar no mapa onde é a entrega</T>
              <T v="small">Sem o ponto, o entregador procura pela rua e pela referência.</T>
            </View>
            <Icon name="chevron-forward" color={theme.muted} />
          </Pressable>
        )
      ) : (
        <>
          <Pressable style={s.gps} onPress={useGpsOnly} accessibilityRole="button">
            <Icon name="locate" color={theme.accent} />
            <T v="accent">{point ? "Marcar de novo onde estou agora" : "Usar minha localização atual"}</T>
          </Pressable>
          {gpsMsg ? <T v="small">{gpsMsg}</T> : null}
        </>
      )}
      <Field label="CEP (opcional)" value={cep} onChange={(v) => void onCep(v)} placeholder="75280-000" keyboard="numeric" maxLength={9} />
      {cepMsg ? <T v="small">{cepMsg}</T> : null}

      <T v="muted">Bairro</T>
      <View style={s.chips}>
        {hoods.map((h) => (
          <Pressable key={h.id} onPress={() => { setHood(h.id); setHoodHint(null); }} style={[s.chip, hood === h.id && s.chipOn]} accessibilityRole="radio"
            accessibilityState={{ selected: hood === h.id }}>
            <T v="body" style={hood === h.id ? { color: theme.onColor } : undefined}>{h.name}</T>
          </Pressable>
        ))}
      </View>
      {hoodHint ? <T v="small">{hoodHint}</T> : null}
      <Field label="Rua" value={street} onChange={setStreet} placeholder="Ex.: Av. 7 de Setembro" />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Field label="Número" value={number} onChange={setNumber} placeholder="46" style={{ flex: 1 }} keyboard="numeric" />
        <Field label="Complemento" value={complement} onChange={setComplement} placeholder="Casa 2" style={{ flex: 2 }} />
      </View>
      <Field label="Ponto de referência (obrigatório)" value={reference} onChange={setReference} placeholder="Ex.: casa verde ao lado da padaria" maxLength={120} />
      <T v="small">Ajuda o entregador a achar sua casa quando a rua não tem número ou placa.</T>
      <T v="muted">Apelido do endereço</T>
      <View style={s.chips}>
        {LABELS.map((l) => (
          <Pressable key={l} onPress={() => setLabel(l)} style={[s.chip, label === l && s.chipOn]}>
            <T v="body" style={label === l ? { color: theme.onColor } : undefined}>{l}</T>
          </Pressable>
        ))}
      </View>
      {label === "Outro" ? <Field label="Como você chama este lugar?" value={nickname} onChange={setNickname} placeholder="Ex.: Casa da vó, Fazenda, Loja" maxLength={30} /> : null}
      {error ? <T v="accent">{error}</T> : null}
      <Button label={initial ? "Salvar mudanças" : "Salvar endereço"} onPress={save} busy={busy} />
      {onCancel ? <Button secondary label="Cancelar" onPress={onCancel} /> : null}
      {initial && !confirmDelete ? (
        <Pressable onPress={() => setConfirmDelete(true)} accessibilityRole="button" style={s.remove}><T v="body" style={{ color: theme.danger }}>Apagar este endereço</T></Pressable>
      ) : null}
      {initial && confirmDelete ? (
        <View style={{ gap: 8 }}>
          <T v="small">Apagar este endereço? Os pedidos já feitos continuam com o endereço que você usou na hora.</T>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button secondary label="Não" onPress={() => setConfirmDelete(false)} style={{ flex: 1 }} />
            <Button label="Apagar" onPress={() => void remove()} busy={busy} style={{ flex: 1, backgroundColor: theme.dangerStrong }} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

type PinChoice = { point: LatLng; source: "gps" | "mapa"; accuracy: number | null; guess: Guess | null; hoodId: string | null };

/** Localização do celular, com a margem de erro do GPS. */
async function currentPosition(): Promise<{ point: LatLng; accuracy: number | null } | { error: string }> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return { error: "Sem permissão de localização. Arraste o mapa até o lugar da entrega." };
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { point: { lat: pos.coords.latitude, lng: pos.coords.longitude }, accuracy: pos.coords.accuracy ?? null };
  } catch {
    return { error: "Não deu para pegar a localização agora. Arraste o mapa até o lugar da entrega." };
  }
}

/** Passo 1 do endereço novo: o cliente arrasta o mapa até o pino ficar na porta da entrega. */
function PinPicker({ start, onConfirm, onSkip, onUnavailable, onCancel }: {
  start: LatLng | null; onConfirm: (c: PinChoice) => void; onSkip: () => void; onUnavailable: () => void; onCancel?: () => void;
}) {
  const { city } = useCity();
  const [center, setCenter] = useState<LatLng | null>(start);
  const [here, setHere] = useState<LatLng | null>(start);
  const [gps, setGps] = useState<{ point: LatLng; accuracy: number | null } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [guess, setGuess] = useState<Guess | null>(null);
  const [hoodId, setHoodId] = useState<string | null>(null);
  const [outside, setOutside] = useState(false);
  const [checking, setChecking] = useState(false);
  const [locating, setLocating] = useState(false);

  const locate = async () => {
    setLocating(true);
    setMsg("Buscando sua localização…");
    const r = await currentPosition();
    setLocating(false);
    if ("error" in r) { setMsg(r.error); return; }
    setGps(r);
    setCenter(r.point);
    setMsg(r.accuracy != null && r.accuracy > LOOSE_GPS_M
      ? `O GPS acertou com margem de uns ${distanceText(r.accuracy)}. Arraste o mapa até o pino ficar na porta certa.`
      : "Achamos você. Se não for aqui a entrega, arraste o mapa.");
  };

  // abre no ponto salvo, na localização (se já tem permissão) ou no centro da cidade
  useEffect(() => {
    if (start || !city) return;
    let active = true;
    void (async () => {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      if (perm?.status === "granted") { if (active) void locate(); return; }
      const { data } = await supabase.rpc("city_center_point", { city: city.id });
      const c = data as { lat?: number; lng?: number } | null;
      if (active) {
        setCenter(c?.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : { lat: -16.68, lng: -49.25 });
        setMsg("Toque em Usar minha localização ou arraste o mapa até o lugar da entrega.");
      }
    })();
    return () => { active = false; };
  }, [city, start]);

  // a cada parada do mapa: confere se está na cidade, sugere rua e bairro
  useEffect(() => {
    if (!here || !city) return;
    let active = true;
    const t = setTimeout(async () => {
      const [inCity, hoodAt, g] = await Promise.all([
        supabase.rpc("check_pin", { city: city.id, lat: here.lat, lng: here.lng }),
        supabase.rpc("neighborhood_at", { city: city.id, lat: here.lat, lng: here.lng }),
        guessAddress(here),
      ]);
      if (!active) return;
      setOutside(inCity.data === false);
      setHoodId((hoodAt.data as string | null) ?? null);
      setGuess(g);
      setChecking(false);
    }, 450);
    return () => { active = false; clearTimeout(t); };
  }, [here, city]);

  const onMove = (c: LatLng) => { setHere(c); setChecking(true); };
  const moved = gps && here ? metersBetween(gps.point, here) : null;
  const near = guess?.street ? `${guess.street}${guess.number ? `, ${guess.number}` : ""}` : null;

  return (
    <View style={s.form}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <T v="title">Onde é a entrega?</T>
          <T v="small">Arraste o mapa até o pino ficar na porta. O entregador vai direto a esse ponto.</T>
        </View>
      </View>
      {center ? (
        <PinMap center={center} onMove={onMove} extra={gps?.point ?? null} height={300} label="Mapa para marcar o ponto da entrega" onUnavailable={onUnavailable} />
      ) : (
        <View style={[s.mapLoading]}><T v="small">Abrindo o mapa…</T></View>
      )}
      <Pressable style={s.locate} onPress={() => void locate()} accessibilityRole="button" disabled={locating}>
        <Icon name="locate" color={theme.accent} />
        <T v="accent">{locating ? "Buscando…" : "Usar minha localização"}</T>
      </Pressable>
      {msg ? <T v="small">{msg}</T> : null}
      {outside ? (
        <View style={s.warn}><Icon name="alert-circle" size={18} color={theme.danger} /><T v="small" style={{ flex: 1, color: theme.danger }}>Este ponto fica fora de {city?.name}. Arraste o mapa até o lugar da entrega ou troque a cidade.</T></View>
      ) : here ? (
        <View style={s.pinRow}>
          <Icon name="location-outline" size={18} color={theme.muted} />
          <T v="small" style={{ flex: 1 }}>{checking ? "Conferindo o ponto…" : near ? `Perto de ${near}` : "Ponto escolhido no mapa"}</T>
        </View>
      ) : null}
      <Button label="Confirmar este ponto" disabled={!here || outside || checking}
        onPress={() => here && onConfirm({
          point: here,
          // mexeu mais de 15 m depois do GPS: o cliente escolheu no mapa
          source: moved != null && moved <= 15 ? "gps" : "mapa",
          accuracy: moved != null && moved <= 15 ? gps?.accuracy ?? null : null,
          guess, hoodId,
        })} />
      <Pressable onPress={onSkip} accessibilityRole="button" style={s.remove}><T v="small">Não consigo marcar no mapa: preencher só o endereço</T></Pressable>
      {onCancel ? <Button secondary label="Cancelar" onPress={onCancel} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  card: { flexDirection: "row", alignItems: "center", backgroundColor: theme.surface, borderRadius: radius.lg, borderWidth: 1.5, borderColor: theme.surface },
  cardOn: { borderColor: theme.accent },
  cardMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  edit: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  remove: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  form: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10 },
  gps: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  locate: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44, borderRadius: radius.md, backgroundColor: theme.tint },
  pinRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  markCta: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: radius.md, borderWidth: 1.5, borderColor: theme.accent, backgroundColor: theme.tint },
  warn: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: radius.md, backgroundColor: theme.dangerSoft },
  mapLoading: { height: 300, borderRadius: radius.lg, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: theme.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.surface },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
});

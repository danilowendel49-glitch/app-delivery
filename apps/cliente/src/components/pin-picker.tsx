// Marcar um ponto no mapa: usado no endereço de entrega e no lugar de uma corrida de mototáxi.
// Confere se o ponto está na cidade e sugere rua e bairro a cada parada do mapa.
import * as Location from "expo-location";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useCity } from "../lib/city";
import { distanceText, LOOSE_GPS_M, metersBetween, type LatLng } from "../lib/geo";
import { findPlace, guessAddress, type Guess } from "../lib/geocode";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { PinMap } from "./pin-map";
import { Button, Field, Icon, T } from "./ui";

export type PinChoice = { point: LatLng; source: "gps" | "mapa"; accuracy: number | null; guess: Guess | null; hoodId: string | null;
  /** O que a pessoa escreveu na busca, quando o pino ficou no lugar achado */
  typed: string | null };

/** Localização do celular, com a margem de erro do GPS. */
export async function currentPosition(): Promise<{ point: LatLng; accuracy: number | null } | { error: string }> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return { error: "Sem permissão de localização. Arraste o mapa até o lugar." };
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { point: { lat: pos.coords.latitude, lng: pos.coords.longitude }, accuracy: pos.coords.accuracy ?? null };
  } catch {
    return { error: "Não deu para pegar a localização agora. Arraste o mapa até o lugar." };
  }
}

/** Textos do endereço de entrega (padrão) e do lugar de uma corrida. */
export type PinTexts = { title: string; help: string; start: string; found: string; outside: string; confirm: string; skip: string; map: string };
const DELIVERY: PinTexts = {
  title: "Onde é a entrega?", help: "Arraste o mapa até o pino ficar na porta. O entregador vai direto a esse ponto.",
  start: "Toque em Usar minha localização ou arraste o mapa até o lugar da entrega.",
  found: "Achamos você. Se não for aqui a entrega, arraste o mapa.", outside: "Arraste o mapa até o lugar da entrega ou troque a cidade.",
  confirm: "Confirmar este ponto", skip: "Não consigo marcar no mapa: preencher só o endereço", map: "Mapa para marcar o ponto da entrega",
};

/** Escolher um ponto: a pessoa arrasta o mapa até o pino ficar no lugar (ou escreve o lugar, com `search`). */
export function PinPicker({ start, onConfirm, onSkip, onUnavailable, onCancel, texts = DELIVERY, search, locateAtStart = true, plain, busy }: {
  start: LatLng | null; onConfirm: (c: PinChoice) => void; onSkip: () => void; onUnavailable: () => void; onCancel?: () => void;
  texts?: PinTexts;
  /** Campo para escrever a rua ou o nome do lugar e o mapa ir até lá. */
  search?: { label: string; placeholder: string };
  /** Abrir já na localização do celular (não serve para o destino: a pessoa ainda não está lá). */
  locateAtStart?: boolean;
  /** Sem o cartão em volta: já está dentro de um. */
  plain?: boolean;
  busy?: boolean;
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
  const [text, setText] = useState("");
  const [finding, setFinding] = useState(false);
  const [hit, setHit] = useState<{ text: string; point: LatLng } | null>(null);

  const find = async () => {
    const q = text.trim();
    if (q.length < 3 || !city) { setMsg("Escreva a rua e o número ou o nome do lugar."); return; }
    setFinding(true);
    setMsg("Procurando…");
    const p = await findPlace(q, city.name, city.state);
    const ok = p ? (await supabase.rpc("check_pin", { city: city.id, lat: p.lat, lng: p.lng })).data !== false : false;
    setFinding(false);
    if (!p || !ok) { setMsg(`Não achamos "${q}" em ${city.name}. Arraste o mapa até o lugar.`); return; }
    setHit({ text: q, point: p });
    setCenter(p);
    onMove(p);
    setMsg("Achamos. Confira o pino e arraste o mapa se precisar.");
  };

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
      : texts.found);
  };

  // abre no ponto salvo, na localização (se já tem permissão) ou no centro da cidade
  useEffect(() => {
    if (start || !city) return;
    let active = true;
    void (async () => {
      const perm = locateAtStart ? await Location.getForegroundPermissionsAsync().catch(() => null) : null;
      if (perm?.status === "granted") { if (active) void locate(); return; }
      const { data } = await supabase.rpc("city_center_point", { city: city.id });
      const c = data as { lat?: number; lng?: number } | null;
      if (active) {
        setCenter(c?.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : { lat: -16.68, lng: -49.25 });
        setMsg(texts.start);
      }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    <View style={plain ? { gap: 10 } : s.form}>
      <View>
        <T v="title">{texts.title}</T>
        <T v="small">{texts.help}</T>
      </View>
      {search ? (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
          <Field label={search.label} value={text} onChange={setText} placeholder={search.placeholder} maxLength={100} style={{ flex: 1 }} onSubmit={() => void find()} />
          <Button secondary label="Procurar" onPress={() => void find()} busy={finding} style={{ minHeight: 46 }} />
        </View>
      ) : null}
      {center ? (
        <PinMap center={center} onMove={onMove} extra={gps?.point ?? null} height={300} label={texts.map} onUnavailable={onUnavailable} />
      ) : (
        <View style={[s.mapLoading]}><T v="small">Abrindo o mapa…</T></View>
      )}
      <Pressable style={s.locate} onPress={() => void locate()} accessibilityRole="button" disabled={locating}>
        <Icon name="locate" color={theme.accent} />
        <T v="accent">{locating ? "Buscando…" : "Usar minha localização"}</T>
      </Pressable>
      {msg ? <T v="small">{msg}</T> : null}
      {outside ? (
        <View style={s.warn}><Icon name="alert-circle" size={18} color={theme.danger} /><T v="small" style={{ flex: 1, color: theme.danger }}>Este ponto fica fora de {city?.name}. {texts.outside}</T></View>
      ) : here ? (
        <View style={s.pinRow}>
          <Icon name="location-outline" size={18} color={theme.muted} />
          <T v="small" style={{ flex: 1 }}>{checking ? "Conferindo o ponto…" : near ? `Perto de ${near}` : "Ponto escolhido no mapa"}</T>
        </View>
      ) : null}
      <Button label={texts.confirm} disabled={!here || outside || checking || finding} busy={busy}
        onPress={() => here && onConfirm({
          point: here,
          // mexeu mais de 15 m depois do GPS: o cliente escolheu no mapa
          source: moved != null && moved <= 15 ? "gps" : "mapa",
          accuracy: moved != null && moved <= 15 ? gps?.accuracy ?? null : null,
          guess, hoodId,
          // escreveu o lugar e o pino ficou perto do que foi achado: vale o nome que a pessoa deu
          typed: hit && metersBetween(hit.point, here) <= 150 ? hit.text : null,
        })} />
      <Pressable onPress={onSkip} accessibilityRole="button" style={s.remove}><T v="small">{texts.skip}</T></Pressable>
      {onCancel ? <Button secondary label="Cancelar" onPress={onCancel} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  form: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10 },
  locate: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44, borderRadius: radius.md, backgroundColor: theme.tint },
  pinRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  warn: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: radius.md, backgroundColor: theme.dangerSoft },
  mapLoading: { height: 300, borderRadius: radius.lg, backgroundColor: theme.soft, alignItems: "center", justifyContent: "center" },
  remove: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});

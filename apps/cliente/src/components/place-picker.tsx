// Lugar de uma corrida escrito ou marcado na hora, sem cadastrar endereço. Com mapa: escreve ou arrasta o pino.
// Sem mapa (sem chave ou sem internet): escreve o lugar e escolhe o bairro, e a distância sai pelo meio do bairro.
import { ridePlaceFields } from "@app/shared";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { Address } from "../lib/address";
import { useCity } from "../lib/city";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { mapsConfigured } from "./pin-map";
import { PinPicker, type PinChoice, type PinTexts } from "./pin-picker";
import { Button, Field, T } from "./ui";

const TEXTS: Record<"embarque" | "destino", PinTexts> = {
  destino: {
    title: "Para onde você vai?", help: "Escreva o lugar ou arraste o mapa até o pino ficar nele.",
    start: "O pino do meio marca o destino.", found: "Achamos você. Arraste o mapa até o destino.",
    outside: "Arraste o mapa até um lugar da cidade.", confirm: "Ir para este ponto", skip: "Prefiro escrever e escolher o bairro",
    map: "Mapa para marcar o destino",
  },
  embarque: {
    title: "Onde o piloto busca você?", help: "Use sua localização, escreva o lugar ou arraste o mapa.",
    start: "Toque em Usar minha localização ou arraste o mapa até você.", found: "Achamos você. Se não for aqui, arraste o mapa.",
    outside: "Arraste o mapa até um lugar da cidade.", confirm: "Embarcar neste ponto", skip: "Prefiro escrever e escolher o bairro",
    map: "Mapa para marcar o ponto de embarque",
  },
};

export function PlacePicker({ kind, onDone, onCancel }: { kind: "embarque" | "destino"; onDone: (a: Address) => void; onCancel: () => void }) {
  const { city } = useCity();
  const [typing, setTyping] = useState(!mapsConfigured());
  const [hoods, setHoods] = useState<{ id: string; name: string }[] | null>(null);
  const [hood, setHood] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!typing || !city) return;
    let active = true;
    void supabase.from("neighborhoods").select("id, name").eq("city_id", city.id).order("name").then(({ data }) => { if (active) setHoods(data ?? []); });
    return () => { active = false; };
  }, [typing, city]);

  async function save(args: { street: string; label?: string; lat?: number; lng?: number; neighborhood?: string; pin_source?: string }) {
    if (!city) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc("ride_place", { city: city.id, ...args });
    setBusy(false);
    if (err || !data) return setError(err?.message ?? "Não deu para usar este lugar. Tente de novo.");
    onDone(data as unknown as Address);
  }
  const confirmPin = (c: PinChoice) => {
    const f = ridePlaceFields(c.typed, c.guess?.street ?? null);
    void save({ street: f.street, label: f.label ?? undefined, lat: c.point.lat, lng: c.point.lng, neighborhood: c.hoodId ?? undefined, pin_source: c.source });
  };
  const confirmText = () => {
    if (text.trim().length < 3) return setError("Escreva a rua ou o nome do lugar");
    if (!hood) return setError("Escolha o bairro");
    const f = ridePlaceFields(text, null);
    void save({ street: f.street, label: f.label ?? undefined, neighborhood: hood });
  };

  return (
    <View style={s.box}>
      {typing ? (
        <>
          <T v="title">{TEXTS[kind].title}</T>
          <Field label="Rua e número ou nome do lugar" value={text} onChange={(v) => { setText(v); setError(null); }} placeholder="Ex.: Rua 15, 200 ou Rodoviária" maxLength={100} />
          <T v="muted">Bairro</T>
          <View style={s.chips}>
            {(hoods ?? []).map((h) => (
              <Pressable key={h.id} onPress={() => { setHood(h.id); setError(null); }} style={[s.chip, hood === h.id && s.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: hood === h.id }}>
                <T v="body" style={hood === h.id ? { color: theme.onColor } : undefined}>{h.name}</T>
              </Pressable>
            ))}
          </View>
          <T v="small">Sem o ponto no mapa, a distância e o preço são calculados até o meio do bairro.</T>
          <Button label="Usar este lugar" onPress={confirmText} busy={busy} />
          <Button secondary label="Cancelar" onPress={onCancel} />
        </>
      ) : (
        <PinPicker plain start={null} texts={TEXTS[kind]} locateAtStart={kind === "embarque"} busy={busy}
          search={{ label: "Rua e número ou nome do lugar", placeholder: "Ex.: Rua 15, 200" }}
          onConfirm={confirmPin} onSkip={() => setTyping(true)} onUnavailable={() => setTyping(true)} onCancel={onCancel} />
      )}
      {error ? <T v="small" style={{ color: theme.danger }}>{error}</T> : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { gap: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: theme.border, borderRadius: radius.pill, paddingHorizontal: 14, minHeight: 40, justifyContent: "center", backgroundColor: theme.surface },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
});

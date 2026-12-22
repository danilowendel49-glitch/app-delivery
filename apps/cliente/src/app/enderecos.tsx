import { formatCep, lookupCep, matchNeighborhood, sameCity } from "@app/shared";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Field, Icon, T } from "../components/ui";
import { ADDRESS_SELECT, addressLine, setChosenAddress, type Address } from "../lib/address";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Neighborhood = { id: string; name: string; delivery_fee_cents: number };
const LABELS = ["Casa", "Trabalho", "Outro"];

/** Endereços da cidade atual: escolher um ou cadastrar novo. */
export default function Enderecos() {
  const { city } = useCity();
  const { session } = useSession();
  const [list, setList] = useState<Address[] | null>(null);
  const [hoods, setHoods] = useState<Neighborhood[]>([]);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!city || !session) return;
    let active = true;
    Promise.all([
      supabase.from("addresses").select(ADDRESS_SELECT).eq("city_id", city.id).order("created_at", { ascending: false }),
      supabase.from("neighborhoods").select("id, name, delivery_fee_cents").eq("city_id", city.id).order("name"),
    ]).then(([a, n]) => {
      if (!active) return;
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
    router.back();
  };

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} accessibilityLabel="Fechar"><Icon name="close" /></Pressable>
        <View style={{ flex: 1 }}>
          <T v="h2">Endereço de entrega</T>
          <T v="small">Só aparecem endereços de {city?.name ?? "sua cidade"}.</T>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {(list ?? []).map((a) => (
          <Pressable key={a.id} style={s.card} onPress={() => choose(a.id)} accessibilityRole="button">
            <Icon name={a.label === "Trabalho" ? "briefcase-outline" : "home-outline"} color={theme.accent} />
            <View style={{ flex: 1 }}>
              <T v="title">{a.label ?? "Endereço"}</T>
              <T v="muted">{addressLine(a)}</T>
              {a.complement || a.reference ? <T v="small">{[a.complement, a.reference].filter(Boolean).join(" · ")}</T> : null}
            </View>
            <Icon name="chevron-forward" size={18} color={theme.muted} />
          </Pressable>
        ))}
        {adding ? (
          <NewAddress hoods={hoods} onSaved={(id) => { setAdding(false); setVersion((v) => v + 1); void choose(id); }} />
        ) : (
          <Button secondary label="+ Novo endereço" onPress={() => setAdding(true)} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function NewAddress({ hoods, onSaved }: { hoods: Neighborhood[]; onSaved: (id: string) => void }) {
  const { city } = useCity();
  const { session } = useSession();
  const [hood, setHood] = useState<string | null>(null);
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [reference, setReference] = useState("");
  const [label, setLabel] = useState("Casa");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsMsg, setGpsMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cep, setCep] = useState("");
  const [cepMsg, setCepMsg] = useState<string | null>(null);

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

  const useGps = async () => {
    setGpsMsg("Buscando sua localização…");
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { setGpsMsg("Sem permissão de localização. Preencha o endereço abaixo."); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      setGpsMsg("Local marcado. O entregador vai direto ao ponto.");
    } catch {
      setGpsMsg("Não deu para pegar a localização agora. Preencha o endereço abaixo.");
    }
  };

  const save = async () => {
    if (!city || !session) return;
    if (!hood) { setError("Escolha o bairro"); return; }
    if (street.trim().length < 3) { setError("Informe a rua"); return; }
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.from("addresses").insert({
      profile_id: session.user.id, city_id: city.id, neighborhood_id: hood,
      street: street.trim(), number: number.trim() || null, complement: complement.trim() || null,
      reference: reference.trim() || null, label,
      location: point ? `SRID=4326;POINT(${point.lng} ${point.lat})` : null,
    }).select("id").single();
    setBusy(false);
    if (e || !data) { setError("Não deu para salvar. Tente de novo."); return; }
    onSaved(data.id);
  };

  return (
    <View style={s.form}>
      <T v="title">Novo endereço em {city?.name}</T>
      <Pressable style={s.gps} onPress={useGps} accessibilityRole="button">
        <Icon name="locate" color={theme.accent} />
        <T v="accent">Usar minha localização atual</T>
      </Pressable>
      {gpsMsg ? <T v="small">{gpsMsg}</T> : null}
      <Field label="CEP (opcional)" value={cep} onChange={(v) => void onCep(v)} placeholder="75280-000" keyboard="numeric" maxLength={9} />
      {cepMsg ? <T v="small">{cepMsg}</T> : null}

      <T v="muted">Bairro</T>
      <View style={s.chips}>
        {hoods.map((h) => (
          <Pressable key={h.id} onPress={() => setHood(h.id)} style={[s.chip, hood === h.id && s.chipOn]} accessibilityRole="radio"
            accessibilityState={{ selected: hood === h.id }}>
            <T v="body" style={hood === h.id ? { color: "#fff" } : undefined}>{h.name}</T>
          </Pressable>
        ))}
      </View>
      <Field label="Rua" value={street} onChange={setStreet} placeholder="Ex.: Av. 7 de Setembro" />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Field label="Número" value={number} onChange={setNumber} placeholder="46" style={{ flex: 1 }} keyboard="numeric" />
        <Field label="Complemento" value={complement} onChange={setComplement} placeholder="Casa 2" style={{ flex: 2 }} />
      </View>
      <Field label="Ponto de referência" value={reference} onChange={setReference} placeholder="Perto do estádio" />
      <View style={s.chips}>
        {LABELS.map((l) => (
          <Pressable key={l} onPress={() => setLabel(l)} style={[s.chip, label === l && s.chipOn]}>
            <T v="body" style={label === l ? { color: "#fff" } : undefined}>{l}</T>
          </Pressable>
        ))}
      </View>
      {error ? <T v="accent">{error}</T> : null}
      <Button label="Salvar endereço" onPress={save} busy={busy} />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.surface },
  card: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface, borderRadius: 16, padding: 14 },
  form: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 10 },
  gps: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.surface },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
});

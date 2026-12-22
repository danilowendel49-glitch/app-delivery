import { formatCep, lookupCep, matchNeighborhood, sameCity } from "@app/shared";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Field, Icon, T } from "../components/ui";
import { ADDRESS_SELECT, addressLine, clearChosenAddress, getChosenAddress, setChosenAddress, type Address } from "../lib/address";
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
  const [editing, setEditing] = useState<Address | null>(null);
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
        {(list ?? []).map((a) => editing?.id === a.id ? (
          <AddressForm key={a.id} hoods={hoods} initial={a}
            onSaved={() => { setEditing(null); setVersion((v) => v + 1); }}
            onCancel={() => setEditing(null)}
            onDeleted={() => { setEditing(null); setVersion((v) => v + 1); }} />
        ) : (
          <View key={a.id} style={s.card}>
            <Pressable style={s.cardMain} onPress={() => choose(a.id)} accessibilityRole="button" accessibilityLabel={`Entregar em ${a.label ?? "Endereço"}`}>
              <Icon name={a.label === "Trabalho" ? "briefcase-outline" : a.label === "Casa" ? "home-outline" : "location-outline"} color={theme.accent} />
              <View style={{ flex: 1 }}>
                <T v="title">{a.label ?? "Endereço"}</T>
                <T v="muted">{addressLine(a)}</T>
                {a.complement || a.reference ? <T v="small">{[a.complement, a.reference].filter(Boolean).join(" · ")}</T> : null}
                {!a.reference ? <T v="small" style={{ color: theme.accent }}>Sem ponto de referência. Toque no lápis para completar.</T> : null}
              </View>
            </Pressable>
            <Pressable onPress={() => { setAdding(false); setEditing(a); }} accessibilityRole="button" accessibilityLabel={`Editar ${a.label ?? "endereço"}`} hitSlop={10} style={s.edit}>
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
    if (reference.trim().length < 3) { setError("Escreva um ponto de referência. Ex.: casa verde ao lado da padaria"); return; }
    const finalLabel = label === "Outro" ? nickname.trim().slice(0, 30) || "Outro" : label;
    setBusy(true);
    setError(null);
    const fields = {
      neighborhood_id: hood, street: street.trim(), number: number.trim() || null, complement: complement.trim() || null,
      reference: reference.trim(), label: finalLabel,
      // só troca o ponto marcado quando o cliente marcou de novo
      ...(point ? { location: `SRID=4326;POINT(${point.lng} ${point.lat})` } : null),
    };
    const { data, error: e } = initial
      ? await supabase.from("addresses").update(fields).eq("id", initial.id).select("id").single()
      : await supabase.from("addresses").insert({ profile_id: session.user.id, city_id: city.id, ...fields }).select("id").single();
    setBusy(false);
    if (e || !data) { setError("Não deu para salvar. Tente de novo."); return; }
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

  return (
    <View style={s.form}>
      <T v="title">{initial ? "Editar endereço" : `Novo endereço em ${city?.name ?? ""}`}</T>
      <Pressable style={s.gps} onPress={useGps} accessibilityRole="button">
        <Icon name="locate" color={theme.accent} />
        <T v="accent">{initial ? "Marcar de novo onde estou agora" : "Usar minha localização atual"}</T>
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
      <Field label="Ponto de referência (obrigatório)" value={reference} onChange={setReference} placeholder="Ex.: casa verde ao lado da padaria" maxLength={120} />
      <T v="small">Ajuda o entregador a achar sua casa quando a rua não tem número ou placa.</T>
      <T v="muted">Apelido do endereço</T>
      <View style={s.chips}>
        {LABELS.map((l) => (
          <Pressable key={l} onPress={() => setLabel(l)} style={[s.chip, label === l && s.chipOn]}>
            <T v="body" style={label === l ? { color: "#fff" } : undefined}>{l}</T>
          </Pressable>
        ))}
      </View>
      {label === "Outro" ? <Field label="Como você chama este lugar?" value={nickname} onChange={setNickname} placeholder="Ex.: Casa da vó, Fazenda, Loja" maxLength={30} /> : null}
      {error ? <T v="accent">{error}</T> : null}
      <Button label={initial ? "Salvar mudanças" : "Salvar endereço"} onPress={save} busy={busy} />
      {onCancel ? <Button secondary label="Cancelar" onPress={onCancel} /> : null}
      {initial && !confirmDelete ? (
        <Pressable onPress={() => setConfirmDelete(true)} accessibilityRole="button" style={s.remove}><T v="body" style={{ color: "#D92D20" }}>Apagar este endereço</T></Pressable>
      ) : null}
      {initial && confirmDelete ? (
        <View style={{ gap: 8 }}>
          <T v="small">Apagar este endereço? Os pedidos já feitos continuam com o endereço que você usou na hora.</T>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button secondary label="Não" onPress={() => setConfirmDelete(false)} style={{ flex: 1 }} />
            <Button label="Apagar" onPress={() => void remove()} busy={busy} style={{ flex: 1, backgroundColor: "#D92D20" }} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.surface },
  card: { flexDirection: "row", alignItems: "center", backgroundColor: theme.surface, borderRadius: 16 },
  cardMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  edit: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  remove: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  form: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 10 },
  gps: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.surface },
  chipOn: { backgroundColor: theme.inverse, borderColor: theme.inverse },
});

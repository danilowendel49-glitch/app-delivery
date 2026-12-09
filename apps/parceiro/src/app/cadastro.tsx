// Cadastro do entregador: dados, veículo, chave Pix e fotos dos documentos.
// As fotos vão para um local privado (só a pessoa e a central da cidade veem). Depois fica "em análise".
import { isValidCPF, maskCPF, onlyDigits } from "@app/shared";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { usePartner } from "../lib/partner";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Vehicle = "moto" | "carro" | "bicicleta";
type DocKey = "cnh" | "selfie" | "veiculo";
type City = { id: string; name: string; state: string };
type Photo = { uri: string; mime: string };

const VEHICLES: { id: Vehicle; label: string; icon: "bicycle" | "car-sport-outline" | "speedometer-outline" }[] = [
  { id: "moto", label: "Moto", icon: "speedometer-outline" },
  { id: "carro", label: "Carro", icon: "car-sport-outline" },
  { id: "bicicleta", label: "Bicicleta", icon: "bicycle" },
];
const DOCS: { key: DocKey; label: string; hint: string; camera: "front" | "back" }[] = [
  { key: "cnh", label: "Documento com foto", hint: "CNH (moto ou carro) ou RG (bicicleta)", camera: "back" },
  { key: "selfie", label: "Selfie", hint: "Seu rosto, sem boné nem óculos escuros", camera: "front" },
  { key: "veiculo", label: "Foto do veículo", hint: "Com a placa aparecendo", camera: "back" },
];

/** Marca de tempo no nome do arquivo: reenviar não reaproveita foto velha em cache. */
const fileStamp = () => Date.now().toString(36);

export default function Cadastro() {
  const { session } = useSession();
  const { home, name, refresh } = usePartner();
  const uid = session?.user.id ?? null;
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCity] = useState<string | null>(null);
  const [fullName, setFullName] = useState(name ?? "");
  const [cpf, setCpf] = useState("");
  const [vehicle, setVehicle] = useState<Vehicle>((home?.vehicle as Vehicle) ?? "moto");
  const [model, setModel] = useState("");
  const [plate, setPlate] = useState("");
  const [pix, setPix] = useState("");
  const [photos, setPhotos] = useState<Partial<Record<DocKey, Photo>>>({});
  const [contract, setContract] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void supabase.rpc("active_cities").then(({ data }) => {
      const list = (data ?? []) as City[];
      setCities(list);
      if (list.length === 1) setCity(list[0]!.id);
    });
  }, []);

  const needed = DOCS.filter((d) => d.key !== "veiculo" || vehicle !== "bicicleta");

  async function pick(doc: (typeof DOCS)[number], fromCamera: boolean) {
    setError(null);
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.5, exif: false,
      cameraType: doc.camera === "front" ? ImagePicker.CameraType.front : ImagePicker.CameraType.back };
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) { setError("Permita o uso da câmera para tirar a foto"); return; }
    }
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    const asset = res.canceled ? null : res.assets[0];
    if (asset) setPhotos((p) => ({ ...p, [doc.key]: { uri: asset.uri, mime: asset.mimeType ?? "image/jpeg" } }));
  }

  function check(): string | null {
    if (!city) return "Escolha a sua cidade";
    if (fullName.trim().split(/\s+/).length < 2) return "Informe o nome completo";
    if (!isValidCPF(cpf)) return "CPF inválido";
    if (vehicle !== "bicicleta" && plate.trim().length < 7) return "Informe a placa do veículo";
    if (!pix.trim()) return "Informe a chave Pix para receber";
    if (needed.some((d) => !photos[d.key])) return "Envie as fotos dos documentos";
    if (!contract) return "É preciso aceitar o contrato de parceiro";
    return null;
  }

  async function send() {
    const problem = check();
    if (problem || !uid) { setError(problem ?? "Entre com seu telefone primeiro"); return; }
    setBusy(true);
    setError(null);
    try {
      const documents: Record<string, string> = {};
      const stamp = fileStamp();
      for (const d of needed) {
        const photo = photos[d.key]!;
        const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
        const path = `${uid}/${d.key}-${stamp}.${ext}`;
        const body = await (await fetch(photo.uri)).arrayBuffer();
        const { error: up } = await supabase.storage.from("partner-docs").upload(path, body, { contentType: photo.mime, upsert: true });
        if (up) throw new Error("Não conseguimos enviar as fotos. Confira a internet e tente de novo.");
        documents[d.key] = path;
      }
      const { error: err } = await supabase.rpc("partner_sign_up", {
        city: city!, full_name: fullName.trim(), cpf: onlyDigits(cpf), vehicle, vehicle_model: model.trim(),
        plate: vehicle === "bicicleta" ? "" : plate.trim(), pix_key: pix.trim(), documents, accept_contract: contract,
      });
      if (err) throw err;
      await refresh();
      if (router.canGoBack()) router.back(); else router.replace("/");
    } catch (e) {
      setError(friendly(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          <View style={s.header}>
            <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()} hitSlop={12}>
              <Icon name="chevron-back" />
            </Pressable>
            <T v="h1">Quero ser entregador</T>
          </View>
          <T v="muted">Preencha seus dados e envie as fotos. A central da sua cidade confere e libera seu acesso.</T>

          <Card style={{ gap: 10 }}>
            <T v="title">Cidade</T>
            <View style={s.row}>
              {cities.map((c) => (
                <Chip key={c.id} label={`${c.name}-${c.state}`} on={city === c.id} onPress={() => setCity(c.id)} />
              ))}
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <T v="title">Seus dados</T>
            <Field label="Nome completo" value={fullName} onChange={setFullName} autoComplete="name" />
            <Field label="CPF" value={cpf} onChange={(v) => setCpf(maskCPF(v))} keyboard="number-pad" placeholder="000.000.000-00" />
            <Field label="Chave Pix (para receber toda segunda)" value={pix} onChange={setPix} placeholder="CPF, celular, e-mail ou chave aleatória" />
          </Card>

          <Card style={{ gap: 10 }}>
            <T v="title">Veículo</T>
            <View style={s.row}>
              {VEHICLES.map((v) => (
                <Chip key={v.id} label={v.label} icon={v.icon} on={vehicle === v.id} onPress={() => setVehicle(v.id)} />
              ))}
            </View>
            <Field label="Modelo" value={model} onChange={setModel} placeholder={vehicle === "bicicleta" ? "Opcional" : "Ex.: Honda CG 160"} />
            {vehicle !== "bicicleta" ? (
              <Field label="Placa" value={plate} onChange={(v) => setPlate(v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7))} placeholder="ABC1D23" />
            ) : null}
          </Card>

          <Card style={{ gap: 12 }}>
            <T v="title">Fotos</T>
            {needed.map((d) => {
              const photo = photos[d.key];
              return (
                <View key={d.key} style={s.doc}>
                  {photo ? <Image source={{ uri: photo.uri }} style={s.thumb} accessibilityLabel={`Foto: ${d.label}`} />
                    : <View style={[s.thumb, s.empty]}><Icon name="camera-outline" color={theme.muted} /></View>}
                  <View style={{ flex: 1, gap: 6 }}>
                    <T v="title" style={{ fontSize: 14 }}>{d.label}{photo ? " ✓" : ""}</T>
                    <T v="small">{d.hint}</T>
                    <View style={s.row}>
                      {Platform.OS !== "web" ? <Chip label="Tirar foto" icon="camera-outline" onPress={() => pick(d, true)} /> : null}
                      <Chip label={photo ? "Trocar" : Platform.OS === "web" ? "Escolher foto" : "Da galeria"} icon="image-outline" onPress={() => pick(d, false)} />
                    </View>
                  </View>
                </View>
              );
            })}
          </Card>

          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: contract }} onPress={() => { setContract(!contract); setError(null); }} style={s.contract}>
            <View style={[s.box, contract && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
              {contract ? <Icon name="checkmark" size={16} color="#fff" /> : null}
            </View>
            <T v="muted" style={{ flex: 1 }}>
              Li e aceito o contrato de parceiro: sou autônomo, escolho quando ficar online e recebo por entrega toda segunda-feira.
            </T>
          </Pressable>

          <ErrorText>{error}</ErrorText>
          <Button label="Enviar cadastro" onPress={send} busy={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, value, onChange, placeholder, keyboard, autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string;
  keyboard?: "number-pad" | "default"; autoComplete?: "name";
}) {
  return (
    <View style={{ gap: 6 }}>
      <T v="small">{label}</T>
      <TextInput style={s.input} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.muted}
        keyboardType={keyboard ?? "default"} autoComplete={autoComplete} accessibilityLabel={label} />
    </View>
  );
}

function Chip({ label, on, onPress, icon }: { label: string; on?: boolean; onPress: () => void; icon?: React.ComponentProps<typeof Icon>["name"] }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} onPress={onPress}
      style={[s.chip, on && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
      {icon ? <Icon name={icon} size={16} color={on ? "#fff" : theme.text} /> : null}
      <T v="title" style={{ fontSize: 13, color: on ? "#fff" : theme.text }}>{label}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, minHeight: 40 },
  input: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 16, color: theme.text, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 },
  doc: { flexDirection: "row", gap: 12, alignItems: "center" },
  thumb: { width: 72, height: 72, borderRadius: 12, backgroundColor: theme.surface2 },
  empty: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: theme.border },
  contract: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: theme.border, alignItems: "center", justifyContent: "center", marginTop: 2 },
});

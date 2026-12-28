// Cadastro do mototaxista: o que a lei pede (21 anos, CNH A há 2 anos com EAR, curso), a moto, o capacete do passageiro
// e as fotos dos documentos. Quem já é entregador não repete nome, CPF e Pix. A central da cidade confere e libera.
import { isValidCPF, maskCPF, maskDateBR, MOTO_PILOT_DOCS, MOTO_PILOT_RULES, onlyDigits, parseDateBR, yearsSince } from "@app/shared";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, T } from "../components/ui";
import { BackHeader } from "../components/form";
import { friendly } from "../lib/errors";
import { usePartner } from "../lib/partner";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, font, fonts, radius } from "../theme";

type City = { id: string; name: string; state: string };
type Photo = { uri: string; mime: string };
type DocKey = (typeof MOTO_PILOT_DOCS)[number]["key"];
const CATEGORIES = ["A", "AB", "AC", "AD", "AE"] as const;

export default function CadastroMoto() {
  const { session } = useSession();
  const { home, name, refresh } = usePartner();
  const uid = session?.user.id ?? null;
  const isPartner = !!home;
  const [mine, setMine] = useState<{ city_id?: string; plate?: string | null } | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCity] = useState<string | null>(null);
  const [motoOn, setMotoOn] = useState<boolean | null>(null);
  const [fullName, setFullName] = useState(name ?? "");
  const [cpf, setCpf] = useState("");
  const [pix, setPix] = useState("");
  const [birth, setBirth] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("A");
  const [cnhSince, setCnhSince] = useState("");
  const [ear, setEar] = useState(false);
  const [course, setCourse] = useState(false);
  const [helmet, setHelmet] = useState(false);
  const [woman, setWoman] = useState(false);
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [plate, setPlate] = useState("");
  const [photos, setPhotos] = useState<Partial<Record<DocKey, Photo>>>({});
  const [contract, setContract] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void supabase.rpc("partner_modes").then(({ data }) => {
      const m = (data ?? null) as { city_id?: string; plate?: string | null } | null;
      setMine(m);
      if (m?.plate) setPlate(m.plate);
    });
    void supabase.rpc("active_cities").then(({ data }) => {
      const list = (data ?? []) as City[];
      setCities(list);
      if (list.length === 1) setCity(list[0]!.id);
    });
  }, []);
  const chosenCity = isPartner ? mine?.city_id ?? null : city;
  useEffect(() => {
    if (!chosenCity) return;
    let alive = true;
    void supabase.rpc("ride_services", { city: chosenCity }).then(({ data }) => {
      if (alive) setMotoOn(!!(data as { moto?: unknown } | null)?.moto);
    });
    return () => { alive = false; };
  }, [chosenCity]);

  async function pick(key: DocKey, fromCamera: boolean) {
    setError(null);
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.5, exif: false,
      cameraType: key === "selfie" ? ImagePicker.CameraType.front : ImagePicker.CameraType.back };
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) { setError("Permita o uso da câmera para tirar a foto"); return; }
    }
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    const asset = res.canceled ? null : res.assets[0];
    if (asset) setPhotos((p) => ({ ...p, [key]: { uri: asset.uri, mime: asset.mimeType ?? "image/jpeg" } }));
  }

  function check(): string | null {
    if (!chosenCity) return "Escolha a sua cidade";
    if (!isPartner) {
      if (fullName.trim().split(/\s+/).length < 2) return "Informe o nome completo";
      if (!isValidCPF(cpf)) return "CPF inválido";
      if (!pix.trim()) return "Informe a chave Pix para receber";
    }
    const b = parseDateBR(birth);
    if (!b) return "Informe a data de nascimento, por exemplo 12/05/1990";
    if (yearsSince(b) < MOTO_PILOT_RULES.minAge) return "Para ser mototaxista é preciso ter 21 anos ou mais";
    const c = parseDateBR(cnhSince);
    if (!c) return "Informe a data da 1ª habilitação na categoria A";
    if (yearsSince(c) < MOTO_PILOT_RULES.minCnhYears) return "É preciso ter a CNH categoria A há pelo menos 2 anos";
    if (!ear) return "A CNH precisa ter a observação EAR (exerce atividade remunerada)";
    if (!course) return "É preciso ter o curso de mototaxista (Contran)";
    if (!helmet) return "É preciso ter um capacete para o passageiro";
    if (plate.trim().length < 7) return "Informe a placa da moto";
    const y = Number(year);
    if (year && (!Number.isInteger(y) || y < new Date().getFullYear() - MOTO_PILOT_RULES.maxBikeAge)) return "A moto precisa ter no máximo 15 anos de uso";
    if (MOTO_PILOT_DOCS.some((d) => !photos[d.key])) return "Envie as fotos dos documentos";
    if (!contract) return "É preciso aceitar o contrato de mototaxista";
    return null;
  }

  async function send() {
    const problem = check();
    if (problem || !uid) { setError(problem ?? "Entre com seu telefone primeiro"); return; }
    setBusy(true);
    setError(null);
    try {
      const documents: Record<string, string> = {};
      const stamp = Date.now().toString(36);
      for (const d of MOTO_PILOT_DOCS) {
        const photo = photos[d.key]!;
        const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
        const path = `${uid}/moto-${d.key}-${stamp}.${ext}`;
        const body = await (await fetch(photo.uri)).arrayBuffer();
        const { error: up } = await supabase.storage.from("partner-docs").upload(path, body, { contentType: photo.mime, upsert: true });
        if (up) throw new Error("Não conseguimos enviar as fotos. Confira a internet e tente de novo.");
        documents[d.key] = path;
      }
      const { error: err } = await supabase.rpc("moto_pilot_sign_up", {
        city: chosenCity!, full_name: fullName.trim(), cpf: onlyDigits(cpf), birth_date: parseDateBR(birth)!, cnh_category: category,
        cnh_first_date: parseDateBR(cnhSince)!, cnh_ear: ear, course_done: course, vehicle_model: model.trim(),
        vehicle_year: year ? Number(year) : (null as unknown as number), plate: plate.trim(), pix_key: pix.trim(), extra_helmet: helmet,
        is_woman: woman, documents, accept_contract: contract,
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
          <BackHeader title="Quero ser mototaxista" onBack={() => router.back()} />
          <T v="muted">Para levar passageiros, sem bag. A lei pede 21 anos ou mais, CNH categoria A há pelo menos 2 anos com EAR e o curso de mototaxista. A central da sua cidade confere e libera.</T>
          {motoOn === false ? (
            <Card style={{ gap: 6 }}>
              <T v="title">O mototáxi ainda não começou na sua cidade</T>
              <T v="muted">Pode mandar o cadastro agora. Quando a cidade ligar, você já recebe corridas.</T>
            </Card>
          ) : null}

          {!isPartner ? (
            <>
              <Card style={{ gap: 10 }}>
                <T v="title">Cidade</T>
                <View style={s.row}>
                  {cities.map((c) => <Chip key={c.id} label={`${c.name}-${c.state}`} on={city === c.id} onPress={() => setCity(c.id)} />)}
                </View>
              </Card>
              <Card style={{ gap: 10 }}>
                <T v="title">Seus dados</T>
                <Field label="Nome completo" value={fullName} onChange={setFullName} />
                <Field label="CPF" value={cpf} onChange={(v) => setCpf(maskCPF(v))} keyboard="number-pad" placeholder="000.000.000-00" />
                <Field label="Chave Pix (para receber toda segunda)" value={pix} onChange={setPix} placeholder="CPF, celular, e-mail ou chave aleatória" />
              </Card>
            </>
          ) : null}

          <Card style={{ gap: 10 }}>
            <T v="title">Habilitação</T>
            <Field label="Data de nascimento" value={birth} onChange={(v) => setBirth(maskDateBR(v))} keyboard="number-pad" placeholder="12/05/1990" />
            <T v="small">Categoria da CNH</T>
            <View style={s.row}>{CATEGORIES.map((c) => <Chip key={c} label={c} on={category === c} onPress={() => setCategory(c)} />)}</View>
            <Field label="1ª habilitação na categoria A" value={cnhSince} onChange={(v) => setCnhSince(maskDateBR(v))} keyboard="number-pad" placeholder="10/03/2018" />
            <Check on={ear} onPress={() => setEar(!ear)} text="Minha CNH tem a observação EAR (exerce atividade remunerada)" />
            <Check on={course} onPress={() => setCourse(!course)} text="Fiz o curso de mototaxista (Contran)" />
          </Card>

          <Card style={{ gap: 10 }}>
            <T v="title">Moto</T>
            <Field label="Modelo" value={model} onChange={setModel} placeholder="Ex.: Honda CG 160" />
            <Field label="Ano" value={year} onChange={(v) => setYear(v.replace(/\D/g, "").slice(0, 4))} keyboard="number-pad" placeholder="2021" />
            <Field label="Placa" value={plate} onChange={(v) => setPlate(v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7))} placeholder="ABC1D23" />
            <Check on={helmet} onPress={() => setHelmet(!helmet)} text="Tenho capacete para o passageiro (e touca descartável)" />
            <Check on={woman} onPress={() => setWoman(!woman)} text="Sou mulher (para a opção de piloto mulher, quando a cidade ligar). Opcional." />
          </Card>

          <Card style={{ gap: 12 }}>
            <T v="title">Fotos</T>
            {MOTO_PILOT_DOCS.map((d) => {
              const photo = photos[d.key];
              return (
                <View key={d.key} style={s.doc}>
                  {photo ? <Image source={{ uri: photo.uri }} style={s.thumb} accessibilityLabel={`Foto: ${d.label}`} />
                    : <View style={[s.thumb, s.empty]}><Icon name="camera-outline" color={theme.muted} /></View>}
                  <View style={{ flex: 1, gap: 6 }}>
                    <T v="title" style={{ fontSize: font.md }}>{d.label}{photo ? <>{" "}<Icon name="checkmark-circle" size={16} color={theme.greenText} /></> : null}</T>
                    <T v="small">{d.hint}</T>
                    <View style={s.row}>
                      {Platform.OS !== "web" ? <Chip label="Tirar foto" icon="camera-outline" onPress={() => pick(d.key, true)} /> : null}
                      <Chip label={photo ? "Trocar" : Platform.OS === "web" ? "Escolher foto" : "Da galeria"} icon="image-outline" onPress={() => pick(d.key, false)} />
                    </View>
                  </View>
                </View>
              );
            })}
          </Card>

          <Check on={contract} onPress={() => { setContract(!contract); setError(null); }}
            text="Li e aceito o contrato de mototaxista: sou autônomo, levo um passageiro por vez, sempre com capacete, e a parte do app sai do meu repasse." />
          <ErrorText>{error}</ErrorText>
          <Button label="Enviar cadastro" onPress={send} busy={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, value, onChange, placeholder, keyboard }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; keyboard?: "number-pad" | "default";
}) {
  return (
    <View style={{ gap: 6 }}>
      <T v="small">{label}</T>
      <TextInput style={s.input} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.muted}
        keyboardType={keyboard ?? "default"} accessibilityLabel={label} />
    </View>
  );
}

function Check({ on, onPress, text }: { on: boolean; onPress: () => void; text: string }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={text} onPress={onPress} style={s.check}>
      <View style={[s.box, on && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
        {on ? <Icon name="checkmark" size={16} color={theme.onColor} /> : null}
      </View>
      <T v="muted" style={{ flex: 1 }}>{text}</T>
    </Pressable>
  );
}

function Chip({ label, on, onPress, icon }: { label: string; on?: boolean; onPress: () => void; icon?: React.ComponentProps<typeof Icon>["name"] }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} onPress={onPress}
      style={[s.chip, on && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
      {icon ? <Icon name={icon} size={16} color={on ? theme.onColor : theme.text} /> : null}
      <T v="title" style={{ fontSize: font.sm, color: on ? theme.onColor : theme.text }}>{label}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: theme.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 9, minHeight: 40 },
  input: { fontFamily: fonts.regular, fontSize: font.base, color: theme.text, borderWidth: 1, borderColor: theme.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 11 },
  doc: { flexDirection: "row", gap: 12, alignItems: "center" },
  thumb: { width: 72, height: 72, borderRadius: radius.md, backgroundColor: theme.surface2 },
  empty: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: theme.border },
  check: { flexDirection: "row", gap: 12, alignItems: "flex-start", minHeight: 40 },
  box: { width: 24, height: 24, borderRadius: radius.xs, borderWidth: 2, borderColor: theme.border, alignItems: "center", justifyContent: "center", marginTop: 2 },
});

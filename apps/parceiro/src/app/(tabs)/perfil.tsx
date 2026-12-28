import { formatPhoneBR } from "@app/shared";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppearancePicker, TextSizePicker } from "../../components/appearance-picker";
import { PayoutPix } from "../../components/payout-pix";
import { ChangePhone } from "../../components/change-phone";
import { TipKey } from "../../components/tip-key";
import { Button, Card, Chip, ErrorText, Header, Icon, T } from "../../components/ui";
import { loadPartnerAi } from "../../lib/assistant";
import { firstName, usePartner } from "../../lib/partner";
import { forgetPushToken } from "../../lib/push";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme, font, radius } from "../../theme";

const VEHICLE: Record<string, string> = { moto: "Moto", carro: "Carro", bicicleta: "Bicicleta" };

export default function Perfil() {
  const { session } = useSession();
  const { name, home, setOnline } = usePartner();
  const [p, setP] = useState<{ vehicle: string; vehicle_model: string | null; plate: string | null; pix_key: string | null } | null>(null);

  // A assistente só aparece na cidade onde ela está ligada (antes o atalho abria uma tela dizendo que não atende)
  const [ai, setAi] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadPartnerAi().then((info) => { if (alive) setAi(info?.enabled === true); });
    return () => { alive = false; };
  }, []);

  const [editCar, setEditCar] = useState(false);
  const [model, setModel] = useState("");
  const [plate, setPlate] = useState("");
  const [carBusy, setCarBusy] = useState(false);
  const [carError, setCarError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session) return;
    void supabase.from("partners").select("vehicle, vehicle_model, plate, pix_key").eq("id", session.user.id).maybeSingle().then(({ data }) => setP(data));
  }, [session]);
  useEffect(load, [load]);

  async function saveCar() {
    if (!session || !p) return;
    const pl = plate.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (p.vehicle !== "bicicleta" && !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(pl)) return setCarError("Placa no formato ABC1D23 ou ABC1234");
    setCarBusy(true);
    setCarError(null);
    const { error } = await supabase.from("partners").update({ vehicle_model: model.trim() || null, plate: p.vehicle === "bicicleta" ? null : pl })
      .eq("id", session.user.id);
    setCarBusy(false);
    if (error) return setCarError("Não deu para salvar. Tente de novo.");
    setEditCar(false);
    load();
  }

  async function signOut() {
    if (home?.online) await setOnline(false);
    await forgetPushToken();
    await supabase.auth.signOut();
  }

  const phone = session?.user.phone ? formatPhoneBR(session.user.phone) : null;
  const rows: { icon: IconName; label: string; value: string }[] = [
    ...(home ? [{ icon: "business-outline" as const, label: "Cidade", value: home.city }] : []),
    ...(p ? [{ icon: "bicycle-outline" as const, label: "Veículo",
      value: [VEHICLE[p.vehicle] ?? p.vehicle, p.vehicle_model, p.plate && `placa ${p.plate}`].filter(Boolean).join(" · ") }] : []),
    ...(home?.accept_rate != null ? [{ icon: "checkmark-done-outline" as const, label: "Taxa de aceite", value: `${Math.round(home.accept_rate)}%` }] : []),
  ];

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Header title="Perfil" />
        <Card style={s.me}>
          <View style={s.avatar}><T v="h1">{firstName(name).slice(0, 1) || "?"}</T></View>
          <View style={{ flex: 1, gap: 4 }}>
            <T v="h2">{name ?? "Parceiro"}</T>
            {phone ? <T v="muted">{phone}</T> : null}
            {home ? (
              <View style={s.chips}>
                <Chip tone="gold" icon="ribbon-outline" label={`Nível ${home.level}`} />
                {home.rating ? <Chip icon="star" label={home.rating.toLocaleString("pt-BR")} /> : null}
              </View>
            ) : null}
          </View>
        </Card>

        <Group title="Minha conta" />
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {rows.map((r, i) => <Row key={r.label} {...r} last={i === rows.length - 1} />)}
        </Card>

        {p ? (
          <Card style={{ gap: 10 }}>
            <T v="title">Veículo</T>
            {editCar ? (
              <>
                <TextInput style={s.input} value={model} onChangeText={setModel} placeholder="Modelo e cor (ex.: Honda CG 160 vermelha)"
                  placeholderTextColor={theme.muted} maxLength={60} accessibilityLabel="Modelo do veículo" />
                {p.vehicle !== "bicicleta" ? (
                  <TextInput style={s.input} value={plate} onChangeText={setPlate} placeholder="Placa" placeholderTextColor={theme.muted}
                    autoCapitalize="characters" maxLength={8} accessibilityLabel="Placa" />
                ) : null}
                <T v="small">Trocou de tipo de veículo (moto, carro, bicicleta)? Registre em Ocorrências, porque a central confere os documentos de novo.</T>
                <ErrorText>{carError}</ErrorText>
                <Button label="Salvar veículo" busy={carBusy} onPress={() => void saveCar()} />
                <Button label="Voltar" kind="secondary" onPress={() => setEditCar(false)} />
              </>
            ) : (
              <Button label="Atualizar modelo ou placa" kind="secondary"
                onPress={() => { setModel(p.vehicle_model ?? ""); setPlate(p.plate ?? ""); setCarError(null); setEditCar(true); }} />
            )}
          </Card>
        ) : null}

        {session ? <ChangePhone currentPhone={session.user.phone} /> : null}

        <Group title="Recebimentos" />
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          <Link icon="receipt-outline" label="Extrato semana a semana" onPress={() => router.push("/extrato")} last />
        </Card>
        {session && p ? <PayoutPix partnerId={session.user.id} current={p.pix_key} onChanged={load} /> : null}
        {session && p ? <TipKey partnerId={session.user.id} /> : null}

        <Group title="Ajuda e app" />
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {ai ? <Link icon="sparkles-outline" label="Tirar dúvidas com a assistente virtual" onPress={() => router.push("/assistente")} /> : null}
          <Link icon="alert-circle-outline" label="Ocorrências" onPress={() => router.push("/ocorrencias")} />
          <Link icon="document-text-outline" label="Casos e defesa" onPress={() => router.push("/defesa")} last />
        </Card>
        <AppearancePicker />
        <TextSizePicker />

        <Button label="Sair" kind="secondary" onPress={signOut} />
      </ScrollView>
    </SafeAreaView>
  );
}

type IconName = Parameters<typeof Icon>[0]["name"];

/** Título de bloco do Perfil (Minha conta, Recebimentos, Ajuda e app). */
function Group({ title }: { title: string }) {
  return <T v="h2" style={{ marginTop: 6 }}>{title}</T>;
}

function Row({ icon, label, value, last }: { icon: IconName; label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.row, !last && s.rowLine]}>
      <Icon name={icon} size={18} color={theme.muted} />
      <T v="muted" style={{ flex: 1 }}>{label}</T>
      <T v="title" style={{ fontSize: font.md, flexShrink: 1, textAlign: "right" }} lines={1}>{value}</T>
    </View>
  );
}

function Link({ icon, label, onPress, last }: { icon: IconName; label: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[s.row, !last && s.rowLine]}>
      <Icon name={icon} size={18} color={theme.muted} />
      <T v="title" style={{ flex: 1, fontSize: font.md }}>{label}</T>
      <Icon name="chevron-forward" size={18} color={theme.muted} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  input: { borderRadius: radius.md, borderWidth: 1, borderColor: theme.surface2, backgroundColor: theme.surface2, paddingHorizontal: 14, minHeight: 48, color: theme.text },
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  me: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 60, height: 60, borderRadius: radius.pill, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: theme.surface2 },
});

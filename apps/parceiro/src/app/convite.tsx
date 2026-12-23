// Cadastro feito pela central: a pessoa confere os dados, acerta a chave Pix e aceita o contrato.
// Os documentos a central já enviou. Feito pelo franqueado, já entra aprovado.
import { maskCPF } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, ErrorText, Icon, Loading, T } from "../components/ui";
import { friendly } from "../lib/errors";
import { usePartner } from "../lib/partner";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

export type MyInvite = {
  id: string; city: string; full_name: string; cpf: string; vehicle: "moto" | "carro" | "bicicleta";
  vehicle_model: string | null; plate: string | null; pix_key: string; documents_ok: boolean; approved: boolean;
};
const VEHICLE = { moto: "Moto", carro: "Carro", bicicleta: "Bicicleta" } as const;

export default function Convite() {
  const { refresh } = usePartner();
  const [invite, setInvite] = useState<MyInvite | null | undefined>(undefined);
  const [pix, setPix] = useState("");
  const [contract, setContract] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void supabase.rpc("my_partner_invite").then(({ data }) => {
      const i = (data as MyInvite | null) ?? null;
      setInvite(i);
      if (i) setPix(i.pix_key);
    });
  }, []);

  if (invite === undefined) return <Loading />;
  if (invite === null) {
    return (
      <SafeAreaView style={s.screen}>
        <T v="h1" style={{ marginTop: 12 }}>Nenhum cadastro da central</T>
        <T v="muted">Não achamos cadastro feito pela central para o seu celular. Você pode se cadastrar sozinho.</T>
        <Button label="Quero ser entregador" onPress={() => router.replace("/cadastro")} />
      </SafeAreaView>
    );
  }

  const send = async () => {
    if (!pix.trim()) return setError("Informe a chave Pix para receber");
    if (!contract) return setError("É preciso aceitar o contrato de parceiro");
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc("partner_accept_invite", { pix_key: pix.trim(), accept_contract: true });
    setBusy(false);
    if (e) return setError(friendly(e));
    await refresh();
    router.replace("/");
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          <View style={s.header}>
            <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => router.back()} hitSlop={12}>
              <Icon name="chevron-back" />
            </Pressable>
            <T v="h1">Seu cadastro</T>
          </View>
          <T v="muted">A central de {invite.city} já fez seu cadastro e enviou seus documentos. Confira os dados, a chave Pix e aceite o contrato.</T>

          <Card style={{ gap: 8 }}>
            <T v="title">Seus dados</T>
            <Line label="Nome" value={invite.full_name} />
            <Line label="CPF" value={maskCPF(invite.cpf)} />
            <Line label="Veículo" value={[VEHICLE[invite.vehicle], invite.vehicle_model, invite.plate].filter(Boolean).join(" · ")} />
            <Line label="Documentos" value={invite.documents_ok ? "Enviados pela central ✓" : "A central ainda não enviou as fotos"} />
            <T v="small">Algum dado errado? Fale com a central antes de aceitar.</T>
          </Card>

          <Card style={{ gap: 6 }}>
            <T v="title">Chave Pix (para receber toda segunda)</T>
            <T v="small">Confira com atenção: é para ela que vai o seu dinheiro.</T>
            <TextInput style={s.input} value={pix} onChangeText={setPix} accessibilityLabel="Chave Pix" placeholderTextColor={theme.muted}
              placeholder="CPF, celular, e-mail ou chave aleatória" />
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
          <Button label={invite.approved ? "Aceitar e começar" : "Aceitar e enviar"} onPress={send} busy={busy} disabled={!invite.documents_ok} />
          {!invite.approved ? <T v="small" style={{ textAlign: "center" }}>Depois de aceitar, o franqueado da cidade libera seu acesso.</T> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.line}>
      <T v="small">{label}</T>
      <T v="body" style={{ flex: 1, textAlign: "right" }}>{value}</T>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  line: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  input: { fontFamily: "PlusJakartaSans_400Regular", fontSize: 16, color: theme.text, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 },
  contract: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: theme.border, alignItems: "center", justifyContent: "center", marginTop: 2 },
});

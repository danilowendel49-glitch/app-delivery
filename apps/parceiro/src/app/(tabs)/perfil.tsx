import { formatPhoneBR } from "@app/shared";
import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, T } from "../../components/ui";
import { usePartner } from "../../lib/partner";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

const VEHICLE: Record<string, string> = { moto: "Moto", carro: "Carro", bicicleta: "Bicicleta" };

export default function Perfil() {
  const { session } = useSession();
  const { name, home, setOnline } = usePartner();
  const [p, setP] = useState<{ vehicle: string; vehicle_model: string | null; plate: string | null } | null>(null);

  useEffect(() => {
    if (!session) return;
    void supabase.from("partners").select("vehicle, vehicle_model, plate").eq("id", session.user.id).maybeSingle().then(({ data }) => setP(data));
  }, [session]);

  async function signOut() {
    if (home?.online) await setOnline(false);
    await supabase.auth.signOut();
  }

  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <T v="h1" style={{ marginTop: 8 }}>Perfil</T>
      <Card>
        <T v="h2">{name ?? "Parceiro"}</T>
        <T v="muted">{session?.user.phone ? formatPhoneBR(session.user.phone) : ""}</T>
        {home ? <T v="muted">{home.city} · Nível {home.level}</T> : null}
      </Card>
      {p ? (
        <Card>
          <T v="title">Veículo</T>
          <T v="muted">{[VEHICLE[p.vehicle] ?? p.vehicle, p.vehicle_model, p.plate && `placa ${p.plate}`].filter(Boolean).join(" · ")}</T>
        </Card>
      ) : null}
      <Button label="Sair" kind="secondary" onPress={signOut} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16, gap: 12 },
});

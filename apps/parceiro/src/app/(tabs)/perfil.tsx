import { formatPhoneBR } from "@app/shared";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { TipKey } from "../../components/tip-key";
import { Button, Card, Chip, Header, Icon, T } from "../../components/ui";
import { firstName, usePartner } from "../../lib/partner";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabase";
import { theme } from "../../theme";

const VEHICLE: Record<string, string> = { moto: "Moto", carro: "Carro", bicicleta: "Bicicleta" };

export default function Perfil() {
  const { session } = useSession();
  const { name, home, setOnline } = usePartner();
  const [p, setP] = useState<{ vehicle: string; vehicle_model: string | null; plate: string | null; pix_key: string | null } | null>(null);

  useEffect(() => {
    if (!session) return;
    void supabase.from("partners").select("vehicle, vehicle_model, plate, pix_key").eq("id", session.user.id).maybeSingle().then(({ data }) => setP(data));
  }, [session]);

  async function signOut() {
    if (home?.online) await setOnline(false);
    await supabase.auth.signOut();
  }

  const phone = session?.user.phone ? formatPhoneBR(session.user.phone) : null;
  const rows: { icon: IconName; label: string; value: string }[] = [
    ...(home ? [{ icon: "business-outline" as const, label: "Cidade", value: home.city }] : []),
    ...(p ? [{ icon: "bicycle-outline" as const, label: "Veículo",
      value: [VEHICLE[p.vehicle] ?? p.vehicle, p.vehicle_model, p.plate && `placa ${p.plate}`].filter(Boolean).join(" · ") }] : []),
    ...(p?.pix_key ? [{ icon: "cash-outline" as const, label: "Chave Pix", value: p.pix_key }] : []),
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

        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {rows.map((r, i) => <Row key={r.label} {...r} last={i === rows.length - 1} />)}
        </Card>

        {session && p ? <TipKey partnerId={session.user.id} /> : null}

        <Button label="Sair" kind="secondary" onPress={signOut} />
      </ScrollView>
    </SafeAreaView>
  );
}

type IconName = Parameters<typeof Icon>[0]["name"];

function Row({ icon, label, value, last }: { icon: IconName; label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.row, !last && s.rowLine]}>
      <Icon name={icon} size={18} color={theme.muted} />
      <T v="muted" style={{ flex: 1 }}>{label}</T>
      <T v="title" style={{ fontSize: 14, flexShrink: 1, textAlign: "right" }} lines={1}>{value}</T>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background, paddingHorizontal: 16 },
  me: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: theme.surface2, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: theme.surface2 },
});

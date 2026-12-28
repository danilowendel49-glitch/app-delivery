// Foto do item na coleta ou na entrega (encomenda) ou do pedido entregue (comida) (Storage privado: abre com link que vale 1 hora).
import { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { T } from "./ui";

export function RidePhoto({ path, label, bucket = "ride-photos" }: { path: string; label: string; bucket?: "ride-photos" | "delivery-photos" }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void supabase.storage.from(bucket).createSignedUrl(path, 3600).then(({ data }) => { if (active) setUrl(data?.signedUrl ?? null); });
    return () => { active = false; };
  }, [path, bucket]);
  return (
    <View style={s.box}>
      {url ? <Image source={{ uri: url }} style={s.img} accessibilityLabel={label} resizeMode="cover" /> : <View style={[s.img, s.empty]} />}
      <T v="small">{label}</T>
    </View>
  );
}

const s = StyleSheet.create({
  box: { flex: 1, gap: 6 },
  img: { width: "100%", aspectRatio: 1, borderRadius: radius.md, backgroundColor: theme.soft },
  empty: { borderWidth: 1, borderColor: theme.border },
});

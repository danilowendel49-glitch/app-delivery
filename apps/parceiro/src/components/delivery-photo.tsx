// Foto do pedido entregue (comida): prova quando ninguém confirma com o código.
// - Pedido sem código: a foto é obrigatória para finalizar.
// - Pedido com código: "Cliente não atende?" pede a foto no local e avisa a central, que confirma a entrega.
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { buzz } from "./motion";
import { Button, Card, ErrorText, Icon, T } from "./ui";

export type DeliveryPhotoState = { required: boolean; required_if_absent: boolean; photo: string | null; taken_at: string | null };

export function useDeliveryPhoto(orderId: string | undefined, active: boolean) {
  const [state, setState] = useState<DeliveryPhotoState | null>(null);
  const load = useCallback(() => {
    if (!orderId || !active) return;
    void supabase.rpc("order_delivery_photo", { order_id: orderId }).then(({ data }) => {
      if (data) setState(data as unknown as DeliveryPhotoState);
    });
  }, [orderId, active]);
  useEffect(load, [load]);
  return { state, reload: load };
}

// Câmera no celular (no navegador abre a galeria); sobe para o Storage e grava no pedido
async function takeAndSend(orderId: string) {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.4, exif: false };
  let res: ImagePicker.ImagePickerResult;
  try {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    res = perm.granted ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  } catch {
    res = await ImagePicker.launchImageLibraryAsync(opts);
  }
  const asset = res.canceled ? null : res.assets[0];
  if (!asset) return false;
  const mime = asset.mimeType ?? "image/jpeg";
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const path = `${orderId}/entrega-${Date.now().toString(36)}.${ext}`;
  const body = await (await fetch(asset.uri)).arrayBuffer();
  const { error: up } = await supabase.storage.from("delivery-photos").upload(path, body, { contentType: mime });
  if (up) throw new Error("Não conseguimos enviar a foto. Confira a internet e tente de novo.");
  const { error: err } = await supabase.rpc("partner_delivery_photo", { order_id: orderId, path });
  if (err) throw new Error(friendly(err));
  return true;
}

export function DeliveryPhotoCard({ orderId, state, onChange, needCode }: {
  orderId: string; state: DeliveryPhotoState | null; onChange: () => void; needCode: boolean;
}) {
  const [sending, setSending] = useState(false);
  const [absent, setAbsent] = useState(false);
  const [warned, setWarned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;
  const has = Boolean(state.photo);

  const shoot = async (then?: () => Promise<void>) => {
    setError(null);
    setSending(true);
    try {
      const ok = await takeAndSend(orderId);
      if (ok) { buzz("leve"); if (then) await then(); onChange(); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não conseguimos enviar a foto.");
    } finally {
      setSending(false);
    }
  };

  // Cliente não atende: foto no local e aviso à central (que confirma a entrega sem o código)
  const warnCentral = async () => {
    const { error: e } = await supabase.rpc("order_help", { order_id: orderId, kind: "cliente_ausente", note: "Foto do pedido no local enviada" });
    if (e) throw new Error(friendly(e));
    setWarned(true);
  };

  if (state.required) {
    return (
      <Card style={{ gap: 10 }}>
        <View style={s.row}>
          <Icon name={has ? "checkmark-circle" : "camera-outline"} size={22} color={has ? theme.greenText : theme.text} />
          <T v="title" style={{ flex: 1 }}>{has ? "Foto enviada" : "Tire a foto do pedido entregue"}</T>
        </View>
        <T v="small">{has ? "Pronto. Agora é só deslizar para finalizar." : "Mostre o pedido na mão do cliente ou na porta. Protege você se disserem que não chegou."}</T>
        <Button label={sending ? "Enviando a foto…" : has ? "Tirar outra foto" : "Tirar foto"} kind={has ? "secondary" : undefined}
          onPress={() => void shoot()} busy={sending} />
        <ErrorText>{error}</ErrorText>
      </Card>
    );
  }

  if (!needCode || !state.required_if_absent) return null;
  if (!absent) {
    return (
      <Pressable accessibilityRole="button" onPress={() => setAbsent(true)} style={s.link}>
        <Icon name="call-outline" size={16} color={theme.accentSoft} />
        <T v="small" style={{ color: theme.accentSoft, fontFamily: "PlusJakartaSans_700Bold" }}>Cliente não atende?</T>
      </Pressable>
    );
  }
  return (
    <Card style={{ gap: 10 }}>
      <View style={s.row}>
        <Icon name={warned ? "checkmark-circle" : "camera-outline"} size={22} color={warned ? theme.greenText : theme.text} />
        <T v="title" style={{ flex: 1 }}>{warned ? "A central foi avisada" : "Cliente não atende"}</T>
      </View>
      <T v="small">{warned
        ? "Espere um pouco no local. A central tenta falar com o cliente e confirma a entrega pela sua foto."
        : "Ligue ou mande mensagem pela conversa. Se mesmo assim ninguém atender, tire a foto do pedido no local: a central confirma a entrega por ela."}</T>
      {!warned ? (
        <Button label={sending ? "Enviando a foto…" : "Tirar foto e avisar a central"} onPress={() => void shoot(warnCentral)} busy={sending} />
      ) : null}
      {!warned ? <Button label="Voltar" kind="secondary" onPress={() => setAbsent(false)} /> : null}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  link: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44 },
});

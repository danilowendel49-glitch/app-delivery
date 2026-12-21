// Alerta de pedido novo na loja: toca um som e vibra a cada 15 segundos até a loja aceitar ou recusar.
// No celular o som toca sozinho, até com o aparelho no silencioso. No navegador, o som só pode tocar
// depois de um toque na página: por isso a tela mostra "Ativar som" quando ele ainda está desligado.
import { STORE_ALERT_REPEAT_SECONDS } from "@app/shared";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import { useCallback, useEffect, useState } from "react";
import { Platform, Vibration } from "react-native";

const SOUND = require("../../assets/sounds/novo-pedido.wav");
const VIBRATION = [0, 500, 200, 500];

export function useNewOrderAlarm(ringing: boolean) {
  const player = useAudioPlayer(SOUND);
  const [enabled, setEnabled] = useState(Platform.OS !== "web");

  useEffect(() => {
    if (Platform.OS === "web") return;
    // Toca mesmo com o celular no modo silencioso e baixa o volume de outra música por um instante
    void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "duckOthers" }).catch(() => {});
  }, []);

  const ring = useCallback(() => {
    if (Platform.OS !== "web") Vibration.vibrate(VIBRATION);
    if (!enabled) return;
    void player.seekTo(0).then(() => player.play()).catch(() => {});
  }, [enabled, player]);

  // No navegador, o primeiro toque destrava o som
  const enable = useCallback(() => {
    void player.seekTo(0).then(() => player.play()).then(() => setEnabled(true)).catch(() => setEnabled(false));
  }, [player]);

  useEffect(() => {
    if (!ringing) return;
    ring();
    const t = setInterval(ring, STORE_ALERT_REPEAT_SECONDS * 1000);
    return () => clearInterval(t);
  }, [ringing, ring]);

  return { enabled, enable };
}

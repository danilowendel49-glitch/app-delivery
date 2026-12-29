// Mapa da rota no celular: react-native-maps. No Android usa o Google Maps com a chave
// EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY; no iPhone usa o Google Maps quando há EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY
// e o mapa da Apple quando não há. Sem chave no Android o app mostra só os botões de navegação.
// A camada fica isolada aqui (e em route-map.web.tsx) para dar para trocar de fornecedor sem mexer nas telas.
import { useEffect, useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { theme, radius } from "../theme";
import { MeDot, RouteMapFallback, TargetDot, type RouteMapProps } from "./route-map-parts";

const ANDROID_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY ?? "";
const IOS_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY ?? "";
const configured = () => Platform.OS !== "android" || Boolean(ANDROID_KEY);
const useGoogle = Platform.OS === "android" || Boolean(IOS_KEY);

const DELTA = 0.008;

export function RouteMap({ target, targetKind, targetLabel, me, height, onUnavailable }: RouteMapProps) {
  const ref = useRef<MapView>(null);
  const ok = configured();
  useEffect(() => { if (!ok) onUnavailable?.(); }, [ok, onUnavailable]);

  // Enquadra o entregador e o destino; só refaz quando alguém anda uns 100 m, para o mapa não pular a cada sinal
  const key = `${target.lat.toFixed(3)},${target.lng.toFixed(3)},${me?.lat.toFixed(3)},${me?.lng.toFixed(3)}`;
  useEffect(() => {
    if (!ok) return;
    if (me) {
      ref.current?.fitToCoordinates(
        [{ latitude: target.lat, longitude: target.lng }, { latitude: me.lat, longitude: me.lng }],
        { edgePadding: { top: 50, right: 50, bottom: 50, left: 50 }, animated: true },
      );
    } else {
      ref.current?.animateToRegion({ latitude: target.lat, longitude: target.lng, latitudeDelta: DELTA, longitudeDelta: DELTA }, 300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ok]);

  if (!ok) return <RouteMapFallback />;
  return (
    <View style={[s.wrap, { height }]} accessibilityLabel={`Mapa com você e ${targetLabel}`}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        provider={useGoogle ? PROVIDER_GOOGLE : undefined}
        initialRegion={{ latitude: target.lat, longitude: target.lng, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        rotateEnabled={false} pitchEnabled={false} toolbarEnabled={false} showsPointsOfInterests={false} maxZoomLevel={17}
      >
        <Marker coordinate={{ latitude: target.lat, longitude: target.lng }} anchor={{ x: 0.5, y: 0.5 }} title={targetLabel} tracksViewChanges={false}>
          <TargetDot kind={targetKind} />
        </Marker>
        {me ? (
          <Marker coordinate={{ latitude: me.lat, longitude: me.lng }} anchor={{ x: 0.5, y: 0.5 }} title="Você" tracksViewChanges={false}>
            <MeDot />
          </Marker>
        ) : null}
      </MapView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: radius.md, overflow: "hidden", backgroundColor: theme.surface2 },
});

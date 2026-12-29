// Mapa do endereço no celular: react-native-maps (Google Maps no Android; no iPhone, Google Maps com a chave
// EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY ou mapa da Apple sem ela).
// No Android precisa da chave EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY no cofre do EAS; sem ela o app não abre o mapa
// e o cadastro segue com a localização e a referência.
import { useEffect, useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { theme, radius } from "../theme";
import { CenterPin, CourierDot, MapFallback, type PinMapProps } from "./pin-map-parts";

export type { PinMapProps };

const ANDROID_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY ?? "";
export const mapsConfigured = () => Platform.OS !== "android" || Boolean(ANDROID_KEY);
// No iPhone, com a chave do Google o mapa fica igual ao do Android; sem ela, é o mapa da Apple
const USE_GOOGLE = Platform.OS === "android" || Boolean(process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY);

const DELTA = 0.004; // uns 400 m de altura na tela: dá para ver a casa

export function PinMap({ center, onMove, pin, extra, courier, courierLabel = "Entregador", height, onUnavailable, label }: PinMapProps) {
  const ref = useRef<MapView>(null);
  const ok = mapsConfigured();
  useEffect(() => { if (!ok) onUnavailable?.(); }, [ok, onUnavailable]);

  const cLat = center.lat, cLng = center.lng;
  useEffect(() => {
    ref.current?.animateToRegion({ latitude: cLat, longitude: cLng, latitudeDelta: DELTA, longitudeDelta: DELTA }, 300);
  }, [cLat, cLng]);

  // Entregador e casa juntos: enquadra os dois (só quando a distância muda bastante, para o mapa não pular a cada sinal)
  const cKey = courier && pin ? `${courier.lat.toFixed(3)},${courier.lng.toFixed(3)},${pin.lat},${pin.lng}` : "";
  useEffect(() => {
    if (!cKey || !courier || !pin) return;
    ref.current?.fitToCoordinates(
      [{ latitude: pin.lat, longitude: pin.lng }, { latitude: courier.lat, longitude: courier.lng }],
      { edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cKey]);

  if (!ok) return <MapFallback height={height} />;
  return (
    <View style={[s.wrap, { height }]} accessibilityLabel={label}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        provider={USE_GOOGLE ? PROVIDER_GOOGLE : undefined}
        initialRegion={{ latitude: cLat, longitude: cLng, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        scrollEnabled={Boolean(onMove)} zoomEnabled={Boolean(onMove)} rotateEnabled={false} pitchEnabled={false}
        toolbarEnabled={false} showsPointsOfInterests={false} maxZoomLevel={onMove ? undefined : 17}
        onRegionChangeComplete={onMove ? (r) => onMove({ lat: r.latitude, lng: r.longitude }) : undefined}
      >
        {!onMove && pin ? <Marker coordinate={{ latitude: pin.lat, longitude: pin.lng }} pinColor={theme.accent} title={label} /> : null}
        {extra ? <Marker coordinate={{ latitude: extra.lat, longitude: extra.lng }} pinColor={theme.info} title="Você está aqui" /> : null}
        {courier ? (
          <Marker coordinate={{ latitude: courier.lat, longitude: courier.lng }} anchor={{ x: 0.5, y: 0.5 }} title={courierLabel} tracksViewChanges={false}>
            <CourierDot />
          </Marker>
        ) : null}
      </MapView>
      {onMove ? <CenterPin /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: theme.soft },
});

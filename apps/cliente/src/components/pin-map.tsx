// Mapa do endereço no celular: react-native-maps (Google Maps no Android, mapa da Apple no iPhone).
// No Android precisa da chave EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY no cofre do EAS; sem ela o app não abre o mapa
// e o cadastro segue com a localização e a referência.
import { useEffect, useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { theme, radius } from "../theme";
import { CenterPin, MapFallback, type PinMapProps } from "./pin-map-parts";

export type { PinMapProps };

const ANDROID_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY ?? "";
export const mapsConfigured = () => Platform.OS !== "android" || Boolean(ANDROID_KEY);

const DELTA = 0.004; // uns 400 m de altura na tela: dá para ver a casa

export function PinMap({ center, onMove, pin, extra, height, onUnavailable, label }: PinMapProps) {
  const ref = useRef<MapView>(null);
  const ok = mapsConfigured();
  useEffect(() => { if (!ok) onUnavailable?.(); }, [ok, onUnavailable]);

  const cLat = center.lat, cLng = center.lng;
  useEffect(() => {
    ref.current?.animateToRegion({ latitude: cLat, longitude: cLng, latitudeDelta: DELTA, longitudeDelta: DELTA }, 300);
  }, [cLat, cLng]);

  if (!ok) return <MapFallback height={height} />;
  return (
    <View style={[s.wrap, { height }]} accessibilityLabel={label}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
        initialRegion={{ latitude: cLat, longitude: cLng, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        scrollEnabled={Boolean(onMove)} zoomEnabled={Boolean(onMove)} rotateEnabled={false} pitchEnabled={false}
        toolbarEnabled={false} showsPointsOfInterests={false}
        onRegionChangeComplete={onMove ? (r) => onMove({ lat: r.latitude, lng: r.longitude }) : undefined}
      >
        {!onMove && pin ? <Marker coordinate={{ latitude: pin.lat, longitude: pin.lng }} pinColor={theme.accent} title={label} /> : null}
        {extra ? <Marker coordinate={{ latitude: extra.lat, longitude: extra.lng }} pinColor={theme.info} title="Você está aqui" /> : null}
      </MapView>
      {onMove ? <CenterPin /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: theme.soft },
});

// Mapa do endereço na versão web: Google Maps JavaScript com a chave EXPO_PUBLIC_GOOGLE_MAPS_API_KEY.
// Sem chave, ou se o Google recusar, avisa por onUnavailable e mostra um quadro simples: o cadastro segue sem mapa.
// A camada fica isolada aqui (e em pin-map.tsx no celular) para dar para trocar de fornecedor sem mexer nas telas.
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { LatLng } from "../lib/geo";
import { theme, radius } from "../theme";
import { CenterPin, MapFallback, type PinMapProps } from "./pin-map-parts";

export type { PinMapProps };

const KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

type GLatLng = { lat: () => number; lng: () => number };
type GBounds = { extend: (p: LatLng) => void };
type GMap = {
  getCenter: () => GLatLng | undefined; panTo: (c: LatLng) => void; setZoom: (z: number) => void;
  fitBounds: (b: GBounds, padding?: number) => void; addListener: (ev: string, fn: () => void) => { remove: () => void };
};
type GMarker = { setMap: (m: GMap | null) => void; setPosition: (p: LatLng) => void };
type GMaps = {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
  Marker: new (opts: Record<string, unknown>) => GMarker;
  SymbolPath: { CIRCLE: unknown };
  LatLngBounds: new () => GBounds;
};
type MapsWindow = Window & { google?: { maps?: GMaps }; gm_authFailure?: () => void; __mapsLoading?: Promise<GMaps> };

function loadGoogle(): Promise<GMaps> {
  const w = window as MapsWindow;
  if (w.google?.maps?.Map) return Promise.resolve(w.google.maps);
  w.__mapsLoading ??= new Promise<GMaps>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY)}&v=weekly&language=pt-BR&region=BR`;
    s.async = true;
    s.addEventListener("load", () => (w.google?.maps?.Map ? resolve(w.google.maps) : reject(new Error("Mapa não carregou"))));
    s.addEventListener("error", () => reject(new Error("Mapa não carregou")));
    document.head.appendChild(s);
  });
  return w.__mapsLoading;
}

export const mapsConfigured = () => Boolean(KEY);

// Moto do entregador: círculo laranja com borda branca e uma moto simples (desenho próprio)
const COURIER_ICON = "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">`
  + `<circle cx="17" cy="17" r="15.5" fill="${theme.accent}" stroke="${theme.onColor}" stroke-width="3"/>`
  + `<g fill="none" stroke="${theme.onColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">`
  + `<circle cx="11" cy="20" r="3"/><circle cx="23" cy="20" r="3"/><path d="M11 20h5l3-6h3l1 6M19 14l-1-2h-2"/></g></svg>`,
);

export function PinMap({ center, onMove, pin, extra, courier, courierLabel = "Entregador", height, onUnavailable, label }: PinMapProps) {
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const map = useRef<GMap | null>(null);
  const pinMarker = useRef<GMarker | null>(null);
  const extraMarker = useRef<GMarker | null>(null);
  const courierMarker = useRef<GMarker | null>(null);
  const onMoveRef = useRef(onMove);
  useEffect(() => { onMoveRef.current = onMove; }, [onMove]);
  const [failed, setFailed] = useState(!KEY);
  const [g, setG] = useState<GMaps | null>(null);

  useEffect(() => { if (failed) onUnavailable?.(); }, [failed, onUnavailable]);

  // cria o mapa uma vez
  useEffect(() => {
    if (failed) return;
    let active = true;
    (window as MapsWindow).gm_authFailure = () => setFailed(true);
    loadGoogle().then((maps) => {
      const el = box.current as unknown as HTMLElement | null;
      if (!active || !el) return;
      map.current = new maps.Map(el, {
        center, zoom: 17, disableDefaultUI: true, zoomControl: true, clickableIcons: false,
        // mapa só para ver (ex.: entregador chegando): não aproxima mais que a rua, mesmo com os dois pontos colados
        maxZoom: onMove ? undefined : 17,
        gestureHandling: onMove ? "greedy" : "none", keyboardShortcuts: Boolean(onMove),
      });
      if (onMove) map.current.addListener("idle", () => {
        const c = map.current?.getCenter();
        if (c) onMoveRef.current?.({ lat: c.lat(), lng: c.lng() });
      });
      setG(maps);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  // o centro muda de fora (ex.: "usar minha localização")
  const cLat = center.lat, cLng = center.lng;
  useEffect(() => { map.current?.panTo({ lat: cLat, lng: cLng }); }, [cLat, cLng, g]);

  // pino fixo (mapa só para ver)
  useEffect(() => {
    if (!g || !map.current) return;
    if (!pin) { pinMarker.current?.setMap(null); pinMarker.current = null; return; }
    pinMarker.current ??= new g.Marker({ map: map.current, position: pin, title: label });
    pinMarker.current.setPosition(pin);
  }, [g, pin, label]);

  // segundo ponto: "você está aqui" (bolinha azul)
  useEffect(() => {
    if (!g || !map.current) return;
    if (!extra) { extraMarker.current?.setMap(null); extraMarker.current = null; return; }
    extraMarker.current ??= new g.Marker({
      map: map.current, position: extra, title: "Você está aqui",
      icon: { path: g.SymbolPath.CIRCLE, scale: 8, fillColor: theme.info, fillOpacity: 1, strokeColor: theme.onColor, strokeWeight: 3 },
    });
    extraMarker.current.setPosition(extra);
  }, [g, extra]);

  // entregador a caminho: moto laranja; com a casa junto, enquadra os dois quando a distância muda bastante
  const cKey = courier ? `${courier.lat.toFixed(3)},${courier.lng.toFixed(3)},${pin?.lat},${pin?.lng}` : "";
  useEffect(() => {
    if (!g || !map.current) return;
    if (!courier) { courierMarker.current?.setMap(null); courierMarker.current = null; return; }
    courierMarker.current ??= new g.Marker({ map: map.current, position: courier, title: courierLabel, icon: { url: COURIER_ICON, anchor: { x: 17, y: 17 } }, zIndex: 10 });
    courierMarker.current.setPosition(courier);
  }, [g, courier, courierLabel]);
  useEffect(() => {
    if (!g || !map.current || !cKey || !courier || !pin) return;
    const b = new g.LatLngBounds();
    b.extend(pin);
    b.extend(courier);
    map.current.fitBounds(b, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, cKey]);

  if (failed) return <MapFallback height={height} />;
  return (
    <View style={[s.wrap, { height }]} accessibilityLabel={label}>
      <View ref={box} style={StyleSheet.absoluteFill} />
      {onMove ? <CenterPin /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: theme.soft },
});

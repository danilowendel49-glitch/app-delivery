// Mapa da rota na versão web (demonstração): Google Maps JavaScript com a chave EXPO_PUBLIC_GOOGLE_MAPS_API_KEY.
// Sem chave, ou se o Google recusar, avisa por onUnavailable e a tela fica só com os botões de navegação.
import type { MapPoint } from "@app/shared";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { theme, radius } from "../theme";
import { RouteMapFallback, type RouteMapProps } from "./route-map-parts";

const KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

type GBounds = { extend: (p: MapPoint) => void };
type GMap = { panTo: (c: MapPoint) => void; fitBounds: (b: GBounds, padding?: number) => void };
type GMarker = { setMap: (m: GMap | null) => void; setPosition: (p: MapPoint) => void; setTitle: (t: string) => void; setIcon: (i: unknown) => void };
type GMaps = {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
  Marker: new (opts: Record<string, unknown>) => GMarker;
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

// Desenhos próprios: círculo com loja, casa ou moto
const dot = (fill: string, path: string) => "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">`
  + `<circle cx="17" cy="17" r="15.5" fill="${fill}" stroke="#fff" stroke-width="3"/>`
  + `<g fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</g></svg>`,
);
const ICONS = {
  loja: dot(theme.accent, `<path d="M10 16v8h14v-8M9 16l2-5h12l2 5zM15 24v-4h4v4"/>`),
  cliente: dot(theme.accent, `<path d="M10 17l7-6 7 6M12 16v8h10v-8"/>`),
  me: dot(theme.blue, `<circle cx="11" cy="20" r="3"/><circle cx="23" cy="20" r="3"/><path d="M11 20h5l3-6h3l1 6M19 14l-1-2h-2"/>`),
};

export function RouteMap({ target, targetKind, targetLabel, me, height, onUnavailable }: RouteMapProps) {
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const map = useRef<GMap | null>(null);
  const targetMarker = useRef<GMarker | null>(null);
  const meMarker = useRef<GMarker | null>(null);
  const [failed, setFailed] = useState(!KEY);
  const [g, setG] = useState<GMaps | null>(null);

  useEffect(() => { if (failed) onUnavailable?.(); }, [failed, onUnavailable]);

  useEffect(() => {
    if (failed) return;
    let active = true;
    (window as MapsWindow).gm_authFailure = () => setFailed(true);
    loadGoogle().then((maps) => {
      const el = box.current as unknown as HTMLElement | null;
      if (!active || !el) return;
      map.current = new maps.Map(el, { center: target, zoom: 15, maxZoom: 17, disableDefaultUI: true, zoomControl: true, clickableIcons: false, gestureHandling: "cooperative" });
      setG(maps);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  useEffect(() => {
    if (!g || !map.current) return;
    targetMarker.current ??= new g.Marker({ map: map.current, position: target });
    targetMarker.current.setPosition(target);
    targetMarker.current.setTitle(targetLabel);
    targetMarker.current.setIcon({ url: ICONS[targetKind], anchor: { x: 17, y: 17 } });
    if (!me) { meMarker.current?.setMap(null); meMarker.current = null; return; }
    meMarker.current ??= new g.Marker({ map: map.current, position: me, title: "Você", icon: { url: ICONS.me, anchor: { x: 17, y: 17 } }, zIndex: 10 });
    meMarker.current.setPosition(me);
  }, [g, target, targetKind, targetLabel, me]);

  const key = `${target.lat.toFixed(3)},${target.lng.toFixed(3)},${me?.lat.toFixed(3)},${me?.lng.toFixed(3)}`;
  useEffect(() => {
    if (!g || !map.current) return;
    if (!me) { map.current.panTo(target); return; }
    const b = new g.LatLngBounds();
    b.extend(target);
    b.extend(me);
    map.current.fitBounds(b, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, key]);

  if (failed) return <RouteMapFallback />;
  return (
    <View style={[s.wrap, { height }]} accessibilityLabel={`Mapa com você e ${targetLabel}`}>
      <View ref={box} style={StyleSheet.absoluteFill} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: radius.md, overflow: "hidden", backgroundColor: theme.surface2 },
});

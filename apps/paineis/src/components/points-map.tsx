"use client";

// Mapa de pontos. Com a chave do Google Maps (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) usa o mapa de verdade;
// sem chave, ou se o Google recusar, mostra um desenho simples com os mesmos pontos, para nada ficar em branco.
// A camada fica isolada aqui para dar para trocar de fornecedor de mapa sem mexer nas telas.
import { useEffect, useRef, useState } from "react";

export type MapPoint = { id: string; lat: number; lng: number; color: string; label: string; detail?: string; big?: boolean };

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

type GMap = { fitBounds: (b: unknown, padding?: number) => void; setCenter: (c: { lat: number; lng: number }) => void; setZoom: (z: number) => void };
type GMarker = { setMap: (m: GMap | null) => void; addListener: (ev: string, fn: () => void) => void };
type GInfo = { setContent: (el: HTMLElement) => void; open: (opts: { map: GMap; anchor: GMarker }) => void };
type GMaps = {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
  Marker: new (opts: Record<string, unknown>) => GMarker;
  InfoWindow: new () => GInfo;
  LatLngBounds: new () => { extend: (p: { lat: number; lng: number }) => void };
  SymbolPath: { CIRCLE: unknown };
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

export function PointsMap({ points, height = 420, label }: { points: MapPoint[]; height?: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GMap | null>(null);
  const markers = useRef<GMarker[]>([]);
  const fitted = useRef(false);
  const [simple, setSimple] = useState(!KEY);

  useEffect(() => {
    if (simple || !box.current) return;
    let active = true;
    (window as MapsWindow).gm_authFailure = () => setSimple(true);
    loadGoogle().then((g) => {
      if (!active || !box.current) return;
      map.current ??= new g.Map(box.current, { center: { lat: -16.9, lng: -48.5 }, zoom: 9, mapTypeControl: false, streetViewControl: false, fullscreenControl: true });
      markers.current.forEach((m) => m.setMap(null));
      const info = new g.InfoWindow();
      const bounds = new g.LatLngBounds();
      markers.current = points.map((p) => {
        const m = new g.Marker({
          map: map.current, position: { lat: p.lat, lng: p.lng }, title: p.label,
          icon: { path: g.SymbolPath.CIRCLE, scale: p.big ? 11 : 8, fillColor: p.color, fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 2 },
        });
        m.addListener("click", () => {
          // o texto vai por textContent: nome de loja e de entregador são digitados por gente
          const el = document.createElement("div");
          const strong = document.createElement("strong");
          strong.textContent = p.label;
          el.appendChild(strong);
          if (p.detail) { const d = document.createElement("div"); d.textContent = p.detail; el.appendChild(d); }
          info.setContent(el);
          info.open({ map: map.current!, anchor: m });
        });
        bounds.extend({ lat: p.lat, lng: p.lng });
        return m;
      });
      // enquadra só na primeira vez, para não tirar o mapa do lugar a cada atualização
      if (!fitted.current && points.length > 0) {
        fitted.current = true;
        if (points.length === 1) { map.current.setCenter({ lat: points[0]!.lat, lng: points[0]!.lng }); map.current.setZoom(14); }
        else map.current.fitBounds(bounds, 48);
      }
    }).catch(() => { if (active) setSimple(true); });
    return () => { active = false; };
  }, [points, simple]);

  if (!simple) return <div ref={box} role="application" aria-label={label} style={{ height, borderRadius: 16, overflow: "hidden", background: "#E9E7E4" }} />;

  // Desenho simples: mesma posição relativa dos pontos, sem ruas
  const W = 1000;
  const H = Math.round((height / 420) * 420);
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const pad = 0.15;
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const spanLat = Math.max(maxLat - minLat, 0.004), spanLng = Math.max(maxLng - minLng, 0.004);
  const x = (lng: number) => (pad + ((lng - minLng) / spanLng) * (1 - 2 * pad)) * W;
  const y = (lat: number) => (pad + (1 - (lat - minLat) / spanLat) * (1 - 2 * pad)) * H;
  return (
    <div style={{ borderRadius: 16, overflow: "hidden", background: "#EEF1EE", border: "1px solid #E4E4E7" }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} (desenho simples, sem ruas)`} style={{ display: "block", width: "100%", height }}>
        {points.length === 0 ? <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="18" fill="#71717A">Nenhum ponto para mostrar agora.</text> : null}
        {points.map((p) => (
          <g key={p.id}>
            <title>{p.label}{p.detail ? ` · ${p.detail}` : ""}</title>
            <circle cx={x(p.lng)} cy={y(p.lat)} r={p.big ? 13 : 9} fill={p.color} stroke="#fff" strokeWidth="3" />
            {/* No pico os nomes se sobrepõem: com muitos pontos o nome aparece ao passar o mouse */}
            {points.length <= 15 ? <text x={x(p.lng) + 16} y={y(p.lat) + 5} fontSize="15" fill="#1B1B1F">{p.label}</text> : null}
          </g>
        ))}
      </svg>
      <p className="muted small-up" style={{ margin: 0, padding: "6px 12px" }}>Desenho simples, sem ruas. O mapa do Google aparece onde a chave estiver configurada.</p>
    </div>
  );
}

export function MapLegend({ items }: { items: [string, string][] }) {
  return (
    <div className="row-left" style={{ flexWrap: "wrap", gap: 14, margin: "8px 0" }}>
      {items.map(([color, text]) => (
        <span key={text} className="muted small-up"><span aria-hidden style={{ display: "inline-block", width: 10, height: 10, borderRadius: 999, background: color, marginRight: 6 }} />{text}</span>
      ))}
    </div>
  );
}

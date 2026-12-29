"use client";

// Mapa de pontos. Com a chave do Google Maps (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) usa o mapa de verdade;
// sem chave, ou se o Google recusar, mostra um desenho simples com os mesmos pontos, para nada ficar em branco.
// A camada fica isolada aqui para dar para trocar de fornecedor de mapa sem mexer nas telas.
import { placePinLabels, spreadPins } from "@app/shared";
import { useEffect, useMemo, useRef, useState } from "react";

export type MapPoint = {
  id: string; lat: number; lng: number; color: string; label: string; detail?: string; big?: boolean; shape?: "store" | "partner" | "order" | "ride"; glyph?: string;
  /** Tocar neste ponto chama `onPick` (a Central abre o pedido). Sem isso o ponto só mostra o nome. */
  pick?: boolean;
};
/** Linha da loja até o cliente (só no desenho da torre de controle). */
export type MapRoute = { id: string; from: { lat: number; lng: number }; to: { lat: number; lng: number }; alert?: boolean };

// Estilo escuro do mapa do Google para o tema noite (cores da Torre de controle).
const DARK_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#16171b" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8e8d93" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0e0f12" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#2b2c33" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#1b1c21" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#17293a" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ visibility: "on" }, { color: "#17251c" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
];
const isDark = () => typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

type GMap = { fitBounds: (b: unknown, padding?: number) => void; setCenter: (c: { lat: number; lng: number }) => void; setZoom: (z: number) => void; getZoom: () => number | undefined; addListener: (ev: string, fn: () => void) => { remove: () => void } };
type GMarker = { setMap: (m: GMap | null) => void; setPosition: (p: { lat: number; lng: number }) => void; addListener: (ev: string, fn: () => void) => void };
type GInfo = { setContent: (el: HTMLElement) => void; open: (opts: { map: GMap; anchor: GMarker }) => void };
type GMaps = {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
  Marker: new (opts: Record<string, unknown>) => GMarker;
  InfoWindow: new () => GInfo;
  LatLngBounds: new () => { extend: (p: { lat: number; lng: number }) => void };
  SymbolPath: { CIRCLE: unknown };
};
type MapsWindow = Window & { google?: { maps?: GMaps }; gm_authFailure?: () => void; __mapsLoading?: Promise<GMaps> };

/** Endereço em pixels do mapa (projeção Mercator, a mesma do Google) e a volta. `world` é a largura do mundo no zoom atual. */
const toWorld = (p: { lat: number; lng: number }, world: number) => {
  const sin = Math.sin((p.lat * Math.PI) / 180);
  return { x: ((p.lng + 180) / 360) * world, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world };
};
const fromWorld = (c: { x: number; y: number }, world: number) => ({
  lng: (c.x / world) * 360 - 180,
  lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * c.y) / world))) * 180) / Math.PI,
});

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

export function PointsMap({ points, height = 420, label, routes = [], fill = false, variant, onPick }: {
  points: MapPoint[]; height?: number; label: string; routes?: MapRoute[]; fill?: boolean; variant?: "torre";
  /** Toque num ponto marcado com `pick`. */
  onPick?: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // a função mais nova fica guardada: trocar de função não refaz os marcadores do mapa
  const pickRef = useRef(onPick);
  useEffect(() => { pickRef.current = onPick; });
  const map = useRef<GMap | null>(null);
  const markers = useRef<GMarker[]>([]);
  const fitted = useRef(false);
  const [simple, setSimple] = useState(!KEY);

  useEffect(() => {
    if (simple || !box.current) return;
    let active = true;
    let zoomEvent: { remove: () => void } | null = null;
    (window as MapsWindow).gm_authFailure = () => setSimple(true);
    loadGoogle().then((g) => {
      if (!active || !box.current) return;
      map.current ??= new g.Map(box.current, { center: { lat: -16.9, lng: -48.5 }, zoom: 9, mapTypeControl: false, streetViewControl: false, fullscreenControl: true, ...(variant === "torre" && isDark() ? { styles: DARK_STYLE } : {}) });
      markers.current.forEach((m) => m.setMap(null));
      const info = new g.InfoWindow();
      const bounds = new g.LatLngBounds();
      markers.current = points.map((p) => {
        const m = new g.Marker({
          map: map.current, position: { lat: p.lat, lng: p.lng }, title: p.label,
          // loja leva a letra do nome, para dar para saber qual é qual sem tocar em cada uma
          ...(p.shape === "store" ? { label: { text: p.label.trim().charAt(0).toUpperCase(), color: "#ffffff", fontSize: "12px", fontWeight: "800" } } : {}),
          icon: { path: g.SymbolPath.CIRCLE, scale: p.big || p.shape === "store" ? 11 : 8, fillColor: p.color || "#5B5A60", fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 2 },
        });
        m.addListener("click", () => {
          if (p.pick && pickRef.current) { pickRef.current(p.id); return; }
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
      // lojas coladas se afastam na tela; ao aproximar o mapa cada uma volta para o endereço certo
      const stores = points.flatMap((p, i) => (p.shape === "store" ? [{ p, m: markers.current[i]! }] : []));
      const separate = () => {
        const world = 256 * 2 ** (map.current?.getZoom() ?? 14);
        spreadPins(stores.map(({ p }) => toWorld(p, world)), 26).forEach((c, i) => stores[i]!.m.setPosition(fromWorld(c, world)));
      };
      separate();
      zoomEvent = map.current.addListener("zoom_changed", separate);
      // enquadra só na primeira vez, para não tirar o mapa do lugar a cada atualização
      if (!fitted.current && points.length > 0) {
        fitted.current = true;
        if (points.length === 1) { map.current.setCenter({ lat: points[0]!.lat, lng: points[0]!.lng }); map.current.setZoom(14); }
        else map.current.fitBounds(bounds, 48);
      }
    }).catch(() => { if (active) setSimple(true); });
    return () => { active = false; zoomEvent?.remove(); };
  }, [points, simple, variant]);

  if (!simple && variant === "torre") return <div ref={box} role="application" aria-label={label} className={`pm-box${fill ? " pm-fill" : ""}`} style={fill ? undefined : { height }} />;
  if (!simple) return <div ref={box} role="application" aria-label={label} style={{ height, borderRadius: 12, overflow: "hidden", background: "#E9E7E4" }} />;
  if (variant === "torre") return <TowerDrawing points={points} routes={routes} label={label} fill={fill} height={height} onPick={onPick} />;

  // Desenho simples: mesma posição relativa dos pontos, sem ruas.
  // Em HTML com posição em %, para a letra manter o tamanho no celular.
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const pad = 0.15;
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const spanLat = Math.max(maxLat - minLat, 0.004), spanLng = Math.max(maxLng - minLng, 0.004);
  const x = (lng: number) => (pad + ((lng - minLng) / spanLng) * (1 - 2 * pad)) * 100;
  const y = (lat: number) => (pad + (1 - (lat - minLat) / spanLat) * (1 - 2 * pad)) * 100;
  return (
    <div className="pm-simple">
      <div className="pm-plane" role="img" aria-label={`${label} (desenho simples, sem ruas)`} style={{ height }}>
        {points.length === 0 ? <p className="pm-empty">Nenhum ponto para mostrar agora.</p> : null}
        {points.map((p) => {
          const px = x(p.lng);
          return (
            <span key={p.id} className={`pm-pt${p.big ? " big" : ""}${px > 60 ? " left" : ""}`} style={{ left: `${px}%`, top: `${y(p.lat)}%`, ["--pt" as string]: p.color }}
              title={`${p.label}${p.detail ? ` · ${p.detail}` : ""}`}>
              <i className="pm-dot" />
              {/* No pico os nomes se sobrepõem: com muitos pontos o nome aparece ao passar o mouse */}
              {points.length <= 15 ? <span className="pm-name">{p.label}</span> : null}
            </span>
          );
        })}
      </div>
      <p className="pm-simple-note">Desenho simples, sem ruas. O mapa do Google aparece onde a chave estiver configurada.</p>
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

/** Gerador fixo (a mesma cidade desenhada sempre igual para os mesmos pontos). */
function seeded(n: number) {
  let t = n >>> 0;
  return () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Desenho da Torre de controle sem a chave do Google: quarteirões, um rio e uma praça ao fundo (só enfeite,
 * não são as ruas de verdade), com os pontos na posição relativa certa. As cores vêm do tema (claro ou noite).
 */
function TowerDrawing({ points, routes, label, fill, height, onPick }: {
  points: MapPoint[]; routes: MapRoute[]; label: string; fill: boolean; height: number; onPick?: (id: string) => void;
}) {
  /** Ponto que abre alguma coisa ao tocar: vira botão (mouse, toque e teclado). */
  const pickProps = (p: MapPoint) => (p.pick && onPick ? {
    role: "button", tabIndex: 0, className: "pm-pick", "aria-label": `Abrir ${p.label}${p.detail ? `, ${p.detail}` : ""}`,
    onClick: () => onPick(p.id),
    onKeyDown: (e: { key: string; preventDefault: () => void }) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(p.id); } },
  } : {});
  const canPick = Boolean(onPick) && points.some((p) => p.pick);
  // O desenho usa o tamanho real da caixa, para os pontos não caírem fora quando a tela é estreita
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 640 });
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const r = e?.contentRect;
      if (r && r.width > 0 && r.height > 0) setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w: W, h: H } = size;
  const all = [...points.map((p) => [p.lat, p.lng]), ...routes.flatMap((r) => [[r.from.lat, r.from.lng], [r.to.lat, r.to.lng]])];
  const lats = all.map((p) => p[0]!), lngs = all.map((p) => p[1]!);
  const minLat = lats.length ? Math.min(...lats) : 0, maxLat = lats.length ? Math.max(...lats) : 1;
  const minLng = lngs.length ? Math.min(...lngs) : 0, maxLng = lngs.length ? Math.max(...lngs) : 1;
  // mesma escala nos dois sentidos (a cidade não fica achatada), centralizada na área livre:
  // em cima ficam os números e embaixo a legenda
  const top = fill ? Math.min(130, H * 0.22) : 50, bottom = fill ? Math.min(90, H * 0.16) : 50, side = 60, right = Math.min(200, W * 0.25);
  const areaW = Math.max(40, W - side - right), areaH = Math.max(40, H - top - bottom);
  const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const spanX = Math.max((maxLng - minLng) * kx, 0.003), spanY = Math.max(maxLat - minLat, 0.003);
  const k = Math.min(areaW / spanX, areaH / spanY);
  const offX = side + (areaW - spanX * k) / 2, offY = top + (areaH - spanY * k) / 2;
  const x = (lng: number) => offX + (lng - minLng) * kx * k;
  const y = (lat: number) => offY + (maxLat - lat) * k;
  const blocks = useMemo(() => {
    const rnd = seeded(7);
    const out: { x: number; y: number; w: number; h: number; park: boolean }[] = [];
    let cx = -20;
    while (cx < W) {
      const bw = 60 + Math.round(rnd() * 50);
      let cy = -20;
      while (cy < H) {
        const bh = 50 + Math.round(rnd() * 40);
        out.push({ x: cx + 7, y: cy + 7, w: bw - 14, h: bh - 14, park: rnd() < 0.05 });
        cy += bh;
      }
      cx += bw;
    }
    return out;
  }, [W, H]);
  const storePts = points.filter((p) => p.shape === "store" || !p.shape);
  // lojas muito perto uma da outra se afastam um pouco, para um quadrado não esconder o outro
  const spread = spreadPins(storePts.map((p) => ({ x: x(p.lng), y: y(p.lat) })), 40);
  const pos = new Map(storePts.map((p, i) => [p.id, spread[i]!]));
  const at = (p: MapPoint) => pos.get(p.id) ?? { x: x(p.lng), y: y(p.lat) };
  // o nome vai para o lado onde não cobre outro nome nem outro ponto; se não couber, aparece ao passar o mouse
  const sides = placePinLabels(storePts.map((p) => ({ ...at(p), width: p.label.length * 8.2 })),
    points.filter((p) => p.shape && p.shape !== "store").map((p) => ({ x: x(p.lng), y: y(p.lat) })), { w: W, h: H });
  const labeled = new Map(storePts.flatMap((p, i) => (sides[i] ? [[p.id, sides[i]!] as const] : [])));
  const orderDots = points.filter((p) => p.shape === "order").map((p) => (
    <g key={p.id} {...pickProps(p)}><title>{p.label}{p.detail ? ` · ${p.detail}` : ""}</title>
      {/* área de toque maior que o ponto, para acertar com o dedo */}
      {p.pick && onPick ? <circle cx={x(p.lng)} cy={y(p.lat)} r="16" className="pm-hit" /> : null}
      <circle cx={x(p.lng)} cy={y(p.lat)} r="7" className={`pm-dest${p.color ? "" : " plain"}`} style={p.color ? { stroke: p.color } : undefined} />
    </g>
  ));
  const rideDots = points.filter((p) => p.shape === "ride").map((p) => (
    <g key={p.id} transform={`translate(${x(p.lng)} ${y(p.lat)})`} {...pickProps(p)}><title>{p.label}{p.detail ? ` · ${p.detail}` : ""}</title>
      {p.pick && onPick ? <circle r="18" className="pm-hit" /> : null}
      <rect x="-11" y="-11" width="22" height="22" rx="5" transform="rotate(45)" fill={p.color} className="pm-pin" />
      <text y="4.5" textAnchor="middle" className="pm-pin-text pm-ride-text">{p.glyph ?? ""}</text>
    </g>
  ));
  const river = `M-20 ${H * 0.82} C ${W * 0.2} ${H * 0.74}, ${W * 0.3} ${H * 0.95}, ${W * 0.5} ${H * 0.88} S ${W * 0.8} ${H * 0.7}, ${W + 20} ${H * 0.76}`;
  return (
    <div ref={wrap} className={`pm-box${fill ? " pm-fill" : ""}`} style={fill ? undefined : { height }}>
      <svg viewBox={`0 0 ${W} ${H}`} role={canPick ? "group" : "img"} aria-label={`${label} (desenho, sem as ruas de verdade)`}>
        <rect width={W} height={H} className="pm-road" />
        {blocks.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx="6" className={b.park ? "pm-park" : "pm-block"} />)}
        <path d={river} className="pm-river" />
        {routes.map((r) => (
          <path key={r.id} d={`M${x(r.from.lng)} ${y(r.from.lat)} Q ${(x(r.from.lng) + x(r.to.lng)) / 2 + 30} ${(y(r.from.lat) + y(r.to.lat)) / 2 - 40} ${x(r.to.lng)} ${y(r.to.lat)}`}
            className={`pm-route${r.alert ? " alert" : ""}`} />
        ))}
        {points.length === 0 ? <text x={W / 2} y={H / 2} textAnchor="middle" className="pm-empty">Nenhuma loja ou entregador com endereço no mapa.</text> : null}
        {/* Sem toque, pedidos e corridas ficam por baixo das lojas (como sempre foi). */}
        {canPick ? null : orderDots}
        {canPick ? null : rideDots}
        {storePts.map((p) => (
          <g key={p.id} transform={`translate(${at(p).x} ${at(p).y})`}><title>{p.label}{p.detail ? ` · ${p.detail}` : ""}</title>
            <rect x="-15" y="-15" width="30" height="30" rx="9" fill={p.color} className="pm-pin" />
            <text y="5" textAnchor="middle" className="pm-pin-text">{p.label.trim().charAt(0).toUpperCase()}</text>
          </g>
        ))}
        {points.filter((p) => p.shape === "partner").map((p) => (
          <g key={p.id} transform={`translate(${x(p.lng)} ${y(p.lat)})`}><title>{p.label}{p.detail ? ` · ${p.detail}` : ""}</title>
            <circle r="14" fill={p.color} className="pm-halo" />
            <circle r="7" fill={p.color} className="pm-pin" />
          </g>
        ))}
        {/* Com toque, pedidos e corridas vão por cima: no pico uma loja não pode tapar o ponto que abre o pedido */}
        {canPick ? orderDots : null}
        {canPick ? rideDots : null}
        {/* nomes por último: nenhum ponto fica por cima de um nome */}
        {storePts.filter((p) => labeled.has(p.id)).map((p) => {
          const side = labeled.get(p.id)!, beside = side === "left" || side === "right";
          return (
            <text key={`n-${p.id}`} x={at(p).x + (side === "left" ? -22 : side === "right" ? 22 : 0)} y={at(p).y + (beside ? 5 : side === "below" ? 32 : -22)}
              textAnchor={side === "left" ? "end" : side === "right" ? "start" : "middle"} className="pm-label" aria-hidden="true">{p.label}</text>
          );
        })}
      </svg>
      <p className="pm-note">Desenho ilustrativo. O mapa com as ruas aparece onde a chave do Google estiver configurada.</p>
    </div>
  );
}

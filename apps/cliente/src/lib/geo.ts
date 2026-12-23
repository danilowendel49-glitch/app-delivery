// Contas simples de mapa usadas no app (sem depender do fornecedor do mapa).
export type LatLng = { lat: number; lng: number };

/** Distância em metros entre dois pontos (fórmula de haversine). */
export function metersBetween(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** "350 m" ou "2,3 km" */
export function distanceText(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

/** Quando o cliente está mais longe que isso do endereço escolhido, o pagamento pergunta se é ali mesmo. */
export const FAR_FROM_ADDRESS_M = 500;
/** Margem do GPS a partir da qual pedimos para conferir o pino no mapa. */
export const LOOSE_GPS_M = 60;

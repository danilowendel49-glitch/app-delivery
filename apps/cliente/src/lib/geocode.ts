// Endereço a partir do ponto do mapa (celular): usa o serviço do próprio aparelho, sem custo.
import * as Location from "expo-location";
import { metersBetween, type LatLng } from "./geo";

export type Guess = { street: string | null; number: string | null; district: string | null; city: string | null };

export async function guessAddress(p: LatLng): Promise<Guess | null> {
  try {
    const [r] = await Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lng });
    if (!r) return null;
    return { street: r.street ?? null, number: r.streetNumber ?? null, district: r.district ?? r.subregion ?? null, city: r.city ?? null };
  } catch {
    return null;
  }
}

/** Ponto de um lugar escrito ("Rua 15, 200" ou "Rodoviária") na cidade do cliente. Sem achar, devolve null. */
export async function findPlace(text: string, city: string, state: string): Promise<LatLng | null> {
  try {
    // Quando não conhece o lugar, o serviço costuma devolver o meio da cidade: isso não conta como achado
    const [[r], [c]] = await Promise.all([Location.geocodeAsync(`${text}, ${city} - ${state}, Brasil`), Location.geocodeAsync(`${city} - ${state}, Brasil`)]);
    if (!r) return null;
    const p = { lat: r.latitude, lng: r.longitude };
    return c && metersBetween(p, { lat: c.latitude, lng: c.longitude }) < 30 ? null : p;
  } catch {
    return null;
  }
}

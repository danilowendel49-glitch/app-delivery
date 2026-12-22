// Endereço a partir do ponto do mapa (celular): usa o serviço do próprio aparelho, sem custo.
import * as Location from "expo-location";
import type { LatLng } from "./geo";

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

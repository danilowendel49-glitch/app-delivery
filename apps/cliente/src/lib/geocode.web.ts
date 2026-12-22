// Endereço a partir do ponto do mapa (versão web): usa o Geocoder do Google Maps já carregado pelo mapa.
import type { LatLng } from "./geo";
import type { Guess } from "./geocode";

export type { Guess };

type Component = { long_name: string; types: string[] };
type GeoWindow = Window & {
  google?: { maps?: { Geocoder?: new () => { geocode: (r: { location: LatLng | { lat: number; lng: number } }) => Promise<{ results: { address_components: Component[] }[] }> } } };
};

export async function guessAddress(p: LatLng): Promise<Guess | null> {
  const G = (window as GeoWindow).google?.maps?.Geocoder;
  if (!G) return null;
  try {
    const { results } = await new G().geocode({ location: { lat: p.lat, lng: p.lng } });
    const parts = results[0]?.address_components ?? [];
    const get = (t: string) => parts.find((c) => c.types.includes(t))?.long_name ?? null;
    return { street: get("route"), number: get("street_number"), district: get("sublocality") ?? get("sublocality_level_1"), city: get("administrative_area_level_2") ?? get("locality") };
  } catch {
    return null;
  }
}

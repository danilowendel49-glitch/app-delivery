// Endereço a partir do ponto do mapa (versão web): usa o Geocoder do Google Maps já carregado pelo mapa.
import type { LatLng } from "./geo";
import type { Guess } from "./geocode";

export type { Guess };

type Component = { long_name: string; types: string[] };
type Result = { address_components: Component[]; types?: string[]; geometry?: { location: { lat: () => number; lng: () => number } } };
type GeoRequest = { location: LatLng } | { address: string; componentRestrictions: { country: string } };
type GeoWindow = Window & { google?: { maps?: { Geocoder?: new () => { geocode: (r: GeoRequest) => Promise<{ results: Result[] }> } } } };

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

/** Ponto de um lugar escrito ("Rua 15, 200" ou "Rodoviária") na cidade do cliente. Sem achar, devolve null. */
export async function findPlace(text: string, city: string, state: string): Promise<LatLng | null> {
  const G = (window as GeoWindow).google?.maps?.Geocoder;
  if (!G) return null;
  try {
    const { results } = await new G().geocode({ address: `${text}, ${city} - ${state}`, componentRestrictions: { country: "BR" } });
    // Quando não conhece o lugar, o Google devolve a cidade ou o estado inteiro: isso não conta como achado
    const r = results.find((x) => !(x.types ?? []).some((t) => t === "locality" || t === "country" || t.startsWith("administrative_area")));
    return r?.geometry ? { lat: r.geometry.location.lat(), lng: r.geometry.location.lng() } : null;
  } catch {
    return null;
  }
}

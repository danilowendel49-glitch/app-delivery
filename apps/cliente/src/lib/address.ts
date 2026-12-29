import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LatLng } from "./geo";
import { supabase } from "./supabase";

export type Address = {
  id: string;
  street: string;
  number: string | null;
  complement: string | null;
  reference: string | null;
  label: string | null;
  neighborhood_id: string | null;
  neighborhoods: { name: string } | null;
  /** Ponto marcado no mapa (vai no pedido para o entregador) */
  lat: number | null;
  lng: number | null;
  pin_source: "gps" | "mapa" | null;
  /** Lugar usado só numa corrida (não é endereço salvo; some em 30 dias) */
  one_off?: boolean;
};

export const ADDRESS_SELECT = "id, street, number, complement, reference, label, neighborhood_id, neighborhoods(name), lat, lng, pin_source";

/** "Rua 1, 10 · Centro" */
export function addressLine(a: Pick<Address, "street" | "number" | "neighborhoods">): string {
  return `${a.street}${a.number ? `, ${a.number}` : ""}${a.neighborhoods?.name ? ` · ${a.neighborhoods.name}` : ""}`;
}

/** Nome do endereço na lista: o apelido (Casa, Trabalho) ou, sem apelido, a rua e o número (nunca só "Endereço"). */
export function addressTitle(a: Pick<Address, "label" | "street" | "number">): string {
  return a.label?.trim() || `${a.street}${a.number ? `, ${a.number}` : ""}`;
}

// Endereço escolhido por último, guardado por cidade
const key = (cityId: string) => `endereco:${cityId}`;
export const getChosenAddress = (cityId: string) => AsyncStorage.getItem(key(cityId));
export const setChosenAddress = (cityId: string, id: string) => AsyncStorage.setItem(key(cityId), id);
export const clearChosenAddress = (cityId: string) => AsyncStorage.removeItem(key(cityId));

/** Ponto do endereço, quando o cliente marcou no mapa */
export const addressPoint = (a: Pick<Address, "lat" | "lng">): LatLng | null => (a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null);

/** Lugares usados há pouco em corridas de mototáxi (não são endereços salvos). */
export async function fetchRidePlaces(cityId: string): Promise<Address[]> {
  const { data } = await supabase.rpc("my_ride_places", { city: cityId });
  return (data as unknown as Address[] | null) ?? [];
}

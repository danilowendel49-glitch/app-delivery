import { isStoreOpenNow, nextOpeningText } from "@app/shared";
import type { StoreSummary } from "../components/store-card";
import type { LatLng } from "./geo";
import { fetchOpenStates } from "./open-states";
import { supabase } from "./supabase";

/**
 * Lojas ativas da cidade do cliente (o banco já filtra pela cidade), sem ordem.
 * Com o ponto do endereço do cliente, cada loja vem com a distância até ele.
 * A ordem é feita na tela com sortStoresForApp (modo da cidade + "Ordenar por" do cliente).
 * Com o bairro do endereço escolhido, a taxa mostrada é a desse bairro (a mesma da tela da loja e do pagamento);
 * sem endereço, é a do bairro mais barato.
 * Com a cidade, soma o acréscimo de horário que vale agora (o mesmo que a loja e o pagamento mostram).
 */
export async function fetchStores(point?: LatLng | null, hoodId?: string | null, cityId?: string | null): Promise<StoreSummary[]> {
  const [{ data: stores }, { data: hoods }, { data: dists }, { data: extra }] = await Promise.all([
    supabase.from("stores")
      .select("id, name, cover_url, logo_url, rating, prep_minutes, is_open, app_position, app_featured, cashback_bp, free_delivery_above_cents, segment_id, extra_segment_ids, segments(name), store_hours(weekday, opens_at, closes_at)")
      .eq("status", "ativa"),
    supabase.from("neighborhoods").select("id, delivery_fee_cents"),
    point ? supabase.rpc("store_distances", { lat: point.lat, lng: point.lng }) : Promise.resolve({ data: [] as { store_id: string; meters: number }[] }),
    hoodId && cityId ? supabase.rpc("delivery_surcharge_now", { city: cityId }) : Promise.resolve({ data: 0 }),
  ]);
  const server = await fetchOpenStates((stores ?? []).map((s) => s.id)).catch(() => new Map<string, boolean>());
  const mine = hoodId ? hoods?.find((h) => h.id === hoodId) : undefined;
  const minFee = mine ? mine.delivery_fee_cents + (typeof extra === "number" ? extra : 0) : hoods?.length ? Math.min(...hoods.map((h) => h.delivery_fee_cents)) : null;
  const meters = new Map((dists ?? []).map((d) => [d.store_id, d.meters]));
  return (stores ?? []).map((st) => {
    const open = server.get(st.id) ?? isStoreOpenNow(st.store_hours, st.is_open);
    return {
      id: st.id, name: st.name, cover_url: st.cover_url, logo_url: st.logo_url, rating: st.rating, prep_minutes: st.prep_minutes,
      segmentName: st.segments?.name ?? null, segmentId: st.segment_id, segmentIds: [st.segment_id, ...(st.extra_segment_ids ?? [])].filter((x): x is string => Boolean(x)), open, cashbackBp: st.cashback_bp,
      position: st.app_position, featured: st.app_featured, distanceM: meters.get(st.id) ?? null,
      freeAboveCents: st.free_delivery_above_cents, openingText: open ? null : nextOpeningText(st.store_hours) ?? "Fechada", minFeeCents: minFee, feeIsMine: Boolean(mine),
    };
  });
}

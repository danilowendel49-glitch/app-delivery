import { compareStoresForApp, isStoreOpenNow, nextOpeningText } from "@app/shared";
import type { StoreSummary } from "../components/store-card";
import { supabase } from "./supabase";

/** Lojas ativas da cidade do cliente (o banco já filtra pela cidade). Abertas primeiro, depois a ordem da cidade. */
export async function fetchStores(): Promise<StoreSummary[]> {
  const [{ data: stores }, { data: hoods }] = await Promise.all([
    supabase.from("stores")
      .select("id, name, cover_url, logo_url, rating, prep_minutes, is_open, app_position, cashback_bp, free_delivery_above_cents, segment_id, extra_segment_ids, segments(name), store_hours(weekday, opens_at, closes_at)")
      .eq("status", "ativa"),
    supabase.from("neighborhoods").select("delivery_fee_cents"),
  ]);
  const minFee = hoods?.length ? Math.min(...hoods.map((h) => h.delivery_fee_cents)) : null;
  return (stores ?? [])
    .map((st) => {
      const open = isStoreOpenNow(st.store_hours, st.is_open);
      return {
        id: st.id, name: st.name, cover_url: st.cover_url, logo_url: st.logo_url, rating: st.rating, prep_minutes: st.prep_minutes,
        segmentName: st.segments?.name ?? null, segmentId: st.segment_id, segmentIds: [st.segment_id, ...(st.extra_segment_ids ?? [])].filter((x): x is string => Boolean(x)), open, cashbackBp: st.cashback_bp,
        position: st.app_position, freeAboveCents: st.free_delivery_above_cents, openingText: open ? null : nextOpeningText(st.store_hours) ?? "Fechada", minFeeCents: minFee,
      };
    })
    .sort(compareStoresForApp);
}

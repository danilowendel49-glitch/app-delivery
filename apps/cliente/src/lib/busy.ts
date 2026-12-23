// Movimento alto da cidade: quando faltam entregadores, o prazo que o cliente vê sobe alguns minutos.
// Uma busca só por cidade a cada 2 minutos, dividida entre todas as telas (internet fraca no interior).
import { useEffect, useState } from "react";
import { useCity } from "./city";
import { supabase } from "./supabase";

const EVERY_MS = 2 * 60_000;
const cache = new Map<string, { at: number; minutes: number; pending?: Promise<number> }>();
const listeners = new Set<() => void>();

async function load(cityId: string): Promise<number> {
  const hit = cache.get(cityId);
  if (hit?.pending) return hit.pending;
  if (hit && Date.now() - hit.at < EVERY_MS) return hit.minutes;
  const pending = Promise.resolve(supabase.rpc("city_busy_now", { city: cityId }))
    .then(({ data }) => Math.max(0, Number(data ?? 0) || 0))
    .catch(() => hit?.minutes ?? 0)
    .then((minutes) => {
      cache.set(cityId, { at: Date.now(), minutes });
      listeners.forEach((l) => l());
      return minutes;
    });
  cache.set(cityId, { at: hit?.at ?? 0, minutes: hit?.minutes ?? 0, pending });
  return pending;
}

/** Minutos a somar no prazo de entrega (0 quando o movimento está normal). */
export function useBusyExtra(): number {
  const { city } = useCity();
  const cityId = city?.id ?? null;
  const [, bump] = useState(0);
  useEffect(() => {
    if (!cityId) return;
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    void load(cityId);
    const t = setInterval(() => void load(cityId), EVERY_MS);
    return () => { listeners.delete(l); clearInterval(t); };
  }, [cityId]);
  return cityId ? cache.get(cityId)?.minutes ?? 0 : 0;
}

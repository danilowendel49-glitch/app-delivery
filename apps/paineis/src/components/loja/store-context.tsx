"use client";

import { isStoreOpenNow, nextOpeningText, type StoreHour } from "@app/shared";
import { createContext, useContext } from "react";

export type StoreInfo = { id: string; name: string; is_open: boolean; paused_until: string | null; logo_url: string | null; city_id: string; kanban_hidden?: string[]; prep_minutes?: number; busy_extra_minutes?: number; busy_until?: string | null; store_hours?: StoreHour[] };

export const StoreContext = createContext<{ store: StoreInfo; stores: StoreInfo[]; setStoreId: (id: string) => void; refreshStores: () => void; cityClosed?: boolean } | null>(null);

/** Loja que está aberta no painel agora. */
export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore fora do painel da loja");
  return ctx;
}

/**
 * Botão ligado mas fora do horário cadastrado: para o cliente a loja aparece fechada.
 * Devolve o texto para avisar a loja ("abre às 18:00") ou null quando está tudo certo.
 */
export function outsideHoursText(store: StoreInfo, now = new Date()): string | null {
  if (!store.is_open || !store.store_hours) return null;
  if (isStoreOpenNow(store.store_hours, true, now)) return null;
  return nextOpeningText(store.store_hours, now) ?? "fechada hoje";
}

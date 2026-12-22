"use client";

import { createContext, useContext } from "react";

export type StoreInfo = { id: string; name: string; is_open: boolean; paused_until: string | null; logo_url: string | null; city_id: string; kanban_hidden?: string[]; prep_minutes?: number; busy_extra_minutes?: number; busy_until?: string | null };

export const StoreContext = createContext<{ store: StoreInfo; stores: StoreInfo[]; setStoreId: (id: string) => void; refreshStores: () => void } | null>(null);

/** Loja que está aberta no painel agora. */
export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore fora do painel da loja");
  return ctx;
}

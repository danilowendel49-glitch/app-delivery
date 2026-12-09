"use client";

import { createContext, useContext } from "react";

export type StoreInfo = { id: string; name: string; is_open: boolean; logo_url: string | null; city_id: string };

export const StoreContext = createContext<{ store: StoreInfo; stores: StoreInfo[]; setStoreId: (id: string) => void } | null>(null);

/** Loja que está aberta no painel agora. */
export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore fora do painel da loja");
  return ctx;
}

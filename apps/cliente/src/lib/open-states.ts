import { useEffect, useState } from "react";
import { supabase } from "./supabase";

/**
 * Loja aberta agora, pela conta do servidor: horário da loja, horário do app na cidade, datas especiais,
 * pausa e "fechada pela central". Sem resposta (internet fraca), a tela usa a conta local como antes.
 */
export async function fetchOpenStates(ids: readonly string[]): Promise<Map<string, boolean>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabase.rpc("store_open_states", { store_ids: [...ids] });
  return new Map(((data ?? []) as unknown as { id: string; open: boolean }[]).map((x) => [x.id, x.open]));
}

/** O mesmo, numa tela: atualiza a cada minuto enquanto ela está aberta. */
export function useOpenStates(ids: readonly string[]): Map<string, boolean> | null {
  const [map, setMap] = useState<Map<string, boolean> | null>(null);
  const key = [...ids].sort().join();
  useEffect(() => {
    if (!key) return;
    let active = true;
    const load = () => fetchOpenStates(key.split(",")).then((m) => { if (active) setMap(m); }).catch(() => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => { active = false; clearInterval(t); };
  }, [key]);
  return map;
}

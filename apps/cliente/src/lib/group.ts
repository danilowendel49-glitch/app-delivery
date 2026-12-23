// Pedido em grupo: em qual grupo esta pessoa está escolhendo itens agora.
// Fica guardado no aparelho para a sacola saber que os itens vão para o grupo, e não para o pagamento.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

export type ActiveGroup = { id: string; storeId: string; hostName: string; isHost: boolean } | null;

const KEY = "grupo:v1";
let current: ActiveGroup = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

void AsyncStorage.getItem(KEY).then((raw) => {
  if (!raw || current) return;
  try { current = JSON.parse(raw) as ActiveGroup; emit(); } catch { /* guardado inválido: ignora */ }
});

export function setActiveGroup(g: ActiveGroup) {
  current = g;
  void (g ? AsyncStorage.setItem(KEY, JSON.stringify(g)) : AsyncStorage.removeItem(KEY));
  emit();
}

export function useActiveGroup(): ActiveGroup {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => null);
}

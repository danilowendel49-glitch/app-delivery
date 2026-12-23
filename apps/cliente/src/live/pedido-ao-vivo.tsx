// Android e web não têm Atividade ao Vivo. No Android o aviso do pedido se atualiza no lugar (servidor).
// O arquivo .ios.tsx ao lado é o que vale no iPhone.
import type { LiveOrderProps } from "@app/shared";
import type { LiveActivityFactory } from "expo-widgets";

export const LIVE_ACTIVITY_NAME = "PedidoAoVivo";
export const PedidoAoVivoActivity: LiveActivityFactory<LiveOrderProps> | null = null;
export const liveActivitiesAvailable = false;

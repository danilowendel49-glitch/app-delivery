import { Platform } from "react-native";

// Demonstração no navegador: o computador não está em Orizona, então o GPS de verdade
// deixaria o entregador longe das lojas e nenhum pedido chegaria. Ali a posição fica
// no centro das lojas da cidade dele.
// No app instalado o GPS de verdade vale (é o que se quer testar), menos quando o celular
// está fora da cidade: aí também usa o centro, senão nenhum pedido chegaria.
export const DEMO = process.env.EXPO_PUBLIC_DEMO === "1";

type Point = { lat: number; lng: number };
const FAR_KM = 20;

function km(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Posição para enviar ao servidor. `fake` = centro da cidade no lugar do GPS (só na demonstração). */
export async function readPosition(center: Point | null | undefined, gps: () => Promise<Point>): Promise<Point & { fake: boolean }> {
  if (DEMO && center && Platform.OS === "web") return { ...center, fake: true };
  const real = await gps();
  if (DEMO && center && km(real, center) > FAR_KM) return { ...center, fake: true };
  return { ...real, fake: false };
}

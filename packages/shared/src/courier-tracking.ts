// Textos do "Acompanhe o entregador" no app do cliente (pedido a caminho).
// A distância vem do banco em linha reta; na rua o caminho é maior, então a previsão usa um fator de 1,4
// e uma velocidade média de moto na cidade de 20 km/h. É uma estimativa: o texto diz "uns X min".

export type CourierLocation =
  | { tracking: false; reason: "sem_entregador_do_app" | "ainda_nao_saiu" | "sem_sinal"; arrived?: boolean }
  | {
      tracking: true; lat: number; lng: number; updated_at: string;
      meters_to_address: number | null; dest_lat: number | null; dest_lng: number | null;
      other_deliveries: number; arrived: boolean;
    };

const ROUTE_FACTOR = 1.4;
const SPEED_M_PER_MIN = 20_000 / 60;
/** Mais de 1 minuto sem posição nova: avisa que pode estar um pouco atrás (o app do entregador manda a cada 20 s). */
const STALE_MS = 60_000;

export function courierMinutes(metersStraight: number): number {
  return Math.max(1, Math.ceil((metersStraight * ROUTE_FACTOR) / SPEED_M_PER_MIN));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

export type CourierText = { title: string; detail: string | null; updated: string | null; stale: boolean };

const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function courierText(loc: CourierLocation, now: Date = new Date()): CourierText {
  if (!loc.tracking) {
    if (loc.reason === "sem_sinal") {
      return {
        title: loc.arrived ? "O entregador chegou" : "Sem sinal do entregador agora",
        detail: loc.arrived ? null : "O celular dele pode estar sem internet. O mapa volta sozinho quando o sinal voltar.",
        updated: null, stale: true,
      };
    }
    return { title: "", detail: null, updated: null, stale: false };
  }
  const age = now.getTime() - new Date(loc.updated_at).getTime();
  const stale = age > STALE_MS;
  const updated = stale
    ? `Última posição às ${hm.format(new Date(loc.updated_at))}. Pode estar um pouco atrás.`
    : "Atualizado agora";
  const others = loc.other_deliveries > 0
    ? `Ele leva mais ${loc.other_deliveries === 1 ? "1 pedido" : `${loc.other_deliveries} pedidos`} no caminho.`
    : null;
  if (loc.arrived) return { title: "O entregador chegou no seu endereço", detail: "Tenha o código de entrega em mãos.", updated, stale };
  const m = loc.meters_to_address;
  if (m == null) return { title: "O entregador está a caminho", detail: others, updated, stale };
  if (m <= 150) return { title: "O entregador está chegando", detail: others ?? "Ele está bem perto do seu endereço.", updated, stale };
  const min = courierMinutes(m);
  return {
    title: `A ${formatDistance(m)} de você, uns ${min} min`,
    detail: others,
    updated, stale,
  };
}

// "Seu piloto no mapa" na corrida de mototáxi: quanto falta até o embarque e, em viagem, até o destino.
// A conta é a mesma do preço da corrida (linha reta x 1,3 e 25 km/h, mais 3 min por parada), para o número
// da tela não brigar com o "uns X min" que o passageiro viu ao pedir.
import { formatDistance } from "./courier-tracking";

export type PilotLocation =
  | { tracking: false; reason: "sem_corrida" | "sem_sinal"; arrived?: boolean }
  | {
      tracking: true; heading: "embarque" | "parada" | "destino"; lat: number; lng: number; updated_at: string;
      target_lat: number | null; target_lng: number | null; meters: number; stops_left: number; arrived: boolean;
    };

const ROUTE_FACTOR = 1.3;
const SPEED_M_PER_MIN = 25_000 / 60;
const STOP_MIN = 3;
const STALE_MS = 60_000;
const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function pilotMinutes(metersStraight: number, stopsLeft = 0): number {
  return Math.max(1, Math.ceil((metersStraight * ROUTE_FACTOR) / SPEED_M_PER_MIN) + stopsLeft * STOP_MIN);
}

export type PilotText = { title: string; detail: string | null; updated: string | null; stale: boolean };

export function pilotText(loc: PilotLocation, now: Date = new Date()): PilotText {
  if (!loc.tracking) {
    if (loc.reason !== "sem_sinal") return { title: "", detail: null, updated: null, stale: false };
    return loc.arrived
      ? { title: "O piloto chegou", detail: "Confira a placa e mostre o PIN de embarque.", updated: null, stale: true }
      : { title: "Sem sinal do piloto agora", detail: "O celular dele pode estar sem internet. O mapa volta sozinho quando o sinal voltar.", updated: null, stale: true };
  }
  const at = new Date(loc.updated_at);
  const stale = now.getTime() - at.getTime() > STALE_MS;
  const updated = stale ? `Última posição às ${hm.format(at)}. Pode estar um pouco atrás.` : "Atualizado agora";
  if (loc.arrived) return { title: "O piloto chegou", detail: "Confira a placa e mostre o PIN de embarque.", updated, stale };

  const min = pilotMinutes(loc.meters, loc.stops_left);
  const eta = hm.format(new Date(now.getTime() + min * 60_000));
  if (loc.heading === "embarque") {
    if (loc.meters <= 150) return { title: "O piloto está chegando", detail: "Vá para o ponto de embarque.", updated, stale };
    return { title: `O piloto chega em uns ${min} min`, detail: `Está a ${formatDistance(loc.meters)} de você.`, updated, stale };
  }
  if (loc.stops_left === 0 && loc.meters <= 150) return { title: "Você está chegando", detail: null, updated, stale };
  const stops = loc.stops_left > 0 ? `, com ${loc.stops_left === 1 ? "1 parada" : `${loc.stops_left} paradas`} antes` : "";
  return { title: `Chegada por volta das ${eta}`, detail: `Faltam ${formatDistance(loc.meters)}, uns ${min} min${stops}.`, updated, stale };
}

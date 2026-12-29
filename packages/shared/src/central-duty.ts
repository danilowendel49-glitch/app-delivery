// Plantão da Central (29/12): a frase de quem está cuidando de quê agora. A conta de serviço descoberto é do
// banco (city_desk), que só olha os serviços ligados na cidade.
import { personShortName } from "./central-desk";

export type DeskPost = "tudo" | "comida" | "encomenda" | "moto";
export const DESK_POSTS: DeskPost[] = ["tudo", "comida", "encomenda", "moto"];
export const DESK_POST_LABEL: Record<DeskPost, string> = { tudo: "Tudo", comida: "Comida", encomenda: "Encomendas", moto: "Mototáxi" };
export type DutyPerson = { profile_id: string; name: string | null; admin: boolean; post: DeskPost; on_duty: boolean; duty_since: string | null; me: boolean };
export type DutyData = { people: DutyPerson[]; uncovered: DeskPost[]; can_assign: boolean };

const since = (iso: string | null, now: number) => {
  if (!iso) return "";
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 1) return " agora";
  return min < 60 ? ` há ${min} min` : ` há ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ""}`;
};

/** "Você (Comida) há 12 min · Ana S. (Tudo) há 1 h" ou "Ninguém no plantão agora". */
export function dutyLine(d: DutyData, now: number): { text: string; uncovered: string[] } {
  const on = d.people.filter((p) => p.on_duty);
  const text = on.length === 0 ? "Ninguém no plantão agora. Quem for cuidar da fila, entre no plantão."
    : on.map((p) => `${p.me ? "Você" : personShortName(p.name, "Equipe")} (${DESK_POST_LABEL[p.post]})${since(p.duty_since, now)}`).join(" · ");
  return { text, uncovered: d.uncovered.map((k) => DESK_POST_LABEL[k]) };
}

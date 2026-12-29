import { describe, expect, it } from "vitest";
import { dutyLine, type DutyData, type DutyPerson } from "./central-duty";

const NOW = new Date("2026-12-29T20:00:00-03:00").getTime();
const person = (p: Partial<DutyPerson>): DutyPerson => ({ profile_id: "x", name: "Ana Souza", admin: false, post: "tudo", on_duty: false, duty_since: null, me: false, ...p });
const data = (people: DutyPerson[], uncovered: DutyData["uncovered"] = []): DutyData => ({ people, uncovered, can_assign: false });

describe("plantão da Central", () => {
  it("sem ninguém no plantão, pede para alguém entrar", () => {
    expect(dutyLine(data([person({})]), NOW).text).toBe("Ninguém no plantão agora. Quem for cuidar da fila, entre no plantão.");
  });
  it("diz quem está, em qual posto e há quanto tempo", () => {
    const d = data([
      person({ me: true, post: "comida", on_duty: true, duty_since: new Date(NOW - 12 * 60000).toISOString() }),
      person({ profile_id: "y", name: "Bruno Lima", post: "moto", on_duty: true, duty_since: new Date(NOW - 75 * 60000).toISOString() }),
      person({ profile_id: "z", name: "Carla Dias" }),
    ], ["encomenda"]);
    expect(dutyLine(d, NOW)).toEqual({ text: "Você (Comida) há 12 min · Bruno L. (Mototáxi) há 1 h 15", uncovered: ["Encomendas"] });
  });
});

import { describe, expect, it } from "vitest";
import {
  DESK_TONE_NOTES, deskOwnerMatch, deskRound, deskStep, deskToneLength, deskTones, personShortName,
} from "./central-desk";

describe("nome curto na fila", () => {
  it("mostra o primeiro nome e a inicial do sobrenome", () => {
    expect(personShortName("João Silva Souza")).toBe("João S.");
    expect(personShortName("  maria   aparecida ")).toBe("maria A.");
    expect(personShortName("Érica óliver")).toBe("Érica Ó.");
  });
  it("tira a marca de teste e aceita nome de uma palavra só", () => {
    expect(personShortName("Gabriel Moto (teste)")).toBe("Gabriel M.");
    expect(personShortName("Reuber (teste)")).toBe("Reuber");
  });
  it("não vira inicial de número", () => {
    expect(personShortName("Entregador 12 (teste)")).toBe("Entregador 12");
    expect(personShortName("Entregador Sim Orizona 14")).toBe("Entregador S. 14");
    expect(personShortName("Mototaxista Sim Orizona 1 (teste)")).toBe("Mototaxista S. 1");
    // sobrenome com número no meio não é número de cadastro
    expect(personShortName("João 2 Silva")).toBe("João 2");
    expect(personShortName("Ana Souza 3ª")).toBe("Ana S.");
  });
  it("sem nome usa o nome padrão", () => {
    expect(personShortName(null)).toBe("Entregador");
    expect(personShortName("   ", "Piloto")).toBe("Piloto");
  });
});

describe("filtro de quem está cuidando", () => {
  const mine = { level: "late" as const, claimedAt: "2026-12-28T20:00:00Z", claimedByMe: true };
  const other = { level: "late" as const, claimedAt: "2026-12-28T20:00:00Z", claimedByMe: false };
  const free = { level: "risk" as const, claimedAt: null, claimedByMe: null };
  const calm = { level: "ok" as const, claimedAt: null, claimedByMe: null };
  const ride = { level: "late" as const, ride: true };
  const calmRide = { level: "ok" as const, ride: true };

  it("todos mostra tudo", () => {
    for (const e of [mine, other, free, calm, ride, calmRide]) expect(deskOwnerMatch("todos", e)).toBe(true);
  });
  it("meus mostra só o que eu assumi", () => {
    expect(deskOwnerMatch("meus", mine)).toBe(true);
    expect(deskOwnerMatch("meus", { ...mine, level: "ok" })).toBe(true);
    for (const e of [other, free, calm, ride]) expect(deskOwnerMatch("meus", e)).toBe(false);
  });
  it("ninguém assumiu mostra só o que pede atenção e está sem dono", () => {
    expect(deskOwnerMatch("ninguem", free)).toBe(true);
    expect(deskOwnerMatch("ninguem", ride)).toBe(true);
    for (const e of [mine, other, calm, calmRide]) expect(deskOwnerMatch("ninguem", e)).toBe(false);
  });
});

describe("sons da Central", () => {
  const quiet = { emergencies: 0, waitingStore: 0, lateUnowned: 0, remindersDue: 0 };
  it("silêncio quando não há nada", () => {
    expect(deskTones(quiet)).toEqual([]);
  });
  it("cada motivo tem o seu som", () => {
    expect(deskTones({ ...quiet, waitingStore: 2 })).toEqual(["novo"]);
    expect(deskTones({ ...quiet, lateUnowned: 1 })).toEqual(["atraso"]);
    expect(deskTones({ ...quiet, remindersDue: 1 })).toEqual(["atraso"]);
    expect(deskTones({ ...quiet, emergencies: 1 })).toEqual(["emergencia"]);
  });
  it("com vários motivos, o mais grave toca primeiro", () => {
    expect(deskTones({ emergencies: 1, waitingStore: 3, lateUnowned: 2, remindersDue: 0 })).toEqual(["emergencia", "novo", "atraso"]);
  });
  it("o aviso de pedido novo continua igual ao de antes (dois bipes de 880 Hz)", () => {
    expect(DESK_TONE_NOTES.novo).toEqual([{ hz: 880, at: 0, dur: 0.2 }, { hz: 880, at: 0.25, dur: 0.2 }]);
  });
  it("os três sons são diferentes na altura", () => {
    const pitch = (t: keyof typeof DESK_TONE_NOTES) => new Set(DESK_TONE_NOTES[t].map((n) => n.hz));
    expect([...pitch("atraso")].every((hz) => hz < 500)).toBe(true);
    expect(pitch("emergencia").size).toBe(2);
    expect([...pitch("novo")]).toEqual([880]);
  });
  it("numa rodada os sons não se atropelam e cabem antes da repetição de 15 s", () => {
    const round = deskRound(["emergencia", "novo", "atraso"]);
    expect(round).toHaveLength(6 + 2 + 2);
    const startNovo = deskToneLength("emergencia");
    expect(round[6]!.at).toBeCloseTo(startNovo, 3);
    expect(round[8]!.at).toBeCloseTo(startNovo + deskToneLength("novo"), 3);
    const end = Math.max(...round.map((n) => n.at + n.dur));
    expect(end).toBeLessThan(6);
    for (let i = 1; i < round.length; i++) expect(round[i]!.at).toBeGreaterThanOrEqual(round[i - 1]!.at + round[i - 1]!.dur - 0.001);
  });
});

describe("setas na fila", () => {
  it("sem nada escolhido vai para a ponta", () => {
    expect(deskStep(-1, 5, 1)).toBe(0);
    expect(deskStep(-1, 5, -1)).toBe(4);
  });
  it("anda um por vez e para nas pontas", () => {
    expect(deskStep(0, 5, 1)).toBe(1);
    expect(deskStep(3, 5, -1)).toBe(2);
    expect(deskStep(4, 5, 1)).toBe(4);
    expect(deskStep(0, 5, -1)).toBe(0);
  });
  it("fila vazia não escolhe ninguém", () => {
    expect(deskStep(-1, 0, 1)).toBe(-1);
    expect(deskStep(2, 0, -1)).toBe(-1);
  });
  it("posição que deixou de existir recomeça da ponta", () => {
    expect(deskStep(9, 3, 1)).toBe(0);
  });
});

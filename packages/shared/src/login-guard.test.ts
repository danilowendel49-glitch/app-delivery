import { describe, expect, it } from "vitest";
import { loginBlockedMessage, parseLoginGuard, secondFactorErrorMessage, waitText, wrongCodeMessage } from "./login-guard";

describe("bloqueio do código de login", () => {
  it("lê a resposta do banco", () => {
    expect(parseLoginGuard({ locked: true, seconds_left: 899.2, attempts_left: 0 })).toEqual({ locked: true, secondsLeft: 899, attemptsLeft: 0 });
    expect(parseLoginGuard({ locked: false, seconds_left: 0, attempts_left: 2 })).toEqual({ locked: false, secondsLeft: 0, attemptsLeft: 2 });
  });

  it("se o banco não responder direito, a tela de login não trava", () => {
    for (const raw of [null, undefined, "erro", 5, {}, { locked: "true" }]) {
      expect(parseLoginGuard(raw)).toEqual({ locked: false, secondsLeft: 0, attemptsLeft: 3 });
    }
  });

  it("arredonda a espera para cima", () => {
    expect(waitText(900)).toBe("em 15 minutos");
    expect(waitText(61)).toBe("em 2 minutos");
    expect(waitText(60)).toBe("em 1 minuto");
    expect(waitText(3)).toBe("em 1 minuto");
  });

  it("avisa quantas tentativas restam", () => {
    expect(wrongCodeMessage({ locked: false, secondsLeft: 0, attemptsLeft: 2 })).toBe("Código errado ou vencido. Você ainda tem 2 tentativas.");
    expect(wrongCodeMessage({ locked: false, secondsLeft: 0, attemptsLeft: 1 })).toBe("Código errado ou vencido. Você ainda tem 1 tentativa.");
  });

  it("no terceiro erro avisa do bloqueio de 15 minutos", () => {
    const g = { locked: true, secondsLeft: 900, attemptsLeft: 0 };
    expect(wrongCodeMessage(g)).toBe("Muitas tentativas erradas. Tente de novo em 15 minutos ou fale com a central.");
    expect(loginBlockedMessage(g)).toBe(wrongCodeMessage(g));
  });

  it("traduz a recusa do segundo fator", () => {
    expect(secondFactorErrorMessage("Muitas tentativas. Espere 15 minutos e tente de novo.")).toMatch(/15 minutos/);
    expect(secondFactorErrorMessage("Invalid TOTP code entered")).toMatch(/Código errado/);
    expect(secondFactorErrorMessage(undefined)).toMatch(/Código errado/);
  });
});

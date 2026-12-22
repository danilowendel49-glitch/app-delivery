import { describe, expect, it } from "vitest";
import { monitoringEnvironment, scrubMonitoringEvent, scrubPersonalData } from "./monitoring";

describe("scrubPersonalData", () => {
  it("tira telefone, e-mail, CPF e CNPJ", () => {
    const out = scrubPersonalData("Falhou para (62) 99999-1234, ana@exemplo.com, CPF 123.456.789-09, CNPJ 12.345.678/0001-90");
    expect(out).not.toMatch(/99999|ana@|123\.456|12\.345/);
    expect(out).toContain("[e-mail]");
    expect(out).toContain("[número]");
  });
  it("tira o código de entrega", () => {
    expect(scrubPersonalData("código de entrega 4821 errado")).toBe("código de entrega [código] errado");
  });
  it("mantém números curtos e ids de pedido", () => {
    expect(scrubPersonalData("Pedido #1023 falhou na etapa 3")).toBe("Pedido #1023 falhou na etapa 3");
    const id = "0d000000-0000-0000-0000-00000000000a";
    expect(scrubPersonalData(`order ${id}`)).toBe(`order ${id}`);
  });
});

describe("scrubMonitoringEvent", () => {
  it("limpa mensagem, exceção, endereço e tira usuário, cabeçalhos e dados extras", () => {
    const ev = scrubMonitoringEvent({
      message: "erro com 62999991234",
      exception: { values: [{ value: "falhou ana@x.com" }] },
      request: { url: "https://app/pedido?tel=62999991234", headers: { Authorization: "x" }, data: { a: 1 } },
      user: { id: "1", email: "ana@x.com" },
      breadcrumbs: [{ message: "ligou 62999991234", data: { body: "x" } }],
      extra: { phone: "62999991234" },
    });
    expect(JSON.stringify(ev)).not.toMatch(/62999991234|ana@x\.com|Authorization/);
    expect(ev.request?.url).toBe("https://app/pedido");
    expect(ev.user).toBeUndefined();
  });
  it("ambiente separa demonstração de verdade", () => {
    expect(monitoringEnvironment(true)).toBe("demonstracao");
    expect(monitoringEnvironment(false)).toBe("producao");
  });
});

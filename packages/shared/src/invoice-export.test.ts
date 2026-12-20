import { describe, expect, it } from "vitest";
import { buildInvoiceReport, invoiceStoreName } from "./invoice-export";

// As mesmas expressões que o Emissor de NFS-e usa para ler o relatório (nucleo.py, interpretar_relatorio)
const V = "(R\\$ ?-?[\\d.]+,\\d{2})";
const valor = (s: string) => Math.round(Number(s.replace("R$", "").trim().replace(/\./g, "").replace(",", ".")) * 100);
function lerComoOEmissor(t: string) {
  const out: { estabelecimento: string; total_vendas: number; comissao: number; taxas_online: number; repasse: number }[] = [];
  let atual: string | null = null;
  const re = new RegExp(`Estabelecimento:[ \\t]+(.*?) - |DADOS ESSENCIAS:(.*?)TOTAL A REPASSAR AO ESTABELECIMENTO:\\s*${V}`, "gs");
  for (const m of t.matchAll(re)) {
    if (m[1] !== undefined) { atual = m[1].trim(); continue; }
    const b = m[2]!;
    if (atual === null) continue;
    out.push({
      estabelecimento: atual,
      total_vendas: valor(new RegExp(`VL\\. PRODUTOS COM O MARKETPLACE:\\s+${V}`).exec(b)![1]!),
      comissao: valor(new RegExp(`COMISS.O ACORDADA:\\s+${V}`).exec(b)![1]!),
      taxas_online: valor(new RegExp(`TAXAS PAGAMENTO M.Q E ONLINE:\\s+${V}`).exec(b)![1]!),
      repasse: valor(m[3]!),
    });
    atual = null;
  }
  const p = /Periodo de\s+(\d{2})\/(\d{2})\/(\d{4})\s+(?:até\s+)?(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
  return { lojas: out, periodo: p ? `${p[3]}-${p[2]}-${p[1]} ${p[6]}-${p[5]}-${p[4]}` : null };
}

describe("arquivo para o emissor de NFS-e", () => {
  const texto = buildInvoiceReport({
    monthStart: "2026-12-01", monthEnd: "2026-12-31",
    stores: [
      { name: "Loja Teste A", sales_cents: 123456, commission_cents: 9876 },
      { name: "Loja - com traço", sales_cents: 100000000, commission_cents: 8000000, fees_cents: 150 },
      { name: "Loja sem comissão", sales_cents: 5000, commission_cents: 0 },
    ],
  });
  const lido = lerComoOEmissor(texto);

  it("o emissor lê o período do mês", () => {
    expect(lido.periodo).toBe("2026-12-01 2026-12-31");
  });
  it("o emissor lê cada loja com a comissão certa, centavo por centavo", () => {
    expect(lido.lojas).toEqual([
      { estabelecimento: "Loja Teste A", total_vendas: 123456, comissao: 9876, taxas_online: 0, repasse: 113580 },
      { estabelecimento: "Loja com traço", total_vendas: 100000000, comissao: 8000000, taxas_online: 150, repasse: 91999850 },
    ]);
  });
  it("loja sem comissão não entra (não existe nota de zero)", () => {
    expect(texto).not.toContain("Loja sem comissão");
  });
  it("nenhuma loja aparece duas vezes e não há total geral", () => {
    expect(new Set(lido.lojas.map((l) => l.estabelecimento)).size).toBe(lido.lojas.length);
    expect(texto).not.toContain("TOTAL GERAL");
  });
  it("limpa o nome onde o emissor cortaria", () => {
    expect(invoiceStoreName("  Pizza  - Centro\n")).toBe("Pizza Centro");
  });
});

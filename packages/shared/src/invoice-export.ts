// Notas do mês: arquivo de texto no mesmo formato do "Relatório de repasse aos estabelecimentos"
// que o Emissor de NFS-e já lê (ele aceita .txt no lugar do PDF). A nota de cada loja sai pelo
// valor da comissão. O emissor casa a loja pelo nome com o cadastro fiscal que está no computador dele.
export type InvoiceStore = { name: string; sales_cents: number; commission_cents: number; fees_cents?: number };

const money = (cents: number) => {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const int = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${neg ? "-" : ""}${int},${String(abs % 100).padStart(2, "0")}`;
};
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Nome como vai no arquivo: sem quebra de linha e sem " - ", que é onde o emissor corta o nome. */
export function invoiceStoreName(name: string): string {
  return name.replace(/\s+/g, " ").replace(/ - /g, " ").trim();
}

/** Lojas que entram no arquivo: só as que têm comissão no mês. */
export function invoiceStores<T extends InvoiceStore>(stores: T[]): T[] {
  return stores.filter((s) => s.commission_cents > 0);
}

export function buildInvoiceReport(input: { monthStart: string; monthEnd: string; stores: InvoiceStore[] }): string {
  const blocks = invoiceStores(input.stores).map((s) => {
    const fees = s.fees_cents ?? 0;
    return [
      `Estabelecimento: ${invoiceStoreName(s.name)} - `,
      "DADOS ESSENCIAS:",
      `VL. PRODUTOS COM O MARKETPLACE: ${money(s.sales_cents)}`,
      `COMISSÃO ACORDADA: ${money(s.commission_cents)}`,
      `TAXAS PAGAMENTO MÁQ E ONLINE: ${money(fees)}`,
      `TOTAL A REPASSAR AO ESTABELECIMENTO: ${money(s.sales_cents - s.commission_cents - fees)}`,
    ].join("\n");
  });
  return [
    "Relatório de repasse aos estabelecimentos",
    `Periodo de ${ddmmyyyy(input.monthStart)} até ${ddmmyyyy(input.monthEnd)}`,
    "",
    blocks.join("\n\n"),
    "",
  ].join("\n");
}

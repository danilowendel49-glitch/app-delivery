/**
 * Registro de erros (Sentry): o que pode e o que não pode sair do aparelho.
 * Regra (LGPD): nenhum dado pessoal vai junto com o erro. Tiramos telefone, e-mail, CPF/CNPJ,
 * chave Pix aleatória e código de entrega de qualquer texto antes de enviar.
 */
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
// 8 dígitos ou mais, com ou sem pontuação (telefone, CPF, CNPJ, cartão)
const LONG_NUMBER = /\+?\d[\d .()/-]{6,}\d/g;
const DELIVERY_CODE = /(c[óo]digo( de entrega)?\D{0,12})\d{4}\b/gi;

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

export function scrubPersonalData(text: string): string {
  // ids internos (pedido, loja) não identificam a pessoa e ajudam a achar o problema: guarda e devolve
  const ids: string[] = [];
  const kept = text.replace(UUID, (m) => `⟦${ids.push(m) - 1}⟧`);
  return kept
    .replace(EMAIL, "[e-mail]")
    .replace(DELIVERY_CODE, "$1[código]")
    .replace(LONG_NUMBER, (m) => (m.replace(/\D/g, "").length >= 8 ? "[número]" : m))
    .replace(/⟦(\d+)⟧/g, (_, i: string) => ids[Number(i)] ?? "");
}

/** Nome do ambiente no Sentry: separa erro da demonstração do erro de verdade. */
export function monitoringEnvironment(demo: boolean): "demonstracao" | "producao" {
  return demo ? "demonstracao" : "producao";
}

type Scrubbable = {
  message?: string;
  request?: { url?: string; query_string?: unknown; cookies?: unknown; headers?: unknown; data?: unknown };
  user?: unknown;
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: { message?: string; data?: unknown }[];
  extra?: unknown;
};

/** beforeSend do Sentry: limpa o evento inteiro antes de sair do aparelho. */
export function scrubMonitoringEvent<T extends Scrubbable>(event: T): T {
  if (event.message) event.message = scrubPersonalData(event.message);
  for (const v of event.exception?.values ?? []) if (v.value) v.value = scrubPersonalData(v.value);
  for (const b of event.breadcrumbs ?? []) {
    if (b.message) b.message = scrubPersonalData(b.message);
    delete b.data;
  }
  if (event.request) {
    if (event.request.url) event.request.url = scrubPersonalData(event.request.url.split("?")[0] ?? "");
    delete event.request.query_string;
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
  }
  delete event.user;
  delete event.extra;
  return event;
}
